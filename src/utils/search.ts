import type Fuse from 'fuse.js';
import type { IFuseOptions } from 'fuse.js';
import type { Song } from '@/types/song';
import { normalizeText } from './normalize';

interface IndexedSong {
  song: Song;
  artist: string;
  title: string;
  artistWords: string[];
  titleWords: string[];
  haystack: string;
}

const WORD_SEPARATORS = /[\s/.()'"-]+/;
const NON_WORD_CHARACTER = /[^\p{L}\p{N}\s]/u;

const fuseOptions: IFuseOptions<IndexedSong> = {
  keys: [
    { name: 'artist', weight: 0.6 },
    { name: 'title', weight: 0.4 },
  ],
  threshold: 0.25,
  includeScore: true,
  ignoreLocation: true,
  minMatchCharLength: 2,
  shouldSort: true,
};

const indexCache = new WeakMap<Song[], IndexedSong[]>();
const fuseCache = new WeakMap<Song[], Fuse<IndexedSong>>();
let fuseModulePromise: Promise<typeof import('fuse.js')> | null = null;

function splitWords(text: string): string[] {
  return text.split(WORD_SEPARATORS).filter(Boolean);
}

function getIndex(songs: Song[]): IndexedSong[] {
  let index = indexCache.get(songs);
  if (!index) {
    index = songs.map((song) => {
      const artist = normalizeText(song.artist);
      const title = normalizeText(song.title);
      return {
        song,
        artist,
        title,
        artistWords: splitWords(artist),
        titleWords: splitWords(title),
        haystack: `${artist} ${title}`,
      };
    });
    indexCache.set(songs, index);
  }
  return index;
}

function getTokens(query: string): string[] {
  const normalized = normalizeText(query);
  return normalized ? normalized.split(/\s+/) : [];
}

/**
 * Tier 1a: every query word is the start of an artist word or a title word.
 * A query word with a special character, such as "AC/DC" or "2+1", is a substring match.
 */
function matchesWordPrefixes(entry: IndexedSong, tokens: string[]): boolean {
  return tokens.every((token) => {
    if (NON_WORD_CHARACTER.test(token)) return entry.haystack.includes(token);
    return (
      entry.artistWords.some((word) => word.startsWith(token)) ||
      entry.titleWords.some((word) => word.startsWith(token))
    );
  });
}

/** Tier 1b: every query word is a substring of the artist and title text. */
function matchesSubstrings(entry: IndexedSong, tokens: string[]): boolean {
  return tokens.every((token) => entry.haystack.includes(token));
}

/**
 * Fast search for exact input. It runs on every keystroke and keeps the input order.
 * Tier 1a finds word prefixes. Tier 1b runs only when tier 1a finds nothing.
 */
export function searchTier1(songs: Song[], query: string): Song[] {
  const tokens = getTokens(query);
  if (tokens.length === 0) return [];

  const index = getIndex(songs);
  const prefixMatches = index.filter((entry) => matchesWordPrefixes(entry, tokens));
  if (prefixMatches.length > 0) return prefixMatches.map((entry) => entry.song);

  return index.filter((entry) => matchesSubstrings(entry, tokens)).map((entry) => entry.song);
}

function loadFuse(): Promise<typeof import('fuse.js')> {
  if (!fuseModulePromise) {
    fuseModulePromise = import('fuse.js').catch((error: unknown) => {
      // Do not keep a failed load, so the next search can try again.
      fuseModulePromise = null;
      throw error;
    });
  }
  return fuseModulePromise;
}

/**
 * Tier 2: typo-tolerant search with fuse.js. The library loads on the first call.
 * The result is in order of relevance.
 */
export async function searchFuzzy(songs: Song[], query: string): Promise<Song[]> {
  const normalizedQuery = normalizeText(query);
  if (!normalizedQuery) return [];

  const { default: FuseConstructor } = await loadFuse();
  let fuse = fuseCache.get(songs);
  if (!fuse) {
    fuse = new FuseConstructor(getIndex(songs), fuseOptions);
    fuseCache.set(songs, fuse);
  }
  return fuse.search(normalizedQuery).map((result) => result.item.song);
}
