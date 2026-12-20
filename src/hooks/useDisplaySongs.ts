import { useMemo } from 'react';
import type { Song } from '@/types/song';
import type { FeatureFlags } from '@/hooks/useFeatureFlags';
import { useFilter } from '@/hooks/useFilter';
import { useSearch } from '@/hooks/useSearch';

/**
 * Composes useFilter and useSearch, returning the intersection of their results
 * as `displaySongs`. Search receives the sorted list, so the active sort order stays
 * during a search. The active chip filter applies after the search.
 */
export function useDisplaySongs(songs: Song[], featureFlags: FeatureFlags) {
  const filterResult = useFilter(songs, featureFlags);
  const search = useSearch(songs);
  const { filter, filteredSongs } = filterResult;

  const displaySongs = useMemo(() => {
    if (!search.isSearching) return filteredSongs;
    if (filter.main === 'all') return search.results;
    const filterSet = new Set(filteredSongs);
    return search.results.filter((s) => filterSet.has(s));
  }, [search.isSearching, search.results, filter.main, filteredSongs]);

  return { ...filterResult, search, displaySongs };
}
