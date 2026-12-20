import { useState, useEffect, useMemo, useCallback } from 'react';
import type { Song, SongListState, SortField } from '@/types/song';
import { stripLeadingQuote } from '@/utils/sort-key';

const LOAD_ERROR_KEY = 'songs.loadError';

export function useSongs() {
  const [state, setState] = useState<SongListState>({
    songs: [],
    isLoading: true,
    error: null,
  });
  const [sortField, setSortField] = useState<SortField>('artist');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function loadSongs() {
      try {
        const module = await import('@pipeline/output/songs.json');
        const songs = module.default as Song[];

        if (!cancelled) {
          setState({
            songs,
            isLoading: false,
            error: songs.length === 0 ? LOAD_ERROR_KEY : null,
          });
        }
      } catch {
        if (!cancelled) {
          setState({
            songs: [],
            isLoading: false,
            error: LOAD_ERROR_KEY,
          });
        }
      }
    }

    loadSongs();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setState({ songs: [], isLoading: true, error: null });
    setAttempt((current) => current + 1);
  }, []);

  const sortedSongs = useMemo(() => {
    return [...state.songs].sort((a, b) => {
      const fieldA = stripLeadingQuote(a[sortField]).toLowerCase();
      const fieldB = stripLeadingQuote(b[sortField]).toLowerCase();
      return fieldA.localeCompare(fieldB, 'pl');
    });
  }, [state.songs, sortField]);

  return {
    songs: sortedSongs,
    allSongs: state.songs,
    isLoading: state.isLoading,
    error: state.error,
    totalCount: state.songs.length,
    sortField,
    setSortField,
    retry,
  };
}
