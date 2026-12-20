/**
 * Process raw file list (uploaded from karaoke laptop) into songs.json.
 *
 * This script is run by GitHub Actions when pipeline/input/raw-filelist.json is updated.
 *
 * Usage:
 *   npx tsx pipeline/process-filelist.ts           # Incremental (enrich new songs only)
 *   npx tsx pipeline/process-filelist.ts --force    # Force re-enrich ALL songs
 *
 * Pipeline:
 *   1. READ   → Load pipeline/input/raw-filelist.json and the manual overrides
 *   2. PARSE  → Parse filenames → artist/title
 *   3. DIFF   → Compare with existing songs.json → find new songs and failed songs to retry
 *   4. ENRICH → Send these songs to AI in batches → get canonical data + metadata
 *   5. MERGE  → Combine existing + new, apply manual overrides, deduplicate, write songs.json
 *
 * Failure handling:
 *   - A failed AI batch saves each new song with its parsed data and enrichmentFailed: true.
 *     The next run retries these songs.
 *   - In --force mode, a failed AI batch restores the cached song (same ID, same metadata).
 *   - The script exits with code 1 when every AI batch fails.
 *
 * ID stability:
 *   - A song keeps its saved ID when its artist and title stay the same. This holds in --force
 *     mode too. Users store song IDs in their wishlists, so a changed ID deletes a saved song.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFilenames } from './filename-parser.js';
import {
  applyManualOverrides,
  deduplicateSongsWithTracking,
  generateId,
  loadOverrides,
  normalizeForDedup,
} from './dedup.js';
import type { DedupResult } from './dedup.js';
import { enrichWithAi } from './ai-enricher.js';
import type { AiEnrichmentResult, AiEnrichmentStats } from './ai-enricher.js';
import type { Song } from '../src/types/song.js';
import { RawFileListSchema, SongsArraySchema } from './schemas.js';
import type { ManualOverride, RawFileList } from './schemas.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const RAW_FILELIST_PATH = path.join(ROOT, 'pipeline', 'input', 'raw-filelist.json');
const OVERRIDES_PATH = path.join(ROOT, 'pipeline', 'input', 'manual-overrides.json');
const OUTPUT_PATH = path.join(ROOT, 'pipeline', 'output', 'songs.json');
const REPORTS_DIR = process.env.REPORTS_DIR
  ? path.resolve(process.env.REPORTS_DIR)
  : path.join(ROOT, '..', 'pipeline-reports');

export interface ProblematicSong {
  artist: string;
  title: string;
  issues: string[];
}

export interface ParsedRawFile {
  filename: string;
  artist: string;
  title: string;
}

export interface PipelineReport {
  generatedAt: string;
  isForceMode: boolean;
  totalRawFiles: number;
  totalParsed: number;
  titleOnlyFiles: string[];
  titleOnlyCount: number;
  addedSongs: Array<{ artist: string; title: string; enrichmentFailed?: true }>;
  addedCount: number;
  removedExistingCount: number;
  retriedCount: number;
  restoredCount: number;
  duplicatesRemoved: Array<{
    normalizedKey: string;
    files: string[];
    keptId: string;
  }>;
  duplicateRemovedCount: number;
  aiStats: AiEnrichmentStats;
  missingMetadata: {
    country: Array<{ artist: string; title: string }>;
    countryCount: number;
    year: Array<{ artist: string; title: string }>;
    yearCount: number;
    language: Array<{ artist: string; title: string }>;
    languageCount: number;
  };
  problematicSongs: ProblematicSong[];
  inconsistentArtists: Array<{ normalized: string; variants: string[] }>;
  finalCount: number;
  summaryStats: {
    rawToFinal: number;
    percentRetained: number;
    parseSuccessRate: number;
  };
}

export function createEmptyReport(
  isForceMode: boolean,
  generatedAt: string = new Date().toISOString(),
): PipelineReport {
  return {
    generatedAt,
    isForceMode,
    totalRawFiles: 0,
    totalParsed: 0,
    titleOnlyFiles: [],
    titleOnlyCount: 0,
    addedSongs: [],
    addedCount: 0,
    removedExistingCount: 0,
    retriedCount: 0,
    restoredCount: 0,
    duplicatesRemoved: [],
    duplicateRemovedCount: 0,
    aiStats: {
      totalBatches: 0,
      enrichedCount: 0,
      skippedCount: 0,
      failedBatches: 0,
      provider: '',
      nullYearCount: 0,
      nullCountryCount: 0,
      nullLanguageCount: 0,
    },
    missingMetadata: {
      country: [],
      countryCount: 0,
      year: [],
      yearCount: 0,
      language: [],
      languageCount: 0,
    },
    problematicSongs: [],
    inconsistentArtists: [],
    finalCount: 0,
    summaryStats: {
      rawToFinal: 0,
      percentRetained: 0,
      parseSuccessRate: 0,
    },
  };
}

async function readExistingSongs(): Promise<Song[]> {
  try {
    const existingData = await fs.readFile(OUTPUT_PATH, 'utf-8');
    const existingSongs = SongsArraySchema.parse(JSON.parse(existingData));
    console.log(`   Existing songs.json: ${existingSongs.length} songs`);
    return existingSongs;
  } catch {
    console.log('   No existing songs.json found or invalid — processing all songs');
    return [];
  }
}

async function main() {
  const forceRefresh = process.argv.includes('--force');

  console.log('🎤 Żyleta Karaoke — Processing song list (AI enrichment)');
  if (forceRefresh) {
    console.log('   *** FORCE MODE — re-enriching ALL songs ***');
  }
  console.log('');

  const report = createEmptyReport(forceRefresh);

  // ── Stage 1: READ ──
  console.log('1. Reading raw file list...');
  let raw: RawFileList;
  try {
    const data = await fs.readFile(RAW_FILELIST_PATH, 'utf-8');
    raw = RawFileListSchema.parse(JSON.parse(data));
  } catch (error) {
    console.error(`   Could not read or validate ${RAW_FILELIST_PATH}`);
    if (error instanceof Error) console.error(`   ${error.message}`);
    process.exit(1);
  }
  console.log(
    `   Found ${raw.totalFiles} files from ${raw.folderPaths.length} folder(s) (scanned at ${raw.scannedAt})`,
  );
  report.totalRawFiles = raw.totalFiles;

  // Invalid overrides stop the run before the pipeline spends AI quota.
  const overrides = await loadOverrides(OVERRIDES_PATH);
  console.log(`   Loaded ${Object.keys(overrides).length} manual overrides`);

  // ── Stage 2: PARSE ──
  console.log('\n2. Parsing filenames...');
  const filenames = raw.files.map((f) => f.filename);
  const parsed = parseFilenames(filenames);
  const withArtist = parsed.filter((p) => p.artist.length > 0);
  const noArtist = parsed.filter((p) => p.artist.length === 0);
  console.log(`   Parsed: ${withArtist.length} with artist, ${noArtist.length} title-only`);
  report.totalParsed = withArtist.length;
  report.titleOnlyCount = noArtist.length;

  if (noArtist.length > 0) {
    console.log('   Title-only files (AI will identify artist):');
    for (const p of noArtist) {
      console.log(`     - ${p.filename}`);
      report.titleOnlyFiles.push(p.filename);
    }
  }

  // ── Stage 3: DIFF ──
  console.log('\n3. Diffing against existing songs.json...');
  // Force mode reads the cache too. A failed AI batch restores the cached song.
  const existingSongs = await readExistingSongs();

  // Combine both: songs with artist + title-only songs (AI will identify artist)
  const allParsed = [...withArtist, ...noArtist];
  const plan = planEnrichment(allParsed, existingSongs, forceRefresh);
  const { songsToEnrich } = plan;
  report.removedExistingCount = plan.removedExistingCount;
  report.retriedCount = plan.retriedCount;

  console.log(
    forceRefresh
      ? `   Force mode: enriching all ${songsToEnrich.length} songs`
      : `   Songs to enrich: ${songsToEnrich.length} (${plan.keptSongs.length} cached, ${plan.retriedCount} retried after a failure, ${plan.removedExistingCount} removed)`,
  );

  // ── Stage 4: ENRICH ──
  console.log('\n4. AI enrichment...');
  let enrichedSongs: Song[] = [];

  if (songsToEnrich.length > 0) {
    const { results, stats, failedIndices } = await enrichWithAi(
      songsToEnrich.map((p) => ({ artist: p.artist, title: p.title })),
    );
    report.aiStats = stats;

    const built = buildEnrichedSongs(songsToEnrich, results, failedIndices, plan.index, overrides);
    enrichedSongs = built.songs;
    report.restoredCount = built.restoredCount;

    if (!forceRefresh) {
      report.addedSongs = enrichedSongs.map((s) => ({
        artist: s.artist,
        title: s.title,
        ...(s.enrichmentFailed ? { enrichmentFailed: true as const } : {}),
      }));
      report.addedCount = enrichedSongs.length;
    }

    console.log(`   Enriched: ${stats.enrichedCount} songs`);
    if (stats.failedBatches > 0) {
      console.log(`   Failed batches: ${stats.failedBatches} of ${stats.totalBatches}`);
      console.log(
        `   Not enriched: ${built.restoredCount} restored from the cache, ${built.placeholderCount} saved for a retry`,
      );
    }
  } else {
    console.log('   No new songs to enrich');
  }

  // ── Stage 5: MERGE ──
  console.log('\n5. Applying overrides, deduplicating, and merging...');

  // Overrides run before deduplication, so an overridden song can merge with its twin.
  const allSongs = [...plan.keptSongs, ...enrichedSongs];
  const dedupResult = finalizeSongs(allSongs, overrides, existingSongs);
  const songs = dedupResult.songs;
  report.duplicatesRemoved = dedupResult.duplicateGroups;
  report.duplicateRemovedCount = dedupResult.totalRemoved;
  console.log(
    `   ${allSongs.length} → ${songs.length} songs (${dedupResult.totalRemoved} duplicates removed)`,
  );
  console.log(`   Applied ${Object.keys(overrides).length} manual overrides`);

  // Analyze metadata coverage
  for (const song of songs) {
    if (!song.country) {
      report.missingMetadata.country.push({ artist: song.artist, title: song.title });
      report.missingMetadata.countryCount++;
    }
    if (!song.year) {
      report.missingMetadata.year.push({ artist: song.artist, title: song.title });
      report.missingMetadata.yearCount++;
    }
    if (!song.language) {
      report.missingMetadata.language.push({ artist: song.artist, title: song.title });
      report.missingMetadata.languageCount++;
    }
  }

  // Detect problematic songs
  report.problematicSongs = findProblematicSongs(songs);
  if (report.problematicSongs.length > 0) {
    console.log(`   ⚠️ ${report.problematicSongs.length} problematic songs detected`);
  }

  // Find inconsistent artist naming
  report.inconsistentArtists = findInconsistentArtists(songs);
  if (report.inconsistentArtists.length > 0) {
    console.log(`   ⚠️ ${report.inconsistentArtists.length} artists with inconsistent naming`);
  }

  // Data quality report
  const qualityReport = validateSongs(songs);
  if (qualityReport.length > 0) {
    for (const line of qualityReport) console.log(`   ${line}`);
  }

  // Write songs.json
  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, JSON.stringify(songs, null, 2), 'utf-8');
  console.log(`\n   Written ${songs.length} songs to ${OUTPUT_PATH}`);
  report.finalCount = songs.length;

  report.summaryStats.rawToFinal = songs.length;
  report.summaryStats.percentRetained = percentage(songs.length, raw.totalFiles);
  report.summaryStats.parseSuccessRate = percentage(report.totalParsed, raw.totalFiles);

  // Generate report
  const reportPath = await savePipelineReport(report);
  console.log(`   Report saved to ${reportPath}`);

  // Write songs.json and the report first. Then fail, so the workflow does not commit this run.
  if (allBatchesFailed(report.aiStats)) {
    console.error('\n❌ Every AI batch failed. The run has no new enrichment data.\n');
    process.exitCode = 1;
    return;
  }
  console.log('\nDone!\n');
}

export { generateId, deduplicateSongsWithTracking };

type ScanLookup = { filenames: Set<string>; keys: Set<string> };

function songKey(song: { artist: string; title: string }): string {
  return `${normalizeForDedup(song.artist)}||${normalizeForDedup(song.title)}`;
}

function buildScanLookup(parsedRawSongs: ParsedRawFile[]): ScanLookup {
  return {
    filenames: new Set(parsedRawSongs.map((song) => song.filename)),
    keys: new Set(parsedRawSongs.map(songKey)),
  };
}

/** All files that a song stands for: its own file and every file that dedup merged into it. */
function songFilenames(song: Song): string[] {
  return [
    ...(song.sourceFilename ? [song.sourceFilename] : []),
    ...(song.altSourceFilenames ?? []),
  ];
}

