import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { describe, expect, it, vi } from 'vitest';
import {
  applyGenericArtistContext,
  deduplicateSongsWithTracking,
  filterExistingSongsToRawFiles,
  generateId,
} from '../process-filelist';
import { applyManualOverrides, loadOverrides, normalizeForDedup } from '../dedup';
import { SongsArraySchema } from '../schemas';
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
      const loop = workflow.match(/          for attempt in \{1\.\.60\}; do[\s\S]*?          done/);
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

  it('ignores invalid override values and logs a warning for each one', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const result = applyManualOverrides([{ id: 'x', artist: 'X', title: 'Y' }], {
        x: { country: 'Poland', language: 'PL' },
      });

      expect(result[0].country).toBeUndefined();
      expect(result[0].language).toBe('PL');
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('"x"'));
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('country'));
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('"Poland"'));
    } finally {
      warn.mockRestore();
    }
  });

  it('does not log a warning for valid or missing override values', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      applyManualOverrides([{ id: 'x', artist: 'X', title: 'Y' }], {
        x: { country: 'PL', year: 2000 },
      });

      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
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
