import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import {
  allBatchesFailed,
  applyGenericArtistContext,
  buildEnrichedSongs,
  createEmptyReport,
  deduplicateSongsWithTracking,
  escapeMarkdownCell,
  filterExistingSongsToRawFiles,
  finalizeSongs,
  formatPipelineReport,
  generateId,
  percentage,
  planEnrichment,
  validateSongs,
} from '../process-filelist';
import {
  applyManualOverrides,
  deduplicateSongsWithTracking as deduplicateFromDedup,
  loadOverrides,
  normalizeForDedup,
} from '../dedup';
import { SongsArraySchema } from '../schemas';
import type { AiEnrichmentResult } from '../ai-enricher';
import type { Song } from '../../src/types/song';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const rawFilelistPath = 'pipeline/input/raw-filelist.json';
const overridesPath = path.join(root, 'pipeline/input/manual-overrides.json');
const songsPath = path.join(root, 'pipeline/output/songs.json');
const MIRAMI_CYRILLIC_FILENAME = 'Mirami & VovaZiLvova - Sexualna (cyrylica).kfn';

describe('karaoke laptop sync', () => {
  it('uploads the file watched by the processing workflow', () => {
    const scanner = fs.readFileSync(
      path.join(root, 'pipeline/remote-scan/scan-and-upload.ps1'),
      'utf-8',
    );
    const workflow = fs.readFileSync(path.join(root, '.github/workflows/update-songs.yml'), 'utf-8');

    expect(scanner).toContain(`contents/${rawFilelistPath}`);
    expect(workflow).toContain(rawFilelistPath);
    expect(scanner).not.toContain('contents/data/raw-filelist.json');
  });

  it('keeps regular laptop updates to one automatic workflow path', () => {
    const regularUpdate = fs.readFileSync(
      path.join(root, 'pipeline/remote-scan/aktualizuj-liste.bat'),
      'utf-8',
    );
    const processWorkflow = fs.readFileSync(
      path.join(root, '.github/workflows/update-songs.yml'),
      'utf-8',
    );
    const deployWorkflow = fs.readFileSync(path.join(root, '.github/workflows/deploy.yml'), 'utf-8');

    expect(regularUpdate).not.toContain('actions/workflows/update-songs.yml/dispatches');
    expect(processWorkflow).toContain('SONG_UPDATE_TOKEN');
    expect(processWorkflow).toContain('persist-credentials: false');
    expect(processWorkflow).toContain('gh pr create');
    expect(processWorkflow).toContain('gh pr merge');
    expect(processWorkflow).toContain('gh pr checks');
    expect(processWorkflow).toContain('mergeStateStatus');
    expect(processWorkflow).toContain('Waiting for PR #$PR_NUMBER checks');
    expect(processWorkflow).not.toContain('--auto');
    expect(processWorkflow).not.toContain('git push origin HEAD:master');
    expect(processWorkflow).not.toContain('uses: actions/deploy-pages@');
    expect(deployWorkflow).toContain('pipeline/input/raw-filelist.json');
    expect(deployWorkflow).toContain('uses: actions/deploy-pages@');
  });

  it.each([false, true])(
    'refreshes a generated PR after master changes and reports API failures (%s)',
    (failUpdate) => {
      const workflow = fs.readFileSync(
        path.join(root, '.github/workflows/update-songs.yml'),
        'utf-8',
      ).replaceAll('\r\n', '\n');
      const loop = workflow.match(/ {10}for attempt in \{1\.\.60\}; do[\s\S]*? {10}done/);
      if (!loop) throw new Error('The generated PR loop was not found.');
      const directory = fs.mkdtempSync(path.join(tmpdir(), 'song-pr-loop-'));
      try {
        const result = spawnSync(
          'bash',
          [
            '-e',
            '-o',
            'pipefail',
            '-c',
            `
              gh() {
                case "$*" in
                  'pr view 42 --json state --jq .state')
                    if [ -f "$TEST_DIRECTORY/updated" ]; then echo MERGED; else echo OPEN; fi ;;
                  'pr view 42 --json mergeStateStatus --jq .mergeStateStatus') echo BEHIND ;;
                  'pr view 42 --json headRefOid --jq .headRefOid') echo checked-head ;;
                  'pr checks 42 --json name,bucket,state')
                    echo '[{"name":"build","bucket":"pass","state":"SUCCESS"}]' ;;
                  'api --method PUT repos/owner/repo/pulls/42/update-branch -f expected_head_sha=checked-head')
                    echo checked-head > "$TEST_DIRECTORY/request"
                    if [ "$FAIL_UPDATE" = true ]; then return 1; fi
                    touch "$TEST_DIRECTORY/updated" ;;
                  *) echo "Unexpected command: $*" >&2; return 1 ;;
                esac
              }
              sleep() { :; }
              PR_NUMBER=42
              GITHUB_REPOSITORY=owner/repo
              ${loop[0]}
              exit 2
            `,
          ],
          {
            encoding: 'utf-8',
            env: {
              ...process.env,
              TEST_DIRECTORY: directory,
              FAIL_UPDATE: String(failUpdate),
            },
          },
        );
        expect(result.status, result.stderr).toBe(failUpdate ? 1 : 0);
        expect(fs.readFileSync(path.join(directory, 'request'), 'utf-8').trim()).toBe(
          'checked-head',
        );
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    },
  );

  it('drops songs removed from the latest laptop scan', () => {
    const songs = filterExistingSongsToRawFiles(
      [
        {
          id: 'keep',
          artist: 'Keep',
          title: 'Me',
          sourceFilename: 'Keep - Me.cdg',
        },
        {
          id: 'remove',
          artist: 'Gone',
          title: 'Song',
          sourceFilename: 'Gone - Song.cdg',
        },
      ],
      [{ filename: 'Keep - Me.cdg', artist: 'Keep', title: 'Me' }],
    );

    expect(songs.map((song) => song.id)).toEqual(['keep']);
  });

  it('keeps source context for generic AI artists', () => {
    const songs = applyGenericArtistContext([
      {
        id: 'aladdin-friend-like-me',
        artist: 'Disney',
        title: 'Friend Like Me',
        sourceFilename: 'Aladdin - Friend Like Me.mp4',
      },
      {
        id: 'szanty-bijatyka',
        artist: 'Traditional',
        title: 'Bijatyka',
        sourceFilename: 'Szanty - Bijatyka.kfn',
      },
      {
        id: 'abba-waterloo',
        artist: 'ABBA',
        title: 'Waterloo',
        sourceFilename: 'ABBA - Waterloo.kfn',
      },
    ]);

    expect(songs.map((song) => song.artist)).toEqual([
      'Disney - Aladdin',
      'Traditional - Szanty',
      'ABBA',
    ]);
  });
});

describe('unicode pipeline helpers', () => {
  it('keeps Cyrillic letters and folds Polish l-stroke in dedup keys', () => {
    expect(normalizeForDedup('Звезда')).toBe('звезда');
    expect(normalizeForDedup('Żółty')).toBe('zolty');
    expect(normalizeForDedup('ŁÓDŹ')).toBe('lodz');
  });

  it('builds non-empty IDs from Latin, Polish, and Cyrillic input', () => {
    expect(generateId("5'nizza", 'Soldat')).toBe('5-nizza-soldat');
    expect(generateId('Bum', 'Kanikuły')).toBe('bum-kanikuly');
    expect(generateId('t.A.T.u.', 'Nas nie dogoniat')).toBe('t-a-t-u-nas-nie-dogoniat');
    expect(generateId('Витас', 'Звезда')).toBe('витас-звезда');
  });
});

describe('manual overrides', () => {
  it('matches by song ID and by source filename', () => {
    const songs: Song[] = [
      { id: 'by-id', artist: 'Old', title: 'Song', sourceFilename: 'a.kfn' },
      { id: 'by-file', artist: 'Old', title: 'Other', sourceFilename: 'b.kfn' },
      { id: 'untouched', artist: 'Same', title: 'Song', sourceFilename: 'c.kfn' },
    ];

    const result = applyManualOverrides(songs, {
      'by-id': { artist: 'New', title: 'Song', year: 1999 },
      'b.kfn': { title: 'Renamed' },
    });

    expect(result.map((song) => [song.id, song.artist, song.title])).toEqual([
      ['new-song', 'New', 'Song'],
      ['old-renamed', 'Old', 'Renamed'],
      ['untouched', 'Same', 'Song'],
    ]);
    expect(result[0].year).toBe(1999);
    expect(result[1].sourceFilename).toBe('b.kfn');
  });

  it('keeps the existing ID when an override does not change artist or title', () => {
    const songs: Song[] = [
      { id: 'm-ody-skiny-schafter-dvd', artist: 'Mlodyskiny x schafter', title: 'DVD' },
    ];

    const result = applyManualOverrides(songs, {
      'm-ody-skiny-schafter-dvd': { artist: 'Mlodyskiny x schafter', title: 'DVD', year: 2019 },
    });

    expect(result[0].id).toBe('m-ody-skiny-schafter-dvd');
    expect(result[0].year).toBe(2019);
  });

  it('omits country and language when an override sets them to null', () => {
    const result = applyManualOverrides(
      [{ id: 'x', artist: 'X', title: 'Y', country: 'PL', language: 'EN', year: 2000 }],
      { x: { country: null, language: null } },
    );

    expect(result[0]).not.toHaveProperty('country');
    expect(result[0]).not.toHaveProperty('language');
    expect(result[0].year).toBe(2000);
  });

  it('sets country and language from an override and keeps unrelated fields', () => {
    const result = applyManualOverrides(
      [
        {
          id: 'x',
          artist: 'X',
          title: 'Y',
          sourceFilename: 'x.kfn',
          altSourceFilenames: ['x2.kfn'],
          enrichmentFailed: true,
        },
      ],
      { x: { country: 'PL', language: 'EN' } },
    );

    expect(result[0]).toMatchObject({
      country: 'PL',
      language: 'EN',
      altSourceFilenames: ['x2.kfn'],
      enrichmentFailed: true,
    });
  });

  it('merges an overridden Mirami entry with the existing song without duplicate IDs', async () => {
    const overrides = await loadOverrides(overridesPath);
    const songs: Song[] = [
      {
        id: 'mirami-vovazilvova-sexualna',
        artist: 'Mirami & VovaZiLvova',
        title: 'Sexualna',
        year: 2020,
        sourceFilename: 'Mirami & VovaZilvova - Sexualna (zapis fonetyczny).kfn',
      },
      {
        id: 'mirami-vovazilvova',
        artist: 'Mirami & VovaZiLvova',
        title: 'Сексуальна',
        year: 2020,
        sourceFilename: MIRAMI_CYRILLIC_FILENAME,
      },
    ];

    const overridden = applyManualOverrides(songs, overrides);
    const { songs: merged } = deduplicateSongsWithTracking(overridden);

    expect(overridden.map((song) => song.id)).toEqual([
      'mirami-vovazilvova-sexualna',
      'mirami-vovazilvova-sexualna',
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0].id).toBe('mirami-vovazilvova-sexualna');
    expect(new Set(merged.map((song) => song.id)).size).toBe(merged.length);
  });
});

const MIRAMI_PHONETIC_FILENAME = 'Mirami & VovaZilvova - Sexualna (zapis fonetyczny).kfn';

function rawFile(filename: string, artist = 'Artist', title = 'Title') {
  return { filename, artist, title };
}

function aiResult(
  artist: string,
  title: string,
  extras: Partial<AiEnrichmentResult> = {},
): AiEnrichmentResult {
  return { artist, title, country: null, language: null, year: null, ...extras };
}

const scratchDirectories: string[] = [];

function writeOverridesFile(content: string): string {
  const cacheDirectory = path.join(root, 'node_modules', '.cache');
  fs.mkdirSync(cacheDirectory, { recursive: true });
  const directory = fs.mkdtempSync(path.join(cacheDirectory, 'overrides-test-'));
  scratchDirectories.push(directory);
  const file = path.join(directory, 'overrides.json');
  fs.writeFileSync(file, content, 'utf-8');
  return file;
}

afterEach(() => {
  for (const directory of scratchDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

describe('existing song cache', () => {
  const merged: Song = {
    id: 'mirami-vovazilvova-sexualna',
    artist: 'Mirami & VovaZiLvova',
    title: 'Sexualna',
    sourceFilename: MIRAMI_PHONETIC_FILENAME,
    altSourceFilenames: [MIRAMI_CYRILLIC_FILENAME],
  };
  const failed: Song = {
    id: 'a-b',
    artist: 'A',
    title: 'B',
    sourceFilename: 'A - B.kfn',
    enrichmentFailed: true,
  };

  it('does not enrich an absorbed alternative file again', () => {
    const plan = planEnrichment(
      [rawFile(MIRAMI_PHONETIC_FILENAME), rawFile(MIRAMI_CYRILLIC_FILENAME)],
      [merged],
      false,
    );

    expect(plan.songsToEnrich).toEqual([]);
    expect(plan.keptSongs).toEqual([merged]);
    expect(plan.removedExistingCount).toBe(0);
  });

  it('keeps a merged song while only its alternative file remains in the scan', () => {
    const scan = [rawFile(MIRAMI_CYRILLIC_FILENAME)];

    expect(filterExistingSongsToRawFiles([merged], scan)).toEqual([merged]);
    expect(planEnrichment(scan, [merged], false).songsToEnrich).toEqual([]);
  });

  it('drops a merged song when none of its files remain in the scan', () => {
    const plan = planEnrichment([rawFile('Other - Song.kfn')], [merged], false);

    expect(plan.keptSongs).toEqual([]);
    expect(plan.removedExistingCount).toBe(1);
    expect(plan.songsToEnrich.map((song) => song.filename)).toEqual(['Other - Song.kfn']);
  });

  it('retries a failed placeholder instead of keeping it', () => {
    const scan = [rawFile('A - B.kfn', 'A', 'B')];

    expect(filterExistingSongsToRawFiles([failed], scan)).toEqual([]);
    const plan = planEnrichment(scan, [failed], false);
    expect(plan.keptSongs).toEqual([]);
    expect(plan.songsToEnrich).toEqual(scan);
    expect(plan.retriedCount).toBe(1);
    expect(plan.removedExistingCount).toBe(0);
  });

  it('counts a failed placeholder whose file left the scan as removed, not retried', () => {
    const plan = planEnrichment([rawFile('Other - Song.kfn')], [failed], false);

    expect(plan.retriedCount).toBe(0);
    expect(plan.removedExistingCount).toBe(1);
  });

  it('enriches every file in force mode and keeps no cached song', () => {
    const cached: Song = { id: 'a-b', artist: 'A', title: 'B', sourceFilename: 'A - B.kfn' };
    const scan = [rawFile('A - B.kfn', 'A', 'B'), rawFile('C - D.kfn', 'C', 'D')];

    const plan = planEnrichment(scan, [cached], true);

    expect(plan.songsToEnrich).toEqual(scan);
    expect(plan.keptSongs).toEqual([]);
  });

  it('enriches only uncached files in incremental mode', () => {
    const cached: Song = { id: 'a-b', artist: 'A', title: 'B', sourceFilename: 'A - B.kfn' };
    const scan = [rawFile('A - B.kfn', 'A', 'B'), rawFile('C - D.kfn', 'C', 'D')];

    const plan = planEnrichment(scan, [cached], false);

    expect(plan.songsToEnrich.map((song) => song.filename)).toEqual(['C - D.kfn']);
    expect(plan.keptSongs).toEqual([cached]);
  });
});

describe('enrichment results', () => {
  it('builds a clean song from a successful result without a failure flag', () => {
    const scan = [rawFile('abba - waterloo.kfn', 'abba', 'waterloo')];
    const plan = planEnrichment(scan, [], false);

    const built = buildEnrichedSongs(
      scan,
      [aiResult('ABBA', 'Waterloo', { year: 1974, country: 'Sweden', language: 'EN' })],
      new Set(),
      plan.index,
    );

    expect(built.songs).toEqual([
      {
        id: 'abba-waterloo',
        artist: 'ABBA',
        title: 'Waterloo',
        sourceFilename: 'abba - waterloo.kfn',
        country: 'Sweden',
        language: 'EN',
        year: 1974,
      },
    ]);
    expect(built.songs[0]).not.toHaveProperty('enrichmentFailed');
    expect(built.placeholderCount).toBe(0);
    expect(built.restoredCount).toBe(0);
  });

  it('saves a failed new song as a placeholder with parsed data in incremental mode', () => {
    const scan = [rawFile('abba - waterloo.kfn', 'abba', 'waterloo')];
    const plan = planEnrichment(scan, [], false);

    const built = buildEnrichedSongs(scan, [aiResult('abba', 'waterloo')], new Set([0]), plan.index);

    expect(built.songs).toEqual([
      {
        id: 'abba-waterloo',
        artist: 'abba',
        title: 'waterloo',
        sourceFilename: 'abba - waterloo.kfn',
        enrichmentFailed: true,
      },
    ]);
    expect(built.placeholderCount).toBe(1);
  });

  it('restores the cached song when a force-mode batch fails and keeps its original ID', () => {
    const cached: Song = {
      id: 'bum-kanikuły',
      artist: 'Bum',
      title: 'Kanikuły',
      sourceFilename: 'Bum - Kanikuły.kfn',
      altSourceFilenames: ['Bum - Kanikuly.kfn'],
      year: 2006,
      country: 'PL',
    };
    const scan = [rawFile('Bum - Kanikuły.kfn', 'Bum', 'Kanikuły')];
    const plan = planEnrichment(scan, [cached], true);

    const built = buildEnrichedSongs(scan, [aiResult('Bum', 'Kanikuły')], new Set([0]), plan.index);

    expect(built.songs).toEqual([cached]);
    expect(built.restoredCount).toBe(1);
    expect(built.placeholderCount).toBe(0);
  });

  it('restores a cached song through its alternative filename', () => {
    const cached: Song = {
      id: 'mirami-vovazilvova-sexualna',
      artist: 'Mirami & VovaZiLvova',
      title: 'Sexualna',
      sourceFilename: MIRAMI_PHONETIC_FILENAME,
      altSourceFilenames: [MIRAMI_CYRILLIC_FILENAME],
    };
    const scan = [rawFile(MIRAMI_CYRILLIC_FILENAME, 'Mirami', 'Сексуальна')];
    const plan = planEnrichment(scan, [cached], true);

    const built = buildEnrichedSongs(scan, [aiResult('Mirami', 'Sexualna')], new Set([0]), plan.index);

    expect(built.songs).toEqual([cached]);
  });

  it('replaces a retried placeholder with one clean song and no duplicate', () => {
    const scan = [rawFile('abba - waterloo.kfn', 'abba', 'waterloo')];
    const firstRun = planEnrichment(scan, [], false);
    const firstBuilt = buildEnrichedSongs(scan, [aiResult('abba', 'waterloo')], new Set([0]), firstRun.index);
    const stored = finalizeSongs(firstBuilt.songs, {}).songs;
    expect(stored[0].enrichmentFailed).toBe(true);

    const secondRun = planEnrichment(scan, stored, false);
    expect(secondRun.songsToEnrich).toEqual(scan);
    const secondBuilt = buildEnrichedSongs(
      secondRun.songsToEnrich,
      [aiResult('ABBA', 'Waterloo', { year: 1974 })],
      new Set(),
      secondRun.index,
    );
    const final = finalizeSongs([...secondRun.keptSongs, ...secondBuilt.songs], {}).songs;

    expect(final).toHaveLength(1);
    expect(final[0]).toMatchObject({ id: 'abba-waterloo', artist: 'ABBA', year: 1974 });
    expect(final[0]).not.toHaveProperty('enrichmentFailed');
  });

  it('keeps one placeholder when a retried song fails again', () => {
    const failed: Song = {
      id: 'a-b',
      artist: 'A',
      title: 'B',
      sourceFilename: 'A - B.kfn',
      enrichmentFailed: true,
    };
    const scan = [rawFile('A - B.kfn', 'A', 'B')];
    const plan = planEnrichment(scan, [failed], false);

    const built = buildEnrichedSongs(scan, [aiResult('A', 'B')], new Set([0]), plan.index);
    const final = finalizeSongs([...plan.keptSongs, ...built.songs], {}).songs;

    expect(final).toEqual([failed]);
  });
});

describe('song ID stability in force mode', () => {
  const AKCENT_FILENAME = 'Akcent - Biała mewa.kfn';
  const legacy: Song = {
    id: 'akcent-bia-a-mewa',
    artist: 'Akcent',
    title: 'Biała mewa',
    sourceFilename: AKCENT_FILENAME,
    country: 'PL',
    year: 2002,
  };
  const scan = [rawFile(AKCENT_FILENAME, 'Akcent', 'Biała mewa')];

  it('keeps the cached ID with the Polish ł when the AI names the same song again', () => {
    const plan = planEnrichment(scan, [legacy], true);

    const built = buildEnrichedSongs(
      scan,
      [aiResult('Akcent', 'Biala Mewa', { country: 'PL', year: 2003 })],
      new Set(),
      plan.index,
    );

    expect(built.songs).toEqual([
      {
        id: 'akcent-bia-a-mewa',
        artist: 'Akcent',
        title: 'Biala Mewa',
        sourceFilename: AKCENT_FILENAME,
        country: 'PL',
        year: 2003,
      },
    ]);
  });

  it('computes a clean ID when the AI names a different song', () => {
    const plan = planEnrichment(scan, [legacy], true);

    const built = buildEnrichedSongs(
      scan,
      [aiResult('Akcent', 'Biała mewa (Remix)')],
      new Set(),
      plan.index,
    );

    expect(built.songs[0].id).toBe('akcent-biala-mewa-remix');
  });

  it('computes a clean ID when it retries a failed placeholder', () => {
    const placeholder: Song = { ...legacy, enrichmentFailed: true };
    const plan = planEnrichment(scan, [placeholder], false);

    const built = buildEnrichedSongs(
      plan.songsToEnrich,
      [aiResult('Akcent', 'Biała mewa')],
      new Set(),
      plan.index,
    );

    expect(built.songs[0].id).toBe('akcent-biala-mewa');
    expect(built.songs[0]).not.toHaveProperty('enrichmentFailed');
  });

  it('keeps an ID that a manual override names, even when the AI names another song', () => {
    const cached: Song = {
      id: 'm-ody-skiny-schafter-dvd',
      artist: 'Mlodyskiny x schafter',
      title: 'DVD',
      sourceFilename: 'Mlodyskiny x schafter - DVD.kfn',
    };
    const overrides = { 'm-ody-skiny-schafter-dvd': { artist: 'Mlodyskiny x schafter' } };
    const dvdScan = [rawFile('Mlodyskiny x schafter - DVD.kfn', 'Mlodyskiny x schafter', 'DVD')];
    const plan = planEnrichment(dvdScan, [cached], true);

    const built = buildEnrichedSongs(
      dvdScan,
      [aiResult('Młody Skiny Schafter', 'DVD')],
      new Set(),
      plan.index,
      overrides,
    );

    expect(built.songs[0].id).toBe('m-ody-skiny-schafter-dvd');
  });

  it('reproduces every cached ID in a whole force run', () => {
    const overrideKey = 'rudi-schuberth-mowili-na-nia-s-once';
    const cachedSongs: Song[] = [
      legacy,
      {
        id: 'disney-friend-like-me',
        artist: 'Disney - Aladdin',
        title: 'Friend Like Me',
        sourceFilename: 'Aladdin - Friend Like Me.mp4',
      },
      {
        id: overrideKey,
        artist: 'Rozzi Rozmus',
        title: 'Mówili na nią słońce',
        sourceFilename: 'Rozzi Rozmus - Mówili na nią słońce.kfn',
      },
      {
        id: '1-8-7-jak-zapomniec',
        artist: 'Jeden Osiem L',
        title: 'Jak zapomnieć',
        sourceFilename: 'Jeden Osiem L - Jak zapomnieć.kfn',
      },
    ];
    const overrides = {
      [overrideKey]: { artist: 'Rozzi Rozmus', title: 'Mówili na nią słońce' },
      '1-8-7-jak-zapomniec': { artist: 'Jeden Osiem L', title: 'Jak zapomnieć' },
    };
    const forceScan = cachedSongs.map((song) => rawFile(song.sourceFilename ?? '', 'x', 'y'));
    const plan = planEnrichment(forceScan, cachedSongs, true);

    const built = buildEnrichedSongs(
      plan.songsToEnrich,
      [
        aiResult('Akcent', 'Biała mewa'),
        aiResult('Disney', 'Friend Like Me'),
        aiResult('Rudi Schuberth', 'Mówili na nią słońce'),
        aiResult('1.8.7', 'Jak zapomnieć'),
      ],
      new Set(),
      plan.index,
      overrides,
    );
    const final = finalizeSongs(built.songs, overrides, cachedSongs).songs;

    expect(final.map((song) => song.id).sort()).toEqual(cachedSongs.map((song) => song.id).sort());
    expect(final.map((song) => song.artist).sort()).toEqual(
      cachedSongs.map((song) => song.artist).sort(),
    );
  });

  it('gives a new song with a cached identity the cached ID after deduplication', () => {
    const duplicate: Song = {
      id: 'akcent-biala-mewa',
      artist: 'Akcent',
      title: 'Biala mewa',
      sourceFilename: 'Akcent - Biala mewa.kfn',
      country: 'PL',
      language: 'PL',
      year: 2002,
    };

    const final = finalizeSongs([legacy, duplicate], {}, [legacy]).songs;

    expect(final).toHaveLength(1);
    expect(final[0].id).toBe('akcent-bia-a-mewa');
  });
});

describe('generic artist context', () => {
  it('recomputes the ID when the artist changes and keeps other IDs', () => {
    const songs = applyGenericArtistContext([
      {
        id: 'disney-friend-like-me',
        artist: 'Disney',
        title: 'Friend Like Me',
        sourceFilename: 'Aladdin - Friend Like Me.mp4',
      },
      {
        id: 'abba-waterloo',
        artist: 'ABBA',
        title: 'Waterloo',
        sourceFilename: 'ABBA - Waterloo.kfn',
      },
    ]);

    expect(songs.map((song) => [song.id, song.artist])).toEqual([
      ['disney-aladdin-friend-like-me', 'Disney - Aladdin'],
      ['abba-waterloo', 'ABBA'],
    ]);
  });
});

describe('finalizeSongs', () => {
  it('applies overrides before deduplication so an overridden song merges with its twin', () => {
    const songs: Song[] = [
      {
        id: 'a-x',
        artist: 'A',
        title: 'X',
        year: 2000,
        country: 'PL',
        sourceFilename: 'a.kfn',
      },
      { id: 'a-y', artist: 'A', title: 'Y', sourceFilename: 'b.kfn' },
    ];

    const result = finalizeSongs(songs, { 'b.kfn': { title: 'X' } });

    expect(result.songs).toHaveLength(1);
    expect(result.songs[0]).toMatchObject({
      id: 'a-x',
      year: 2000,
      sourceFilename: 'a.kfn',
      altSourceFilenames: ['b.kfn'],
    });
    expect(result.totalRemoved).toBe(1);
  });

  it('sorts by the artist that an override sets', () => {
    const songs: Song[] = [
      { id: 'b-one', artist: 'B', title: 'One' },
      { id: 'z-two', artist: 'Z', title: 'Two' },
    ];

    const result = finalizeSongs(songs, { 'z-two': { artist: 'A' } });

    expect(result.songs.map((song) => song.id)).toEqual(['a-two', 'b-one']);
  });

  it('applies generic artist context before deduplication', () => {
    const songs: Song[] = [
      {
        id: 'disney-friend-like-me',
        artist: 'Disney',
        title: 'Friend Like Me',
        sourceFilename: 'Aladdin - Friend Like Me.mp4',
      },
      {
        id: 'disney-friend-like-me',
        artist: 'Disney',
        title: 'Friend Like Me',
        sourceFilename: 'Mulan - Friend Like Me.mp4',
      },
    ];

    const result = finalizeSongs(songs, {});

    expect(result.songs.map((song) => song.id).sort()).toEqual([
      'disney-aladdin-friend-like-me',
      'disney-mulan-friend-like-me',
    ]);
  });

  it('gives distinct songs that share a generated ID unique IDs and keeps other IDs', () => {
    const songs: Song[] = [
      { id: generateId('A B', 'C'), artist: 'A B', title: 'C', sourceFilename: 'one.kfn' },
      { id: generateId('A', 'B C'), artist: 'A', title: 'B C', sourceFilename: 'two.kfn' },
      { id: 'd-e', artist: 'D', title: 'E', sourceFilename: 'three.kfn' },
    ];
    expect(songs[0].id).toBe(songs[1].id);

    const result = finalizeSongs(songs, {});
    const idByArtist = Object.fromEntries(result.songs.map((song) => [song.artist, song.id]));

    expect(result.songs).toHaveLength(3);
    expect(new Set(result.songs.map((song) => song.id)).size).toBe(3);
    expect(idByArtist).toEqual({ 'A B': 'a-b-c', A: 'a-b-c-2', D: 'd-e' });
  });

  it('skips a suffix that another song already uses', () => {
    const songs: Song[] = [
      { id: 'a-x', artist: 'A', title: 'X' },
      { id: 'a-x', artist: 'A.', title: 'X.1' },
      { id: 'a-x-2', artist: 'B', title: 'Y' },
    ];

    const ids = finalizeSongs(songs, {}).songs.map((song) => song.id);

    expect(new Set(ids).size).toBe(3);
    expect(ids).toContain('a-x-2');
    expect(ids).toContain('a-x-3');
  });
});

describe('deduplicateSongsWithTracking', () => {
  it('is the same function in the dedup module and the pipeline entry module', () => {
    expect(deduplicateSongsWithTracking).toBe(deduplicateFromDedup);
  });

  it('keeps the song with most metadata and records every absorbed filename once', () => {
    const songs: Song[] = [
      { id: 'a-x', artist: 'A', title: 'X', sourceFilename: 's1.kfn' },
      {
        id: 'a-x-2',
        artist: 'a',
        title: 'x!',
        sourceFilename: 's2.kfn',
        altSourceFilenames: ['s4.kfn', 's1.kfn'],
        year: 1999,
        country: 'PL',
      },
      { id: 'a-x-3', artist: 'A.', title: 'X', sourceFilename: 's3.kfn', altSourceFilenames: ['s4.kfn'] },
    ];

    const result = deduplicateSongsWithTracking(songs);

    expect(result.songs).toHaveLength(1);
    expect(result.songs[0].id).toBe('a-x-2');
    expect(result.songs[0].sourceFilename).toBe('s2.kfn');
    expect(result.songs[0].altSourceFilenames).toEqual(['s4.kfn', 's1.kfn', 's3.kfn']);
    expect(result.totalRemoved).toBe(2);
    expect(result.duplicateGroups).toEqual([
      { normalizedKey: 'a||x', files: ['A - X', 'a - x!', 'A. - X'], keptId: 'a-x-2' },
    ]);
  });

  it('keeps the first song on a metadata tie', () => {
    const result = deduplicateSongsWithTracking([
      { id: 'first', artist: 'A', title: 'X', year: 2000, sourceFilename: 'f1.kfn' },
      { id: 'second', artist: 'A', title: 'X', year: 2001, sourceFilename: 'f2.kfn' },
    ]);

    expect(result.songs.map((song) => song.id)).toEqual(['first']);
    expect(result.songs[0].altSourceFilenames).toEqual(['f2.kfn']);
  });

  it('reports the suffixed ID as the kept ID of a duplicate group', () => {
    const result = deduplicateSongsWithTracking([
      { id: 'a-b-c', artist: 'A B', title: 'C' },
      { id: 'a-b-c', artist: 'A', title: 'B C', sourceFilename: 'f1.kfn' },
      { id: 'a-b-c', artist: 'A.', title: 'B C', sourceFilename: 'f2.kfn' },
    ]);

    expect(result.songs.map((song) => song.id).sort()).toEqual(['a-b-c', 'a-b-c-2']);
    expect(result.duplicateGroups).toHaveLength(1);
    expect(result.duplicateGroups[0].keptId).toBe('a-b-c-2');
  });

  it('prefers a clean song over a failed placeholder when metadata ties', () => {
    const result = deduplicateSongsWithTracking([
      { id: 'a-x', artist: 'A', title: 'X', sourceFilename: 'f1.kfn', enrichmentFailed: true },
      { id: 'a-x', artist: 'A', title: 'X', sourceFilename: 'f2.kfn' },
    ]);

    expect(result.songs).toHaveLength(1);
    expect(result.songs[0].sourceFilename).toBe('f2.kfn');
    expect(result.songs[0]).not.toHaveProperty('enrichmentFailed');
    expect(result.songs[0].altSourceFilenames).toEqual(['f1.kfn']);
  });

  it('does not add alternative filenames when no song is a duplicate', () => {
    const result = deduplicateSongsWithTracking([
      { id: 'a-x', artist: 'A', title: 'X', sourceFilename: 'f1.kfn' },
      { id: 'b-y', artist: 'B', title: 'Y', sourceFilename: 'f2.kfn' },
    ]);

    expect(result.songs).toHaveLength(2);
    expect(result.duplicateGroups).toEqual([]);
    for (const song of result.songs) expect(song).not.toHaveProperty('altSourceFilenames');
  });

  it('does not add an empty alternative filename list when a duplicate has no filename', () => {
    const result = deduplicateSongsWithTracking([
      { id: 'a-x', artist: 'A', title: 'X' },
      { id: 'a-x-2', artist: 'A', title: 'X' },
    ]);

    expect(result.songs).toHaveLength(1);
    expect(result.songs[0]).not.toHaveProperty('altSourceFilenames');
  });

  it('handles 20000 songs with many duplicates in linear time', () => {
    const songs: Song[] = Array.from({ length: 20_000 }, (_, index) => ({
      id: `song-${index}`,
      artist: `Artist ${index % 5000}`,
      title: `Title ${index % 5000}`,
      sourceFilename: `file-${index}.kfn`,
    }));

    const started = performance.now();
    const result = deduplicateSongsWithTracking(songs);
    const elapsed = performance.now() - started;

    expect(result.songs).toHaveLength(5000);
    expect(result.totalRemoved).toBe(15_000);
    expect(elapsed).toBeLessThan(3000);
  });
});

describe('loadOverrides', () => {
  it('returns an empty object when the file does not exist', async () => {
    const missing = path.join(root, 'node_modules', '.cache', 'overrides-test-missing.json');

    await expect(loadOverrides(missing)).resolves.toEqual({});
  });

  it('throws when the file is not valid JSON', async () => {
    const file = writeOverridesFile('{ not json');

    await expect(loadOverrides(file)).rejects.toThrow(/overrides\.json/);
  });

  it('throws when an override has an invalid country or language', async () => {
    const badCountry = writeOverridesFile(JSON.stringify({ 'a-b': { country: 'Mars' } }));
    const badLanguage = writeOverridesFile(JSON.stringify({ 'a-b': { language: 'Klingon' } }));

    await expect(loadOverrides(badCountry)).rejects.toThrow(/a-b/);
    await expect(loadOverrides(badLanguage)).rejects.toThrow(/language/);
  });

  it('throws when an override entry is not an object', async () => {
    const file = writeOverridesFile(JSON.stringify({ 'a-b': 'text' }));

    await expect(loadOverrides(file)).rejects.toThrow(/a-b/);
  });

  it('loads valid overrides, allows null country, and skips metadata keys', async () => {
    const file = writeOverridesFile(
      JSON.stringify({
        _README: 'Notes for editors',
        'a-b': { country: null, language: 'EN', year: 1999 },
      }),
    );

    await expect(loadOverrides(file)).resolves.toEqual({
      'a-b': { country: null, language: 'EN', year: 1999 },
    });
  });
});

describe('pipeline status and report helpers', () => {
  it('detects when every AI batch failed', () => {
    expect(allBatchesFailed({ totalBatches: 3, failedBatches: 3 })).toBe(true);
    expect(allBatchesFailed({ totalBatches: 3, failedBatches: 1 })).toBe(false);
    expect(allBatchesFailed({ totalBatches: 0, failedBatches: 0 })).toBe(false);
  });

  it('returns 0 instead of a non-finite percentage', () => {
    expect(percentage(1, 0)).toBe(0);
    expect(percentage(5, -1)).toBe(0);
    expect(percentage(1, 3)).toBe(33);
  });

  it('validates an empty song list without NaN', () => {
    const lines = validateSongs([]);

    expect(lines.join('\n')).not.toMatch(/NaN|Infinity/);
    expect(lines).toContain('Total: 0 songs');
  });

  it('flags artists whose spelling differs only by Polish ł or Ł', () => {
    const lines = validateSongs([
      { id: 'lzy-agnieszka', artist: 'Łzy', title: 'Agnieszka' },
      { id: 'lzy-narcyz', artist: 'Lzy', title: 'Narcyz' },
      { id: 'michal-1', artist: 'Michał Szpak', title: 'Color of Your Life' },
      { id: 'michal-2', artist: 'Michal Szpak', title: 'Jesteś bohaterem' },
    ]);

    expect(lines).toContain('WARNING: 2 artists have inconsistent naming');
  });

  it('escapes pipes and line breaks in Markdown table cells', () => {
    expect(escapeMarkdownCell('A|B\nC')).toBe('A\\|B C');
  });

  it('formats an empty report without NaN, Infinity, or a wrong skipped label', () => {
    const markdown = formatPipelineReport(createEmptyReport(false, '2026-01-01T00:00:00.000Z'));

    expect(markdown).not.toMatch(/NaN|Infinity/);
    expect(markdown).not.toContain('already in songs.json');
    expect(markdown).toContain('| Songs not enriched (failed batches) | 0 |');
    expect(markdown).toContain('| Failed batches | 0 of 0 |');
    expect(markdown).toContain('| Year | 0 | 0 | 0% |');
  });

  it('counts filled enrichment fields from the enriched songs only', () => {
    const report = createEmptyReport(true, '2026-01-01T00:00:00.000Z');
    report.aiStats = {
      ...report.aiStats,
      totalBatches: 3,
      failedBatches: 1,
      enrichedCount: 10,
      skippedCount: 5,
      nullYearCount: 3,
    };

    const markdown = formatPipelineReport(report);

    expect(markdown).toContain('| Year | 7 | 3 | 70% |');
    expect(markdown).toContain('| Failed batches | 1 of 3 |');
    expect(markdown).toContain('| Songs not enriched (failed batches) | 5 |');
  });

  it('escapes pipes in problematic song cells and marks songs that were not enriched', () => {
    const report = createEmptyReport(false, '2026-01-01T00:00:00.000Z');
    report.problematicSongs = [{ artist: 'A|B', title: 'C|D', issues: ['Trailing special chars'] }];
    report.addedSongs = [
      { artist: 'ABBA', title: 'Waterloo' },
      { artist: 'abba', title: 'dancing queen', enrichmentFailed: true },
    ];
    report.addedCount = 2;

    const markdown = formatPipelineReport(report);

    expect(markdown).toContain('| A\\|B | C\\|D | Trailing special chars |');
    expect(markdown).toContain('- **ABBA** — Waterloo\n');
    expect(markdown).toContain('- **abba** — dancing queen (not enriched)\n');
  });

  it('escapes backslashes in problematic song cells', () => {
    const report = createEmptyReport(false, '2026-01-01T00:00:00.000Z');
    report.problematicSongs = [{ artist: 'ABBA', title: 'Live\\Acoustic', issues: ['Trailing special chars'] }];

    const markdown = formatPipelineReport(report);

    expect(markdown).toContain('| ABBA | Live\\\\Acoustic | Trailing special chars |');
  });
});

describe('songs.json catalog', () => {
  const songs: Song[] = JSON.parse(fs.readFileSync(songsPath, 'utf-8'));
  const byId = new Map(songs.map((song) => [song.id, song]));

  it('has 7131 valid songs with unique IDs and no Cyrillic titles', () => {
    expect(SongsArraySchema.safeParse(songs).success).toBe(true);
    expect(songs).toHaveLength(7131);
    expect(byId.size).toBe(songs.length);
    const cyrillic = songs.filter((song) => /[\u0400-\u04FF]/.test(`${song.artist}${song.title}`));
    expect(cyrillic).toEqual([]);
  });

  it.each([
    ['5-nizza-soldat', "5'nizza", 'Soldat', 2003],
    ['alisa-vereteno', 'Alisa', 'Vereteno', 1995],
    ['arkona-slavsia-rus', 'Arkona', 'Slavsia, Rus!', 2008],
    ['bum-kanikuly', 'Bum', 'Kanikuły', 2006],
    ['t-a-t-u-nas-nie-dogoniat', 't.A.T.u.', 'Nas nie dogoniat', 2001],
    ['vitas-zvezda', 'Vitas', 'Zvezda', 2002],
  ])('stores %s with Latin artist and title', (id, artist, title, year) => {
    const song = byId.get(id);
    expect(song).toMatchObject({ id, artist, title, year });
    expect(song?.country).toBeUndefined();
    expect(song?.language).toBeUndefined();
  });

  it('merges the Cyrillic Mirami file into the phonetic entry', () => {
    const song = byId.get('mirami-vovazilvova-sexualna');
    expect(song?.sourceFilename).toBe(
      'Mirami & VovaZilvova - Sexualna (zapis fonetyczny).kfn',
    );
    expect(song?.altSourceFilenames).toEqual([MIRAMI_CYRILLIC_FILENAME]);
    expect(byId.has('mirami-vovazilvova')).toBe(false);
  });
});