function isSongInScan(song: Song, scan: ScanLookup): boolean {
  const filenames = songFilenames(song);
  if (filenames.length > 0) return filenames.some((filename) => scan.filenames.has(filename));
  return scan.keys.has(songKey(song));
}

/**
 * Keep the cached songs whose files are still in the scan.
 * Failed placeholders are excluded, so the next enrichment replaces them.
 */
export function filterExistingSongsToRawFiles(
  existingSongs: Song[],
  parsedRawSongs: ParsedRawFile[],
): Song[] {
  const scan = buildScanLookup(parsedRawSongs);
  return existingSongs.filter((song) => !song.enrichmentFailed && isSongInScan(song, scan));
}

export interface ExistingSongIndex {
  existingByFilename: Map<string, Song>;
  /** Legacy songs that have no source filename. */
  existingByKey: Map<string, Song>;
}

/** Index the usable cached songs. Failed placeholders stay out, so the next run retries them. */
function buildExistingIndex(existingSongs: Song[]): ExistingSongIndex {
  const existingByFilename = new Map<string, Song>();
  const existingByKey = new Map<string, Song>();
  for (const song of existingSongs) {
    if (song.enrichmentFailed) continue;
    const filenames = songFilenames(song);
    if (filenames.length === 0) {
      existingByKey.set(songKey(song), song);
      continue;
    }
    for (const filename of filenames) existingByFilename.set(filename, song);
  }
  return { existingByFilename, existingByKey };
}

