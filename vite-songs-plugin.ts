import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';
import type { Song } from './src/types/song';

const CATALOG_PATH = path.resolve(import.meta.dirname, 'pipeline/output/songs.json');
// The pipeline needs these fields for incremental runs. The browser never reads them.
const PIPELINE_ONLY_FIELDS = ['sourceFilename', 'altSourceFilenames', 'enrichmentFailed'] as const;

export type PublicSong = Omit<Song, (typeof PIPELINE_ONLY_FIELDS)[number]>;

export function stripPipelineSongFields(songs: Song[]): PublicSong[] {
  return songs.map((song) => {
    const copy: Song = { ...song };
    for (const field of PIPELINE_ONLY_FIELDS) {
      delete copy[field];
    }
    return copy;
  });
}

function isCatalog(id: string): boolean {
  const [file] = id.split('?');
  return path.resolve(file) === CATALOG_PATH;
}

export function createSongsPlugin(): Plugin {
  return {
    name: 'zyleta-songs-catalog',
    enforce: 'pre',
    async load(id) {
      if (!isCatalog(id)) {
        return null;
      }

      this.addWatchFile(CATALOG_PATH);
      const songs: unknown = JSON.parse(await readFile(CATALOG_PATH, 'utf-8'));
      if (!Array.isArray(songs)) {
        throw new Error(`The song catalog must be a JSON array: ${CATALOG_PATH}`);
      }

      // The module type "js" stops the built-in JSON handling from parsing this code again.
      return {
        code: `export default ${JSON.stringify(stripPipelineSongFields(songs as Song[]))};`,
        moduleType: 'js',
      };
    },
  };
}
