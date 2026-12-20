import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DecadeFilter, MainFilter, Song, SongCountry } from '@/types/song';
import type { FeatureFlags } from '@/hooks/useFeatureFlags';
import { useFilter } from '../useFilter';

const flags: FeatureFlags = { decades: true, international: true, wishlist: true, isLoading: false };

function song(id: string, extra: Partial<Song> = {}): Song {
  return { id, artist: `Artist ${id}`, title: `Title ${id}`, ...extra };
}

const songs: Song[] = [
  song('pl', { country: 'PL', language: 'PL' }),
  song('pl-en', { country: 'PL', language: 'EN' }),
  song('en', { country: 'EN', language: 'EN' }),
  song('sweden', { country: 'Sweden', language: 'EN' }),
  song('no-country-en', { language: 'EN' }),
  song('no-country', {}),
  // Catalog JSON can hold an explicit null instead of a missing key.
  song('null-country-en', { country: null as unknown as SongCountry, language: 'EN' }),
];

function filteredIds(main: MainFilter, country?: SongCountry, decade?: DecadeFilter, list = songs) {
  const { result } = renderHook(() => useFilter(list, flags));
  act(() => result.current.setMainFilter(main));
  if (country) act(() => result.current.setCountryFilter(country));
  if (decade) act(() => result.current.setDecadeFilter(decade));
  return result.current.filteredSongs.map((s) => s.id);
}

describe('useFilter — main filters', () => {
  it('"all" returns every song', () => {
    expect(filteredIds('all')).toHaveLength(songs.length);
  });

  it('"polish" includes Polish artists who sing in English', () => {
    expect(filteredIds('polish')).toEqual(['pl', 'pl-en']);
  });

  it('"international" includes songs without a country and excludes every Polish artist', () => {
    expect(filteredIds('international')).toEqual([
      'en',
      'sweden',
      'no-country-en',
      'no-country',
      'null-country-en',
    ]);
  });
});

describe('useFilter — international country sub-filter', () => {
  it('"EN" includes songs without a country that have the language EN', () => {
    const result = filteredIds('international', 'EN');

    expect(result).toEqual(['en', 'sweden', 'no-country-en', 'null-country-en']);
  });

  it('"EN" excludes Polish artists who sing in English', () => {
    expect(filteredIds('international', 'EN')).not.toContain('pl-en');
  });

  it('"Sweden" keeps only Swedish songs', () => {
    expect(filteredIds('international', 'Sweden')).toEqual(['sweden']);
  });
});

describe('useFilter — decade sub-filter', () => {
  const yearSongs: Song[] = [
    song('y1955', { year: 1955 }),
    song('y1959', { year: 1959 }),
    song('y1960', { year: 1960 }),
    song('y1975', { year: 1975 }),
    song('y2005', { year: 2005 }),
    song('no-year'),
  ];

  it('"pre60s" includes songs before 1960', () => {
    expect(filteredIds('decades', undefined, 'pre60s', yearSongs)).toEqual(['y1955', 'y1959']);
  });

  it('"pre60s" excludes songs from 1960 and later', () => {
    const result = filteredIds('decades', undefined, 'pre60s', yearSongs);

    expect(result).not.toContain('y1960');
    expect(result).not.toContain('y1975');
    expect(result).not.toContain('y2005');
  });

  it('"pre60s" excludes songs without a year', () => {
    expect(filteredIds('decades', undefined, 'pre60s', yearSongs)).not.toContain('no-year');
  });

  it('"60s" starts at 1960', () => {
    expect(filteredIds('decades', undefined, '60s', yearSongs)).toEqual(['y1960']);
  });

  it('lists "pre60s" before "60s" in the available decades', () => {
    const { result } = renderHook(() => useFilter(yearSongs, flags));

    expect(result.current.availableDecades).toEqual(['pre60s', '60s', '70s', '00s']);
  });
});