function findCachedSong(file: ParsedRawFile, index: ExistingSongIndex): Song | undefined {
  return index.existingByFilename.get(file.filename) ?? index.existingByKey.get(songKey(file));
}

export interface EnrichmentPlan {
  /** Cached songs to keep. Empty in force mode. */
  keptSongs: Song[];
  songsToEnrich: ParsedRawFile[];
  /** Cached songs whose files left the scan. */
  removedExistingCount: number;
  /** Failed placeholders whose files are still in the scan. */
  retriedCount: number;
  index: ExistingSongIndex;
}

/** Decide which songs the AI enriches and which cached songs the run keeps. */
export function planEnrichment(
  parsedRawSongs: ParsedRawFile[],
  existingSongs: Song[],
  forceRefresh: boolean,
): EnrichmentPlan {
  const scan = buildScanLookup(parsedRawSongs);
  const index = buildExistingIndex(existingSongs);

  let removedExistingCount = 0;
  let retriedCount = 0;
  for (const song of existingSongs) {
    if (!isSongInScan(song, scan)) removedExistingCount++;
    else if (song.enrichmentFailed) retriedCount++;
  }

  return {
    keptSongs: forceRefresh ? [] : filterExistingSongsToRawFiles(existingSongs, parsedRawSongs),
    songsToEnrich: forceRefresh
      ? parsedRawSongs
      : parsedRawSongs.filter((file) => !findCachedSong(file, index)),
    removedExistingCount,
    retriedCount,
    index,
  };
}

