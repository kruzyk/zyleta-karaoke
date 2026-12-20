import { afterEach, describe, it, expect, vi } from 'vitest';
import { searchTier1, searchFuzzy } from '../search';
import type { Song } from '@/types/song';

const testSongs: Song[] = [
  { id: '1', artist: 'Queen', title: 'Bohemian Rhapsody' },
  { id: '2', artist: 'Metallica', title: 'Enter Sandman' },
  { id: '3', artist: 'ABBA', title: 'Dancing Queen' },
  { id: '4', artist: 'Czesław Niemen', title: 'Dziwny jest ten świat' },
  { id: '5', artist: 'Edyta Górniak', title: 'To nie ja' },
  { id: '6', artist: 'Lady Gaga', title: 'Poker Face' },
  { id: '7', artist: 'Maryla Rodowicz', title: 'Kolorowe jarmarki' },
  { id: '8', artist: 'Adele', title: 'Someone Like You' },
  { id: '9', artist: 'Madonna', title: 'Like a Prayer' },
  { id: '10', artist: 'Bon Jovi', title: "It's My Life" },
  { id: '11', artist: 'Bob Marley', title: 'No Woman No Cry' },
  { id: '12', artist: 'Varius Manx', title: 'Orła cień' },
  { id: '13', artist: 'Michael Jackson', title: 'Man In The Mirror' },
  { id: '14', artist: 'Lady Gaga', title: 'Bad Romance' },
  { id: '15', artist: 'Ed Sheeran', title: 'Perfect' },
  { id: '16', artist: 'AC/DC', title: 'Thunderstruck' },
  { id: '17', artist: '2+1', title: 'Windą do nieba' },
  { id: '18', artist: 'Kult', title: 'Żółty' },
  { id: '19', artist: 'Kult', title: 'Łódź' },
];

const ids = (songs: Song[]) => songs.map((s) => s.id);

describe('searchTier1 — word-prefix matching (tier 1a)', () => {
  it('"man" finds "Varius Manx" (word "Manx" starts with "man")', () => {
    const results = searchTier1(testSongs, 'man');
    expect(results.some((s) => s.artist === 'Varius Manx')).toBe(true);
  });

  it('"man" finds "Man In The Mirror"', () => {
    const results = searchTier1(testSongs, 'man');
    expect(results.some((s) => s.title === 'Man In The Mirror')).toBe(true);
  });

  it('"man" does NOT find "Enter Sandman" (man is suffix)', () => {
    const results = searchTier1(testSongs, 'man');
    expect(results.some((s) => s.title === 'Enter Sandman')).toBe(false);
  });

  it('"man" does NOT find "No Woman No Cry" (man in middle of woman)', () => {
    const results = searchTier1(testSongs, 'man');
    expect(results.some((s) => s.title === 'No Woman No Cry')).toBe(false);
  });

  it('"man" does NOT find "Bad Romance" (man in middle of romance)', () => {
    const results = searchTier1(testSongs, 'man');
    expect(results.some((s) => s.title === 'Bad Romance')).toBe(false);
  });

  it('"like" finds "Someone Like You" and "Like a Prayer"', () => {
    const results = searchTier1(testSongs, 'like');
    expect(results.some((s) => s.title === 'Someone Like You')).toBe(true);
    expect(results.some((s) => s.title === 'Like a Prayer')).toBe(true);
    expect(results.length).toBe(2);
  });

  it('"queen" finds both Queen (artist) and Dancing Queen (title word)', () => {
    const results = searchTier1(testSongs, 'queen');
    expect(results.some((s) => s.artist === 'Queen')).toBe(true);
    expect(results.some((s) => s.title === 'Dancing Queen')).toBe(true);
  });
});

describe('searchTier1 — multi-word queries', () => {
  it('"lady gaga" finds both Lady Gaga songs', () => {
    expect(ids(searchTier1(testSongs, 'lady gaga'))).toEqual(['6', '14']);
  });

  it('"perfect ed" matches a title word and an artist word', () => {
    expect(ids(searchTier1(testSongs, 'perfect ed'))).toEqual(['15']);
  });

  it('ignores the order of the query words', () => {
    expect(ids(searchTier1(testSongs, 'ed perfect'))).toEqual(['15']);
  });

  it('ignores extra whitespace between query words', () => {
    expect(ids(searchTier1(testSongs, '  lady    gaga  '))).toEqual(['6', '14']);
  });

  it('keeps the word-prefix precision for multi-word queries', () => {
    expect(ids(searchTier1(testSongs, 'man in'))).toEqual(['13']);
  });
});

describe('searchTier1 — special characters', () => {
  it('"ac/dc" finds "AC/DC" with a substring match', () => {
    expect(ids(searchTier1(testSongs, 'ac/dc'))).toEqual(['16']);
  });

  it('"2+1" finds the artist "2+1"', () => {
    expect(ids(searchTier1(testSongs, '2+1'))).toEqual(['17']);
  });

  it('combines a special-character word with a word prefix', () => {
    expect(ids(searchTier1(testSongs, 'ac/dc thunder'))).toEqual(['16']);
  });
});

