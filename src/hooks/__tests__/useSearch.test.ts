import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Song } from '@/types/song';
import config from '@/config';
import { searchFuzzy } from '@/utils/search';
import { useSearch } from '../useSearch';

vi.mock('@/utils/search', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/search')>();
  return { ...actual, searchFuzzy: vi.fn() };
});

const mockFuzzy = vi.mocked(searchFuzzy);

const songs: Song[] = [
  { id: '1', artist: 'Queen', title: 'Bohemian Rhapsody' },
  { id: '2', artist: 'Abba', title: 'Dancing Queen' },
  { id: '3', artist: 'Metallica', title: 'Nothing Else Matters' },
  { id: '4', artist: 'Kult', title: 'Żółty' },
];

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const ids = (list: Song[]) => list.map((s) => s.id);

async function typeQuery(
  result: { current: ReturnType<typeof useSearch> },
  query: string,
): Promise<void> {
  act(() => result.current.setQuery(query));
  await act(async () => {
    vi.advanceTimersByTime(config.search.debounceMs);
  });
}

describe('useSearch', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockFuzzy.mockReset();
    mockFuzzy.mockResolvedValue([]);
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
    expect(mockFuzzy).not.toHaveBeenCalled();
  });

  it('returns all songs immediately when the query is cleared', () => {
    const { result } = renderHook(() => useSearch(songs));

    act(() => result.current.setQuery('metallica'));
    act(() => vi.advanceTimersByTime(config.search.debounceMs));
    act(() => result.current.setQuery(''));

    expect(result.current.isSearching).toBe(false);
    expect(result.current.results).toBe(songs);
  });

  it('finds Polish titles with an ASCII query', () => {
    const { result } = renderHook(() => useSearch(songs));

    act(() => result.current.setQuery('zolty'));
    act(() => vi.advanceTimersByTime(config.search.debounceMs));

    expect(ids(result.current.results)).toEqual(['4']);
  });

  it('keeps the sort order of the songs it receives', () => {
    const sortedByTitle: Song[] = [
      { id: 'a', artist: 'Queen', title: 'Another One Bites The Dust' },
      { id: 'b', artist: 'Abba', title: 'Dancing Queen' },
      { id: 'c', artist: 'Queen', title: 'Under Pressure' },
    ];
    const { result } = renderHook(() => useSearch(sortedByTitle));

    act(() => result.current.setQuery('queen'));
    expect(ids(result.current.results)).toEqual(['a', 'b', 'c']);

    act(() => vi.advanceTimersByTime(config.search.debounceMs));
    expect(ids(result.current.results)).toEqual(['a', 'b', 'c']);
  });

  it('does not start a fuzzy search when tier 1 has matches', async () => {
    const { result } = renderHook(() => useSearch(songs));

    await typeQuery(result, 'queen');

    expect(ids(result.current.results)).toEqual(['1', '2']);
    expect(mockFuzzy).not.toHaveBeenCalled();
  });
});

describe('useSearch — tier 2 fuzzy search', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockFuzzy.mockReset();
    mockFuzzy.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the fuzzy results after tier 1 finds nothing', async () => {
    const pending = deferred<Song[]>();
    mockFuzzy.mockReturnValue(pending.promise);
    const { result } = renderHook(() => useSearch(songs));

    await typeQuery(result, 'metalica');

    expect(mockFuzzy).toHaveBeenCalledWith(songs, 'metalica');
    expect(result.current.results).toEqual([]);

    await act(async () => pending.resolve([songs[2]]));

    expect(ids(result.current.results)).toEqual(['3']);
    expect(result.current.resultCount).toBe(1);
  });

  it('discards an older fuzzy result that arrives after a newer query', async () => {
    const first = deferred<Song[]>();
    const second = deferred<Song[]>();
    mockFuzzy.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = renderHook(() => useSearch(songs));

    await typeQuery(result, 'qqqqq');
    await typeQuery(result, 'metalica');
    await act(async () => second.resolve([songs[2]]));
    expect(ids(result.current.results)).toEqual(['3']);

    await act(async () => first.resolve([songs[0]]));
    expect(ids(result.current.results)).toEqual(['3']);
  });

  it('discards an older fuzzy result that arrives before the newer one', async () => {
    const first = deferred<Song[]>();
    const second = deferred<Song[]>();
    mockFuzzy.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = renderHook(() => useSearch(songs));

    await typeQuery(result, 'qqqqq');
    await typeQuery(result, 'metalica');
    await act(async () => first.resolve([songs[0]]));
    expect(result.current.results).toEqual([]);

    await act(async () => second.resolve([songs[2]]));
    expect(ids(result.current.results)).toEqual(['3']);
  });

  it('discards a fuzzy result that arrives after the query is cleared', async () => {
    const pending = deferred<Song[]>();
    mockFuzzy.mockReturnValue(pending.promise);
    const { result } = renderHook(() => useSearch(songs));

    await typeQuery(result, 'metalica');
    await typeQuery(result, '');
    await act(async () => pending.resolve([songs[2]]));

    expect(result.current.isSearching).toBe(false);
    expect(result.current.results).toBe(songs);
  });

  it('discards a fuzzy result that arrives after a tier 1 query replaces it', async () => {
    const pending = deferred<Song[]>();
    mockFuzzy.mockReturnValue(pending.promise);
    const { result } = renderHook(() => useSearch(songs));

    await typeQuery(result, 'qqqqq');
    await typeQuery(result, 'queen');
    await act(async () => pending.resolve([songs[2]]));

    expect(ids(result.current.results)).toEqual(['1', '2']);
  });

  it('shows no results when the fuzzy search fails', async () => {
    mockFuzzy.mockRejectedValue(new Error('Failed to load chunk'));
    const { result } = renderHook(() => useSearch(songs));

    await typeQuery(result, 'metalica');

    expect(result.current.results).toEqual([]);
    expect(result.current.isSearching).toBe(true);
  });
});