/**
 * A cached song keeps its ID when the AI names the same song again.
 * It also keeps its ID when a manual override uses that ID as its key.
 */
function keepsCachedId(
  cached: Song,
  result: AiEnrichmentResult,
  overrides: Record<string, ManualOverride>,
): boolean {
  return songKey(cached) === songKey(result) || Object.hasOwn(overrides, cached.id);
}

/**
 * Turn AI results into songs.
 * A failed song restores its cached record. A failed new song becomes a placeholder.
 * A successful song keeps the ID of its cached song, so a forced run does not change saved IDs.
 */
export function buildEnrichedSongs(
  parsedFiles: ParsedRawFile[],
  results: AiEnrichmentResult[],
  failedIndices: ReadonlySet<number>,
  index: ExistingSongIndex,
  overrides: Record<string, ManualOverride> = {},
): { songs: Song[]; restoredCount: number; placeholderCount: number } {
  const songs: Song[] = [];
  let restoredCount = 0;
  let placeholderCount = 0;

  for (const [i, file] of parsedFiles.entries()) {
    const result: AiEnrichmentResult | undefined = results[i];

    if (failedIndices.has(i) || !result) {
      const cached = findCachedSong(file, index);
      if (cached) {
        songs.push(cached);
        restoredCount++;
      } else {
        songs.push({
          id: generateId(file.artist, file.title),
          artist: file.artist,
          title: file.title,
          sourceFilename: file.filename,
          enrichmentFailed: true,
        });
        placeholderCount++;
      }
      continue;
    }

    const cached = findCachedSong(file, index);
    songs.push({
      id:
        cached && keepsCachedId(cached, result, overrides)
          ? cached.id
          : generateId(result.artist, result.title),
      artist: result.artist,
      title: result.title,
      sourceFilename: file.filename,
      ...(result.country ? { country: result.country } : {}),
      ...(result.language ? { language: result.language } : {}),
      ...(result.year ? { year: result.year } : {}),
    });
  }

  return { songs, restoredCount, placeholderCount };
}

