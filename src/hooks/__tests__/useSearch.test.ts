import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Song } from '@/types/song';
import config from '@/config';
import { useSearch } from '../useSearch';

const songs: Song[] = [
  { id: '1', artist: 'Queen', title: 'Bohemian Rhapsody' },
  { id: '2', artist: 'Abba', title: 'Dancing Queen' },
  { id: '3', artist: 'Metallica', title: 'Nothing Else Matters' },
];

describe('useSearch', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns all songs until the debounce delay ends', () => {
    const { result } = renderHook(() => useSearch(songs));

    act(() => result.current.setQuery('metallica'));
    expect(result.current.isSearching).toBe(true);
    expect(result.current.results).toBe(songs);

    act(() => vi.advanceTimersByTime(config.search.debounceMs));
    expect(result.current.results.map((s) => s.id)).toEqual(['3']);
  });

  it('returns all songs immediately when the query is cleared', () => {
    const { result } = renderHook(() => useSearch(songs));

    act(() => result.current.setQuery('metallica'));
    act(() => vi.advanceTimersByTime(config.search.debounceMs));
    act(() => result.current.setQuery(''));

    expect(result.current.isSearching).toBe(false);
    expect(result.current.results).toBe(songs);
  });
});
