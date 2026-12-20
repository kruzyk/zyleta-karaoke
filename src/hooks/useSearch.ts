import { useEffect, useMemo, useRef, useState } from 'react';
import type { Song } from '@/types/song';
import { searchFuzzy, searchTier1 } from '@/utils/search';
import config from '@/config';

interface FuzzyResult {
  songs: Song[];
  query: string;
  results: Song[];
}

const NO_RESULTS: Song[] = [];

/**
 * Searches the songs it receives and keeps their order.
 * Tier 1 runs in the same render. Tier 2 (fuzzy) runs after Tier 1 finds nothing.
 */
export function useSearch(songs: Song[]) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [fuzzy, setFuzzy] = useState<FuzzyResult | null>(null);
  const sequenceRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), config.search.debounceMs);
    return () => clearTimeout(timer);
  }, [query]);

  const isSearching = query.trim().length > 0;
  const activeQuery = isSearching ? debouncedQuery.trim() : '';

  const tier1 = useMemo(
    () => (activeQuery ? searchTier1(songs, activeQuery) : NO_RESULTS),
    [songs, activeQuery],
  );
  const needsFuzzy = activeQuery !== '' && tier1.length === 0;

  useEffect(() => {
    if (!needsFuzzy) return;

    // A newer search or a cleanup raises the counter. The older result is then ignored.
    sequenceRef.current += 1;
    const sequence = sequenceRef.current;
    searchFuzzy(songs, activeQuery)
      .catch(() => NO_RESULTS)
      .then((results) => {
        if (sequence === sequenceRef.current) {
          setFuzzy({ songs, query: activeQuery, results });
        }
      });

    return () => {
      sequenceRef.current += 1;
    };
  }, [needsFuzzy, songs, activeQuery]);

  const results = useMemo(() => {
    if (!activeQuery) return songs;
    if (tier1.length > 0) return tier1;
    if (fuzzy && fuzzy.songs === songs && fuzzy.query === activeQuery) return fuzzy.results;
    return NO_RESULTS;
  }, [activeQuery, songs, tier1, fuzzy]);

  return { query, setQuery, results, isSearching, resultCount: results.length };
}