describe('searchTier1 — substring fallback (tier 1b)', () => {
  it('"sandman" finds "Enter Sandman"', () => {
    expect(ids(searchTier1(testSongs, 'sandman'))).toEqual(['2']);
  });

  it('"andman" finds "Enter Sandman" when no word starts with it', () => {
    expect(ids(searchTier1(testSongs, 'andman'))).toEqual(['2']);
  });

  it('matches every word of a multi-word query as a substring', () => {
    expect(ids(searchTier1(testSongs, 'andman enter'))).toEqual(['2']);
  });

  it('does not run when tier 1a has matches', () => {
    // "man" is a substring of "Sandman" and "Woman". Tier 1a has matches, so they stay out.
    expect(ids(searchTier1(testSongs, 'man'))).toEqual(['12', '13']);
  });

  it('returns no result when a word is missing from every song', () => {
    expect(searchTier1(testSongs, 'andman nonexistent')).toEqual([]);
  });
});

describe('searchTier1 — case & accent insensitivity', () => {
  it('is case-insensitive', () => {
    const results = searchTier1(testSongs, 'metallica');
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0].artist).toBe('Metallica');
  });

  it('finds Polish artists with diacritics', () => {
    const results = searchTier1(testSongs, 'Czesław');
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0].artist).toBe('Czesław Niemen');
  });

  it('finds Polish artists WITHOUT diacritics (accent-insensitive)', () => {
    const results = searchTier1(testSongs, 'Czeslaw');
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0].artist).toBe('Czesław Niemen');
  });

  it('"gorniak" finds "Edyta Górniak"', () => {
    const results = searchTier1(testSongs, 'gorniak');
    expect(results.length).toBe(1);
    expect(results[0].artist).toBe('Edyta Górniak');
  });

  it('"zolty" finds "Żółty"', () => {
    expect(ids(searchTier1(testSongs, 'zolty'))).toEqual(['18']);
  });

  it('"lodz" finds "Łódź"', () => {
    expect(ids(searchTier1(testSongs, 'lodz'))).toEqual(['19']);
  });

  it('"Łódź" with diacritics finds "Łódź"', () => {
    expect(ids(searchTier1(testSongs, 'Łódź'))).toEqual(['19']);
  });
});

describe('searchTier1 — input order', () => {
  const byTitle = [...testSongs].sort((a, b) => a.title.localeCompare(b.title, 'pl'));

  it('keeps the input order for tier 1a results', () => {
    const expected = byTitle.filter((s) => ['1', '3'].includes(s.id));
    expect(ids(searchTier1(byTitle, 'queen'))).toEqual(ids(expected));
  });

  it('keeps the input order for tier 1b results', () => {
    const songs: Song[] = [
      { id: 'b', artist: 'Zed', title: 'Sandman' },
      { id: 'a', artist: 'Abe', title: 'Bandman' },
    ];
    expect(ids(searchTier1(songs, 'andman'))).toEqual(['b', 'a']);
  });

  it('returns the same song objects as the input', () => {
    const results = searchTier1(testSongs, 'queen');
    expect(results[0]).toBe(testSongs[0]);
  });
});

describe('searchTier1 — edge cases', () => {
  it('returns empty array for empty query', () => {
    expect(searchTier1(testSongs, '')).toEqual([]);
  });

  it('returns empty array for whitespace query', () => {
    expect(searchTier1(testSongs, '   ')).toEqual([]);
  });

  it('partial artist name works', () => {
    const results = searchTier1(testSongs, 'Gaga');
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results.every((s) => s.artist === 'Lady Gaga')).toBe(true);
  });

  it('does not find typos in tier 1', () => {
    expect(searchTier1(testSongs, 'Metalica')).toEqual([]);
  });
});

describe('searchFuzzy — tier 2', () => {
  afterEach(() => {
    vi.doUnmock('fuse.js');
    vi.resetModules();
  });

  it('"Metalica" (typo) finds "Metallica"', async () => {
    const results = await searchFuzzy(testSongs, 'Metalica');
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0].artist).toBe('Metallica');
  });

  it('ignores Polish diacritics in the query and in the songs', async () => {
    const results = await searchFuzzy(testSongs, 'Czeslaw Nieman');
    expect(results[0]?.artist).toBe('Czesław Niemen');
  });

  it('returns an empty array for a query without a similar song', async () => {
    expect(await searchFuzzy(testSongs, 'qqqqqqqq')).toEqual([]);
  });

  it('returns an empty array for an empty query', async () => {
    expect(await searchFuzzy(testSongs, '   ')).toEqual([]);
  });

  it('loads fuse.js only when the fuzzy search runs', async () => {
    vi.resetModules();
    const loadFuse = vi.fn(async () => await vi.importActual<object>('fuse.js'));
    vi.doMock('fuse.js', loadFuse);

    const search = await import('../search');
    expect(search.searchTier1(testSongs, 'queen').length).toBe(2);
    expect(loadFuse).not.toHaveBeenCalled();

    const results = await search.searchFuzzy(testSongs, 'Metalica');
    expect(loadFuse).toHaveBeenCalledTimes(1);
    expect(results[0].artist).toBe('Metallica');

    await search.searchFuzzy(testSongs, 'Metalica');
    expect(loadFuse).toHaveBeenCalledTimes(1);
  });
});