/**
 * Give each song the ID of the cached song that has the same artist and title.
 * The generic artist context and the manual overrides can change a name after the AI names a song.
 * Those steps compute a new ID. This step puts the saved ID back, so users keep their wishlists.
 */
function restoreCachedIds(songs: Song[], cachedSongs: Song[]): Song[] {
  const idByKey = new Map<string, string>();
  for (const cached of cachedSongs) {
    if (cached.enrichmentFailed) continue;
    const key = songKey(cached);
    if (!idByKey.has(key)) idByKey.set(key, cached.id);
  }

  return songs.map((song) => {
    const id = idByKey.get(songKey(song));
    return id === undefined || id === song.id ? song : { ...song, id };
  });
}

/**
 * Apply the generic artist context and the manual overrides. Restore the cached IDs.
 * Then deduplicate and sort. Every returned song has a unique ID.
 */
export function finalizeSongs(
  songs: Song[],
  overrides: Record<string, ManualOverride>,
  cachedSongs: Song[] = [],
): DedupResult {
  const named = applyManualOverrides(applyGenericArtistContext(songs), overrides);
  return deduplicateSongsWithTracking(restoreCachedIds(named, cachedSongs));
}

export function allBatchesFailed(
  stats: Pick<AiEnrichmentStats, 'totalBatches' | 'failedBatches'>,
): boolean {
  return stats.totalBatches > 0 && stats.failedBatches === stats.totalBatches;
}

