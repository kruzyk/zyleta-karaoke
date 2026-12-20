import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ComponentProps } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { SongList } from '../SongList';
import type { Song } from '@/types/song';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      if (key === 'alphabeticScroller.scrollTo') return `Go to ${opts?.letter}`;
      if (key === 'alphabeticScroller.currentSection') return `Section: ${opts?.letter}`;
      return key;
    },
  }),
}));

vi.mock('@tanstack/react-virtual');

// ── ResizeObserver stub (required by AlphabeticScroller) ───────────────────
let resizeCallbacks: ResizeObserverCallback[] = [];
function stubResizeObserver(height = 0) {
  resizeCallbacks = [];
  globalThis.ResizeObserver = class {
    constructor(cb: ResizeObserverCallback) {
      resizeCallbacks.push(cb);
    }
    observe() {
      resizeCallbacks.forEach((cb) =>
        cb([{ contentRect: { height } } as ResizeObserverEntry], this),
      );
    }
    disconnect() {}
    unobserve() {}
  };
}

// ── matchMedia stub (required by AlphabeticScroller) ──────────────────────
function setPointerCoarse(coarse: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: query === '(pointer: coarse)' ? coarse : false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  });
}

// ── Virtualizer mock helpers ───────────────────────────────────────────────
interface FakeVirtualItem {
  index: number;
  start: number;
  end: number;
  size: number;
  key: number;
  lane: number;
}

const ITEM_HEIGHT = 56;

function makeVirtualItem(index: number): FakeVirtualItem {
  return {
    index,
    start: index * ITEM_HEIGHT,
    end: (index + 1) * ITEM_HEIGHT,
    size: ITEM_HEIGHT,
    key: index,
    lane: 0,
  };
}

function createMockVirtualizer({
  scrollOffset = 0,
  virtualItems = [] as FakeVirtualItem[],
  getVirtualItemForOffset = vi.fn<(offset: number) => FakeVirtualItem | undefined>(),
} = {}) {
  return {
    getVirtualItems: () => virtualItems,
    getTotalSize: () => 10_000,
    scrollToIndex: vi.fn(),
    measureElement: vi.fn(),
    scrollOffset,
    getVirtualItemForOffset,
  };
}

// ── Song factory ───────────────────────────────────────────────────────────
function makeSongsForLetter(letter: string, count: number, startId = 0): Song[] {
  return Array.from({ length: count }, (_, i) => ({
    id: String(startId + i),
    artist: `${letter}-artist-${startId + i}`,
    title: `Song ${startId + i}`,
  }));
}

beforeEach(() => {
  setPointerCoarse(false);
  stubResizeObserver(0);
  vi.mocked(useVirtualizer).mockReturnValue(
    createMockVirtualizer() as unknown as ReturnType<typeof useVirtualizer>,
  );
});

