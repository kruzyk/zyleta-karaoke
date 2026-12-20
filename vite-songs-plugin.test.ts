// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';
import { createSongsPlugin, stripPipelineSongFields } from './vite-songs-plugin';
import type { Song } from './src/types/song';

const catalogPath = path.resolve(import.meta.dirname, 'pipeline/output/songs.json');
const MODULE_PREFIX = 'export default ';
const PIPELINE_FIELDS = ['sourceFilename', 'altSourceFilenames', 'enrichmentFailed'];

async function callLoad(plugin: Plugin, id: string) {
  const hook = plugin.load;
  if (!hook) {
    throw new Error('load hook is missing');
  }
  const fn = typeof hook === 'function' ? hook : hook.handler;
  const context = { addWatchFile: () => {} };
  return fn.call(context as never, id, { rawId: id, attributes: {} });
}

function parseModule(code: string): Record<string, unknown>[] {
  expect(code.startsWith(MODULE_PREFIX)).toBe(true);
  expect(code.endsWith(';')).toBe(true);
  return JSON.parse(code.slice(MODULE_PREFIX.length, -1));
}

describe('stripPipelineSongFields', () => {
  it('removes the three pipeline-only fields and keeps the UI fields', () => {
    const songs: Song[] = [
      {
        id: 'abba-waterloo',
        artist: 'ABBA',
        title: 'Waterloo',
        country: 'Sweden',
        language: 'EN',
        year: 1974,
        sourceFilename: 'ABBA - Waterloo.kfn',
        altSourceFilenames: ['ABBA - Waterloo (v2).kfn'],
        enrichmentFailed: true,
      },
      { id: 'a-b', artist: 'A', title: 'B', sourceFilename: 'A - B.kfn' },
    ];

    const result = stripPipelineSongFields(songs);

    expect(result).toEqual([
      {
        id: 'abba-waterloo',
        artist: 'ABBA',
        title: 'Waterloo',
        country: 'Sweden',
        language: 'EN',
        year: 1974,
      },
      { id: 'a-b', artist: 'A', title: 'B' },
    ]);
    for (const song of result) {
      for (const field of PIPELINE_FIELDS) {
        expect(song).not.toHaveProperty(field);
      }
    }
  });

  it('does not change the input songs', () => {
    const song: Song = { id: 'a-b', artist: 'A', title: 'B', sourceFilename: 'A - B.kfn' };

    stripPipelineSongFields([song]);

    expect(song.sourceFilename).toBe('A - B.kfn');
  });
});

describe('createSongsPlugin', () => {
  it('runs before the built-in JSON plugin', () => {
    expect(createSongsPlugin().enforce).toBe('pre');
  });

  it('loads the catalog as a compact JS module without the pipeline-only fields', async () => {
    const source: Song[] = JSON.parse(await readFile(catalogPath, 'utf-8'));
    expect(source.some((song) => song.sourceFilename !== undefined)).toBe(true);

    const result = await callLoad(createSongsPlugin(), catalogPath);

    if (typeof result !== 'object' || result === null) {
      throw new Error('Expected the load hook to return a module object');
    }
    expect(result.moduleType).toBe('js');
    expect(result.code).not.toContain('sourceFilename');
    expect(result.code).not.toContain('altSourceFilenames');
    expect(result.code).not.toContain('enrichmentFailed');

    const songs = parseModule(result.code);
    expect(songs).toHaveLength(source.length);
    songs.forEach((song, index) => {
      const original = source[index];
      expect(song.id).toBe(original.id);
      expect(song.artist).toBe(original.artist);
      expect(song.title).toBe(original.title);
      expect(song.country).toBe(original.country);
      expect(song.language).toBe(original.language);
      expect(song.year).toBe(original.year);
    });
  });

  it('matches the catalog id when it has a Vite query string', async () => {
    const result = await callLoad(createSongsPlugin(), `${catalogPath}?import`);

    expect(result).not.toBeNull();
  });

  it('ignores unrelated JSON files', async () => {
    const plugin = createSongsPlugin();

    expect(await callLoad(plugin, path.resolve(import.meta.dirname, 'package.json'))).toBeNull();
    expect(
      await callLoad(plugin, path.resolve(import.meta.dirname, 'pipeline/input/raw-filelist.json')),
    ).toBeNull();
    expect(await callLoad(plugin, path.resolve(import.meta.dirname, 'src/App.tsx'))).toBeNull();
  });
});