/** Return a whole-number percentage. Return 0 when the total is not positive. */
export function percentage(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

const GENERIC_ARTISTS_WITH_SOURCE_CONTEXT = new Set(['Disney', 'Traditional', 'Various Artists']);

export function applyGenericArtistContext(songs: Song[]): Song[] {
  return songs.map((song) => {
    if (!song.sourceFilename || !GENERIC_ARTISTS_WITH_SOURCE_CONTEXT.has(song.artist)) return song;

    const sourceArtist = parseFilenames([song.sourceFilename])[0]?.artist.trim();
    if (!sourceArtist || normalizeForDedup(sourceArtist) === normalizeForDedup(song.artist)) {
      return song;
    }

    const artist = `${song.artist} - ${sourceArtist}`;
    return { ...song, artist, id: generateId(artist, song.title) };
  });
}

export function validateSongs(songs: Song[]): string[] {
  const lines: string[] = [];
  const noArtist = songs.filter((s) => !s.artist);
  if (noArtist.length > 0) {
    lines.push(`WARNING: ${noArtist.length} songs have no artist`);
  }

  const inconsistent = findInconsistentArtists(songs);
  if (inconsistent.length > 0) {
    lines.push(`WARNING: ${inconsistent.length} artists have inconsistent naming`);
  }

  const noCountry = songs.filter((s) => !s.country).length;
  const noYear = songs.filter((s) => !s.year).length;
  const countryPct = percentage(songs.length - noCountry, songs.length);
  const yearPct = percentage(songs.length - noYear, songs.length);
  lines.push(`Metadata coverage: country ${countryPct}%, year ${yearPct}%`);
  lines.push(`Total: ${songs.length} songs`);

  return lines;
}

function findProblematicSongs(songs: Song[]): ProblematicSong[] {
  const problematic: ProblematicSong[] = [];

  for (const song of songs) {
    const issues: string[] = [];

    // No artist
    if (!song.artist) issues.push('Missing artist');

    // Trailing special characters (asterisks, quotes)
    if (/[*"']+$/.test(song.artist))
      issues.push(`Trailing special chars in artist: "${song.artist}"`);
    if (/[*"']+$/.test(song.title)) issues.push(`Trailing special chars in title: "${song.title}"`);

    // Wrapping quotes in artist or title
    if (/^['""''].*['""'']$/.test(song.artist))
      issues.push(`Wrapping quotes in artist: "${song.artist}"`);
    if (/^['""''].*['""'']$/.test(song.title))
      issues.push(`Wrapping quotes in title: "${song.title}"`);

    // All metadata missing
    if (!song.country && !song.year && !song.language) {
      issues.push('No metadata (country, year, language all missing)');
    }

    // Suspicious short artist (1 character)
    if (song.artist.length === 1) issues.push(`Suspiciously short artist: "${song.artist}"`);

    // Artist looks like a filename (contains file extensions)
    if (/\.(mp3|mp4|avi|mkv|cdg|kfn|mid|kar)/i.test(song.artist)) {
      issues.push(`Artist looks like a filename: "${song.artist}"`);
    }
    if (/\.(mp3|mp4|avi|mkv|cdg|kfn|mid|kar)/i.test(song.title)) {
      issues.push(`Title looks like a filename: "${song.title}"`);
    }

    if (issues.length > 0) {
      problematic.push({ artist: song.artist, title: song.title, issues });
    }
  }

  return problematic;
}

function findInconsistentArtists(songs: Song[]): Array<{ normalized: string; variants: string[] }> {
  const artistVariants = new Map<string, Set<string>>();
  for (const s of songs) {
    if (!s.artist) continue;
    const normalized = s.artist
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\p{L}\p{N}]/gu, '');
    if (!artistVariants.has(normalized)) artistVariants.set(normalized, new Set());
    artistVariants.get(normalized)!.add(s.artist);
  }

  return [...artistVariants.entries()]
    .filter(([, v]) => v.size > 1)
    .map(([normalized, variants]) => ({ normalized, variants: [...variants] }));
}

/** Make a value safe inside a Markdown table cell. */
export function escapeMarkdownCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function formatPipelineReport(report: PipelineReport): string {
  const { aiStats } = report;
  let md = '# Żyleta Karaoke — Pipeline Report\n\n';
  md += `Generated: ${report.generatedAt}\n\n`;

  if (allBatchesFailed(aiStats)) {
    md += '> ❌ Every AI batch failed. The pipeline exited with code 1.\n\n';
  }

  md += '## Summary\n\n';
  md += '| Metric | Value |\n|--------|-------|\n';
  md += `| Raw files | ${report.totalRawFiles} |\n`;
  md += `| Parsed (with artist) | ${report.totalParsed} (${report.summaryStats.parseSuccessRate}%) |\n`;
  md += `| Title-only (AI identified) | ${report.titleOnlyCount} |\n`;
  md += `| Songs removed (file no longer in the scan) | ${report.removedExistingCount} |\n`;
  md += `| Failed songs retried | ${report.retriedCount} |\n`;
  md += `| Songs restored from the cache after a failure | ${report.restoredCount} |\n`;
  md += `| Duplicates removed | ${report.duplicateRemovedCount} |\n`;
  md += `| Final songs | ${report.finalCount} |\n\n`;

  if (!report.isForceMode) {
    if (report.addedCount === 0) {
      md += '## Newly Added Songs\n\nNo new songs in this run.\n\n';
    } else {
      md += `## Newly Added Songs (${report.addedCount})\n\n`;
      for (const song of report.addedSongs) {
        const suffix = song.enrichmentFailed ? ' (not enriched)' : '';
        md += `- **${song.artist || '_(unknown artist)_'}** — ${song.title}${suffix}\n`;
      }
      md += '\n';
    }
  }

  md += '## AI Enrichment\n\n';
  md += '| Metric | Value |\n|--------|-------|\n';
  md += `| Provider | ${aiStats.provider} |\n`;
  md += `| Total batches | ${aiStats.totalBatches} |\n`;
  md += `| Songs enriched | ${aiStats.enrichedCount} |\n`;
  md += `| Songs not enriched (failed batches) | ${aiStats.skippedCount} |\n`;
  md += `| Failed batches | ${aiStats.failedBatches} of ${aiStats.totalBatches} |\n\n`;

  md += '### Enrichment Quality\n\n';
  md += '| Field | Filled | Null | Coverage |\n|-------|--------|------|----------|\n';
  const enrichmentRows: Array<[string, number]> = [
    ['Year', aiStats.nullYearCount],
    ['Country', aiStats.nullCountryCount],
    ['Language', aiStats.nullLanguageCount],
  ];
  for (const [field, nulls] of enrichmentRows) {
    const filled = Math.max(0, aiStats.enrichedCount - nulls);
    md += `| ${field} | ${filled} | ${nulls} | ${percentage(filled, aiStats.enrichedCount)}% |\n`;
  }
  md += '\n';

  md += '## Metadata Coverage (Final)\n\n';
  const countryPct = percentage(
    report.finalCount - report.missingMetadata.countryCount,
    report.finalCount,
  );
  const yearPct = percentage(
    report.finalCount - report.missingMetadata.yearCount,
    report.finalCount,
  );
  const langCovPct = percentage(
    report.finalCount - report.missingMetadata.languageCount,
    report.finalCount,
  );
  md += '| Field | Coverage | Missing |\n|-------|----------|----------|\n';
  md += `| Country | ${countryPct}% | ${report.missingMetadata.countryCount} |\n`;
  md += `| Year | ${yearPct}% | ${report.missingMetadata.yearCount} |\n`;
  md += `| Language | ${langCovPct}% | ${report.missingMetadata.languageCount} |\n\n`;

  if (report.titleOnlyFiles.length > 0) {
    md += `## Title-Only Files (${report.titleOnlyCount})\n\n`;
    md += 'These files had no artist in the filename — AI identified the artist.\n\n';
    for (const file of report.titleOnlyFiles) md += `- \`${file}\`\n`;
    md += '\n';
  }

  if (report.duplicatesRemoved.length > 0) {
    md += `## Duplicates Removed (${report.duplicateRemovedCount})\n\n`;
    for (const dup of report.duplicatesRemoved) {
      md += `- **${dup.normalizedKey}** (kept: \`${dup.keptId}\`)\n`;
    }
    md += '\n';
  }

  if (report.problematicSongs.length > 0) {
    md += `## Problematic Songs (${report.problematicSongs.length})\n\n`;
    md += 'Songs with data quality issues that may need manual review.\n\n';
    md += '| Artist | Title | Issues |\n|--------|-------|--------|\n';
    for (const song of report.problematicSongs) {
      const artist = escapeMarkdownCell(song.artist || '_(empty)_');
      const issues = escapeMarkdownCell(song.issues.join('; '));
      md += `| ${artist} | ${escapeMarkdownCell(song.title)} | ${issues} |\n`;
    }
    md += '\n';
  }

  if (report.inconsistentArtists.length > 0) {
    md += `## Inconsistent Artist Names (${report.inconsistentArtists.length})\n\n`;
    md += 'Same artist with different spellings/capitalizations in the database.\n\n';
    for (const entry of report.inconsistentArtists) {
      md += `- ${entry.variants.map((v) => `\`${v}\``).join(' vs ')}\n`;
    }
    md += '\n';
  }

  // List songs missing all metadata (most severe cases, max 50)
  const noMetadata = report.problematicSongs.filter((s) =>
    s.issues.some((i) => i.includes('No metadata')),
  );
  if (noMetadata.length > 0) {
    md += `## Songs Missing All Metadata (${noMetadata.length})\n\n`;
    md += 'These songs have no country, year, or language — may need manual overrides.\n\n';
    for (const song of noMetadata) {
      md += `- ${song.artist || '_(no artist)_'} — ${song.title}\n`;
    }
    md += '\n';
  }

  return md;
}

async function savePipelineReport(report: PipelineReport): Promise<string> {
  await fs.mkdir(REPORTS_DIR, { recursive: true });
  const dateStr = new Date().toISOString().split('T')[0];
  const reportPath = path.join(REPORTS_DIR, `${dateStr}_pipeline-report.md`);
  const md = formatPipelineReport(report);

  await fs.writeFile(reportPath, md, 'utf-8');

  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    await fs.appendFile(summaryPath, md, 'utf-8');
  }

  return reportPath;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
}
