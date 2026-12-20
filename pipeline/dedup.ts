import fs from 'node:fs/promises';
import { z } from 'zod';
import type { Song } from '../src/types/song.js';
import { ManualOverrideSchema } from './schemas.js';
import type { ManualOverride } from './schemas.js';

/**
 * Remove accents and combining marks from a string.
 * NFD does not split the Polish "ł", so this function maps it to "l".
 */
function foldDiacritics(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[łŁ]/g, 'l');
}

/**
 * Normalize a string for deduplication comparison.
 * Keeps letters and numbers of any script. Removes accents, punctuation,
 * and whitespace. Converts the result to lowercase.
 */
export function normalizeForDedup(value: string): string {
  return foldDiacritics(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** Build a song ID from artist and title. Keeps letters and numbers of any script. */
export function generateId(artist: string, title: string): string {
  return foldDiacritics(`${artist}-${title}`)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
}

export interface DuplicateGroup {
  normalizedKey: string;
  files: string[];
  keptId: string;
}

export interface DedupResult {
  songs: Song[];
  duplicateGroups: DuplicateGroup[];
  totalRemoved: number;
}

const MAX_GROUP_LABELS = 5;

function dedupKey(song: Song): string {
  return `${normalizeForDedup(song.artist)}||${normalizeForDedup(song.title)}`;
}

function metadataScore(song: Song): number {
  return (song.country ? 1 : 0) + (song.language ? 1 : 0) + (song.year ? 1 : 0);
}

/** A clean song always beats a failed placeholder. Otherwise the song with more metadata wins. */
function beatsCurrentWinner(candidate: Song, winner: Song): boolean {
  if (Boolean(candidate.enrichmentFailed) !== Boolean(winner.enrichmentFailed)) {
    return Boolean(winner.enrichmentFailed);
  }
  return metadataScore(candidate) > metadataScore(winner);
}

/** Record the file names of the absorbed songs, so the next run does not enrich them again. */
function withAbsorbedFilenames(winner: Song, members: Song[]): Song {
  const alternatives = new Set<string>(winner.altSourceFilenames ?? []);
  for (const member of members) {
    if (member.sourceFilename) alternatives.add(member.sourceFilename);
    for (const alternative of member.altSourceFilenames ?? []) alternatives.add(alternative);
  }
  if (winner.sourceFilename) alternatives.delete(winner.sourceFilename);

  const merged: Song = { ...winner };
  if (alternatives.size > 0) merged.altSourceFilenames = [...alternatives];
  else delete merged.altSourceFilenames;
  return merged;
}

/**
 * Give every song a unique ID. The first song keeps its ID. Each later song that shares
 * the ID gets the lowest free suffix: "-2", "-3", and so on. Suffixes never match an existing ID.
 */
function withUniqueIds(songs: Song[]): Song[] {
  const used = new Set<string>();
  const reserved = new Set(songs.map((song) => song.id));

  return songs.map((song) => {
    if (!used.has(song.id)) {
      used.add(song.id);
      return song;
    }
    let suffix = 2;
    while (reserved.has(`${song.id}-${suffix}`)) suffix++;
    const id = `${song.id}-${suffix}`;
    reserved.add(id);
    used.add(id);
    return { ...song, id };
  });
}

/**
 * Remove duplicate songs in one pass. Keep the song with the most metadata.
 * Return the surviving songs sorted by artist. Each surviving song has a unique ID.
 */
export function deduplicateSongsWithTracking(songs: Song[]): DedupResult {
  const groupIndexByKey = new Map<string, number>();
  const groups: Array<{ key: string; winner: Song; members: Song[] }> = [];

  for (const song of songs) {
    const key = dedupKey(song);
    const groupIndex = groupIndexByKey.get(key);
    if (groupIndex === undefined) {
      groupIndexByKey.set(key, groups.length);
      groups.push({ key, winner: song, members: [song] });
      continue;
    }
    const group = groups[groupIndex];
    group.members.push(song);
    if (beatsCurrentWinner(song, group.winner)) group.winner = song;
  }

  const keptSongs = groups.map((group) =>
    group.members.length === 1 ? group.winner : withAbsorbedFilenames(group.winner, group.members),
  );
  const uniqueSongs = withUniqueIds(keptSongs);
  const duplicateGroups: DuplicateGroup[] = [];
  for (const [index, group] of groups.entries()) {
    if (group.members.length === 1) continue;
    duplicateGroups.push({
      normalizedKey: group.key,
      files: group.members.slice(0, MAX_GROUP_LABELS).map((s) => `${s.artist} - ${s.title}`),
      keptId: uniqueSongs[index].id,
    });
  }

  const collator = new Intl.Collator('pl', { sensitivity: 'base' });
  uniqueSongs.sort((a, b) => collator.compare(a.artist, b.artist));

  return {
    songs: uniqueSongs,
    duplicateGroups,
    totalRemoved: songs.length - uniqueSongs.length,
  };
}

const OverridesFileSchema = z.record(z.string(), z.unknown());

/**
 * Load the manual overrides file. Return an empty object when the file does not exist.
 * Throw when the file is unreadable, is not valid JSON, or holds an invalid override.
 */
export async function loadOverrides(filepath: string): Promise<Record<string, ManualOverride>> {
  let data: string;
  try {
    data = await fs.readFile(filepath, 'utf-8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }

  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Manual overrides file ${filepath} is not valid JSON: ${reason}`, {
      cause: error,
    });
  }

  const entries = OverridesFileSchema.safeParse(json);
  if (!entries.success) {
    throw new Error(`Manual overrides file ${filepath} must hold a JSON object.`);
  }

  const overrides: Record<string, ManualOverride> = {};
  for (const [key, value] of Object.entries(entries.data)) {
    // Keys that start with "_" hold notes for editors.
    if (key.startsWith('_')) continue;
    const parsed = ManualOverrideSchema.safeParse(value);
    if (!parsed.success) {
      const details = parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'value'}: ${issue.message}`)
        .join(', ');
      throw new Error(`Invalid manual override "${key}" in ${filepath}: ${details}`);
    }
    overrides[key] = parsed.data;
  }
  return overrides;
}

export function applyManualOverrides(
  songs: Song[],
  overrides: Record<string, ManualOverride>,
): Song[] {
  if (Object.keys(overrides).length === 0) return songs;

  return songs.map((song) => {
    const override =
      overrides[song.id] ?? (song.sourceFilename ? overrides[song.sourceFilename] : undefined);
    if (!override) return song;

    const artist = override.artist ?? song.artist;
    const title = override.title ?? song.title;
    const identityChanged = artist !== song.artist || title !== song.title;

    const result: Song = {
      ...song,
      id: identityChanged ? generateId(artist, title) : song.id,
      artist,
      title,
    };
    if (override.country === null) delete result.country;
    else if (override.country !== undefined) result.country = override.country;
    if (override.language === null) delete result.language;
    else if (override.language !== undefined) result.language = override.language;
    if (override.year !== undefined) result.year = override.year;
    return result;
  });
}
