import { useState, useEffect, useMemo } from 'react';
import type { Song } from '@/types/song';
import { createSearchIndex, searchSongs } from '@/utils/search';
import config from '@/config';

export function useSearch(allSongs: Song[]) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const index = useMemo(() => createSearchIndex(allSongs), [allSongs]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), config.search.debounceMs);
    return () => clearTimeout(timer);
  }, [query]);

  const isSearching = query.trim().length > 0;

  const results = useMemo(() => {
    if (!isSearching || !debouncedQuery.trim()) return allSongs;
    return searchSongs(index, debouncedQuery, allSongs);
  }, [isSearching, debouncedQuery, index, allSongs]);

  return { query, setQuery, results, isSearching, resultCount: results.length };
}
