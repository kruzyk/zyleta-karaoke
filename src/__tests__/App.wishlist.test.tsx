import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App';
import { useSongs } from '@/hooks/useSongs';
import i18n from '@/i18n/i18n';
import type { Song } from '@/types/song';

vi.mock('@/hooks/useSongs');
vi.mock('@/hooks/useFeatureFlags', () => ({
  useFeatureFlags: () => ({ decades: true, international: true, wishlist: true, isLoading: false }),
}));

const WISHLIST_KEY = 'zyleta-wishlist';

const songs: Song[] = [
  { id: 's1', artist: 'Abba', title: 'Dancing Queen' },
  { id: 's2', artist: 'Queen', title: 'Bohemian Rhapsody' },
  { id: 's3', artist: 'Kult', title: 'Arahja' },
];

function mockSongsState(overrides: Partial<ReturnType<typeof useSongs>> = {}) {
  vi.mocked(useSongs).mockReturnValue({
    songs,
    allSongs: songs,
    isLoading: false,
    error: null,
    totalCount: songs.length,
    sortField: 'artist',
    setSortField: vi.fn(),
    retry: vi.fn(),
    ...overrides,
  });
}

const storedIds = () => JSON.parse(localStorage.getItem(WISHLIST_KEY) ?? '[]') as string[];

beforeEach(async () => {
  await act(() => i18n.changeLanguage('en'));
  localStorage.setItem('zyleta-theme', 'dark');
});

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('App — wishlist ids that are missing from the catalog', () => {
  it('counts only the saved songs that still exist', () => {
    localStorage.setItem(WISHLIST_KEY, JSON.stringify(['s1', 'gone', 's2', 'gone-too']));
    mockSongsState();

    render(<App />);

    expect(screen.getByRole('button', { name: 'Open wishlist (2 songs)' })).toBeInTheDocument();
  });

  it('removes the missing ids from the saved wishlist', () => {
    localStorage.setItem(WISHLIST_KEY, JSON.stringify(['s1', 'gone', 's2']));
    mockSongsState();

    render(<App />);

    expect(storedIds()).toEqual(['s1', 's2']);
  });

  it('lists the saved songs in the order the user added them', async () => {
    localStorage.setItem(WISHLIST_KEY, JSON.stringify(['s2', 'gone', 's1']));
    mockSongsState();

    render(<App />);
    await userEvent.setup().click(screen.getByRole('button', { name: /Open wishlist/ }));

    const items = within(screen.getByRole('dialog')).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Bohemian Rhapsody');
    expect(items[1]).toHaveTextContent('Dancing Queen');
  });

  it('keeps the saved wishlist while the songs are loading', () => {
    localStorage.setItem(WISHLIST_KEY, JSON.stringify(['s1', 's2']));
    mockSongsState({ songs: [], allSongs: [], isLoading: true, totalCount: 0 });

    render(<App />);

    expect(storedIds()).toEqual(['s1', 's2']);
  });

  it('keeps the saved wishlist when the songs fail to load', () => {
    localStorage.setItem(WISHLIST_KEY, JSON.stringify(['s1', 's2']));
    mockSongsState({
      songs: [],
      allSongs: [],
      isLoading: false,
      error: 'songs.loadError',
      totalCount: 0,
    });

    render(<App />);

    expect(storedIds()).toEqual(['s1', 's2']);
  });
});
