import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.doUnmock('@pipeline/output/songs.json');
  vi.resetModules();
});

describe('useSongs', () => {
  it('sets a localized error key when loading fails and recovers on retry', async () => {
    vi.doMock('@pipeline/output/songs.json', () => {
      throw new Error('network down');
    });
    const { useSongs } = await import('../useSongs');
    const { result } = renderHook(() => useSongs());

    await waitFor(() => expect(result.current.error).toBe('songs.loadError'));
    expect(result.current.isLoading).toBe(false);
    expect(result.current.songs).toEqual([]);

    vi.doMock('@pipeline/output/songs.json', () => ({
      default: [{ id: 'a-b', artist: 'A', title: 'B' }],
    }));
    act(() => result.current.retry());

    expect(result.current.isLoading).toBe(true);
    expect(result.current.error).toBeNull();
    await waitFor(() => expect(result.current.songs).toHaveLength(1));
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('reports the same error key when the catalog is empty', async () => {
    vi.doMock('@pipeline/output/songs.json', () => ({ default: [] }));
    const { useSongs } = await import('../useSongs');
    const { result } = renderHook(() => useSongs());

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.error).toBe('songs.loadError');
  });
});