// ─────────────────────────────────────────────────────────────────────────────
describe('SongList — topVisibleIndex: active letter accuracy', () => {
  // 100 songs starting with L (indices 0–99), 100 starting with M (indices 100–199)
  const songs: Song[] = [...makeSongsForLetter('L', 100, 0), ...makeSongsForLetter('M', 100, 100)];

  it('shows M as active when scrolled to M territory, even if virtualItems[0] is still in L (overscan bug)', () => {
    // Setup:
    //   - scrollOffset = 5600 → top of viewport is at item 100 (first M song)
    //   - virtualItems[0].index = 85 (15-item overscan places first *rendered* item in L territory)
    //   - getVirtualItemForOffset(5600) returns item 100 (correct first *visible* item)
    //
    // Bug behaviour  (before fix): topVisibleIndex = virtualItems[0].index = 85 → activeLetter = L ✗
    // Correct behaviour (after fix): topVisibleIndex = getVirtualItemForOffset(…).index = 100 → activeLetter = M ✓
    const scrollOffset = 100 * ITEM_HEIGHT;

    vi.mocked(useVirtualizer).mockReturnValue(
      createMockVirtualizer({
        scrollOffset,
        virtualItems: Array.from({ length: 30 }, (_, i) => makeVirtualItem(85 + i)),
        getVirtualItemForOffset: vi
          .fn<(offset: number) => FakeVirtualItem | undefined>()
          .mockReturnValue(makeVirtualItem(100)),
      }) as unknown as ReturnType<typeof useVirtualizer>,
    );

    render(<SongList songs={songs} isLoading={false} sortField="artist" onSortChange={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Go to M' })).toHaveClass(/letterActive/);
    expect(screen.getByRole('button', { name: 'Go to L' })).not.toHaveClass(/letterActive/);
  });

  it('shows L as active when scrolled to the beginning of the list', () => {
    vi.mocked(useVirtualizer).mockReturnValue(
      createMockVirtualizer({
        scrollOffset: 0,
        virtualItems: Array.from({ length: 20 }, (_, i) => makeVirtualItem(i)),
        getVirtualItemForOffset: vi
          .fn<(offset: number) => FakeVirtualItem | undefined>()
          .mockReturnValue(makeVirtualItem(0)),
      }) as unknown as ReturnType<typeof useVirtualizer>,
    );

    render(<SongList songs={songs} isLoading={false} sortField="artist" onSortChange={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Go to L' })).toHaveClass(/letterActive/);
    expect(screen.getByRole('button', { name: 'Go to M' })).not.toHaveClass(/letterActive/);
  });

  it('falls back to index 0 when getVirtualItemForOffset returns undefined', () => {
    // Edge case: virtualizer not yet initialised (scrollOffset = 0, no items measured).
    // Should default to index 0 without throwing.
    vi.mocked(useVirtualizer).mockReturnValue(
      createMockVirtualizer({
        scrollOffset: 0,
        virtualItems: [makeVirtualItem(0)],
        getVirtualItemForOffset: vi
          .fn<(offset: number) => FakeVirtualItem | undefined>()
          .mockReturnValue(undefined),
      }) as unknown as ReturnType<typeof useVirtualizer>,
    );

    render(<SongList songs={songs} isLoading={false} sortField="artist" onSortChange={vi.fn()} />);

    // Index 0 belongs to L — scroller should default to L, not crash
    expect(screen.getByRole('button', { name: 'Go to L' })).toHaveClass(/letterActive/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('SongList — virtualizer configuration', () => {
  it('uses overscan: 5 to reduce main-thread work during fast scroll on mobile', () => {
    // overscan: 15 caused momentum scroll to be interrupted on mobile devices
    // because mounting/unmounting up to 30 items per scroll event blocked the JS thread.
    render(
      <SongList
        songs={makeSongsForLetter('A', 25)}
        isLoading={false}
        sortField="artist"
        onSortChange={vi.fn()}
      />,
    );

    const options = vi.mocked(useVirtualizer).mock.calls[0][0];
    expect(options.overscan).toBe(5);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
function stubMedia(activeQueries: string[]) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: activeQueries.includes(query),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  });
}

function renderSongList(props: Partial<ComponentProps<typeof SongList>> = {}) {
  return render(
    <SongList
      songs={makeSongsForLetter('A', 25)}
      isLoading={false}
      sortField="artist"
      onSortChange={vi.fn()}
      {...props}
    />,
  );
}

describe('SongList — wishlist rows', () => {
  it('marks the rows from the wishlist set and passes the song id to the toggle callback', () => {
    vi.mocked(useVirtualizer).mockReturnValue(
      createMockVirtualizer({
        virtualItems: [makeVirtualItem(0), makeVirtualItem(1)],
      }) as unknown as ReturnType<typeof useVirtualizer>,
    );
    const onToggleWishlist = vi.fn();
    renderSongList({ wishlistedSet: new Set(['1']), onToggleWishlist });

    const addButton = screen.getByRole('button', { name: 'wishlist.addToList' });
    const removeButton = screen.getByRole('button', { name: 'wishlist.removeFromList' });

    expect(addButton).toHaveAttribute('aria-pressed', 'false');
    expect(removeButton).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(removeButton);

    expect(onToggleWishlist).toHaveBeenCalledWith('1');
  });

  it('hides the toggle buttons when the wishlist is off', () => {
    vi.mocked(useVirtualizer).mockReturnValue(
      createMockVirtualizer({
        virtualItems: [makeVirtualItem(0)],
      }) as unknown as ReturnType<typeof useVirtualizer>,
    );
    renderSongList();

    expect(screen.queryByRole('button', { name: /^wishlist\./ })).not.toBeInTheDocument();
  });
});

describe('SongList — accessibility semantics', () => {
  it('keeps every list item a direct child of the list in the accessibility tree', () => {
    vi.mocked(useVirtualizer).mockReturnValue(
      createMockVirtualizer({
        virtualItems: [makeVirtualItem(0), makeVirtualItem(1)],
      }) as unknown as ReturnType<typeof useVirtualizer>,
    );
    renderSongList();

    const items = within(screen.getByRole('list', { name: 'songList.ariaLabel' })).getAllByRole(
      'listitem',
    );

    expect(items).toHaveLength(2);
    items.forEach((item) => {
      expect(item.parentElement).toHaveAttribute('role', 'none');
      expect(item.parentElement?.parentElement).toHaveAttribute('role', 'none');
    });
  });

  it('reports the position of each row in the full list', () => {
    vi.mocked(useVirtualizer).mockReturnValue(
      createMockVirtualizer({
        virtualItems: [makeVirtualItem(3), makeVirtualItem(4)],
      }) as unknown as ReturnType<typeof useVirtualizer>,
    );
    renderSongList();

    const items = screen.getAllByRole('listitem');

    expect(items[0]).toHaveAttribute('aria-setsize', '25');
    expect(items[0]).toHaveAttribute('aria-posinset', '4');
    expect(items[1]).toHaveAttribute('aria-posinset', '5');
  });

  it('gives the sort buttons and the back-to-top button a button type', () => {
    renderSongList();

    expect(screen.getByRole('button', { name: 'songList.sortByArtist' })).toHaveAttribute(
      'type',
      'button',
    );
    expect(screen.getByRole('button', { name: 'songList.sortByTitle' })).toHaveAttribute(
      'type',
      'button',
    );
  });

  it('announces the loading state once', () => {
    renderSongList({ songs: [], isLoading: true });

    const statuses = screen.getAllByRole('status');

    expect(statuses).toHaveLength(1);
    expect(statuses[0]).toHaveTextContent('songList.loading');
  });

  it.each([
    ['coarse', true, true],
    ['fine', false, false],
  ])('sets inert on the hidden sort bar for a %s pointer: %s', (_label, isCoarse, isInert) => {
    setPointerCoarse(isCoarse);
    const { container } = renderSongList({ isToolbarHidden: true });

    const sortBar = container.querySelector('[role="toolbar"]') as HTMLElement;

    expect(sortBar.hasAttribute('inert')).toBe(isInert);
  });

  it('does not set inert on the sort bar while it is visible', () => {
    setPointerCoarse(true);
    const { container } = renderSongList({ isToolbarHidden: false });

    expect(container.querySelector('[role="toolbar"]')).not.toHaveAttribute('inert');
  });

  it.each([
    ['a narrow screen', ['(max-width: 400px)'], 48],
    ['a wide screen', [], 56],
  ])('estimates the row height for %s', (_label, queries, expected) => {
    stubMedia(queries);
    renderSongList();

    const options = vi.mocked(useVirtualizer).mock.lastCall?.[0];

    expect(options?.estimateSize(0)).toBe(expected);
  });

  describe('back to top', () => {
    function showBackToTop() {
      const list = screen.getByRole('list', { name: 'songList.ariaLabel' });
      const scrollTo = vi.fn();
      list.scrollTo = scrollTo;
      Object.defineProperty(list, 'scrollTop', { configurable: true, value: 400 });
      fireEvent.scroll(list);
      fireEvent.click(screen.getByRole('button', { name: 'common.scrollToTop' }));
      return scrollTo;
    }

    it('scrolls without animation when the user prefers reduced motion', () => {
      stubMedia(['(prefers-reduced-motion: reduce)']);
      renderSongList();

      expect(showBackToTop()).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
    });

    it('scrolls smoothly when motion is allowed', () => {
      stubMedia([]);
      renderSongList();

      expect(showBackToTop()).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    });
  });
});

describe('SongList — scroll listener attachment', () => {
  function scrollListTo(scrollTop: number) {
    const list = screen.getByRole('list', { name: 'songList.ariaLabel' });
    Object.defineProperty(list, 'scrollTop', {
      configurable: true,
      writable: true,
      value: scrollTop,
    });
    fireEvent.scroll(list);
  }

  it('attaches the scroll listener after the list replaces the loading state', () => {
    const onScrollHide = vi.fn();
    const songs = makeSongsForLetter('A', 25);
    const { rerender } = render(
      <SongList
        songs={[]}
        isLoading={true}
        sortField="artist"
        onSortChange={vi.fn()}
        onScrollHide={onScrollHide}
      />,
    );

    rerender(
      <SongList
        songs={songs}
        isLoading={false}
        sortField="artist"
        onSortChange={vi.fn()}
        onScrollHide={onScrollHide}
      />,
    );
    scrollListTo(200);

    expect(onScrollHide).toHaveBeenCalledWith(true);
  });

  it('attaches the scroll listener after an empty result becomes a list', () => {
    const onScrollHide = vi.fn();
    const songs = makeSongsForLetter('A', 25);
    const { rerender } = render(
      <SongList
        songs={[]}
        isLoading={false}
        sortField="artist"
        onSortChange={vi.fn()}
        onScrollHide={onScrollHide}
      />,
    );

    rerender(
      <SongList
        songs={songs}
        isLoading={false}
        sortField="artist"
        onSortChange={vi.fn()}
        onScrollHide={onScrollHide}
      />,
    );
    scrollListTo(200);

    expect(onScrollHide).toHaveBeenCalledWith(true);
  });
});
