import fs from 'node:fs/promises';
import type { Song, SongCountry } from '../src/types/song.js';
import { ManualOverridesSchema, SongCountrySchema } from './schemas.js';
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
 * and whitespace. Lowercases the result.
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

export function deduplicateSongs(songs: Song[]): Song[] {
  const seen = new Map<string, Song>();

  for (const song of songs) {
    const key = `${normalizeForDedup(song.artist)}||${normalizeForDedup(song.title)}`;
    if (!seen.has(key)) {
      seen.set(key, song);
    } else {
      // Prefer the entry that has more metadata (country/year)
      const existing = seen.get(key)!;
      const existingScore = (existing.country ? 1 : 0) + (existing.language ? 1 : 0) + (existing.year ? 1 : 0);
      const newScore = (song.country ? 1 : 0) + (song.language ? 1 : 0) + (song.year ? 1 : 0);
      if (newScore > existingScore) {
        seen.set(key, song);
      }
    }
  }

  return Array.from(seen.values()).sort((a, b) =>
    a.artist.localeCompare(b.artist, 'pl', { sensitivity: 'base' }),
  );
}

export async function loadOverrides(
  filepath: string,
): Promise<Record<string, ManualOverride>> {
  try {
    const data = await fs.readFile(filepath, 'utf-8');
    const parsed = ManualOverridesSchema.parse(JSON.parse(data));
    // Filter out metadata keys (starting with _) and string values
    const overrides: Record<string, ManualOverride> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (!key.startsWith('_') && typeof value === 'object') {
        overrides[key] = value;
      }
    }
    return overrides;
  } catch {
    return {};
  }
}

function toSongCountry(
  value: string | undefined,
  songId: string,
  field: 'country' | 'language',
): SongCountry | undefined {
  if (value === undefined) return undefined;
  const parsed = SongCountrySchema.safeParse(value);
  if (parsed.success) return parsed.data;
  console.warn(
    `Manual override for song "${songId}" has an invalid ${field} "${value}". The override value is ignored.`,
  );
  return undefined;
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
    const country = toSongCountry(override.country, song.id, 'country');
    const language = toSongCountry(override.language, song.id, 'language');
    const identityChanged = artist !== song.artist || title !== song.title;

    return {
      ...song,
      id: identityChanged ? generateId(artist, title) : song.id,
      artist,
      title,
      ...(country ? { country } : {}),
      ...(language ? { language } : {}),
      ...(override.year !== undefined ? { year: override.year } : {}),
    };
  });
}
