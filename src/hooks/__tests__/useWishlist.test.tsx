import { StrictMode } from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clampFabPosition, FAB_H, FAB_W, useWishlist } from '../useWishlist';

function mockLocalStorage() {
  const store = new Map<string, string>();
  const storage = {
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => store.set(key, value)),
    removeItem: vi.fn((key: string) => store.delete(key)),
    clear: vi.fn(() => store.clear()),
  };

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: storage,
  });

  return storage;
}

function TestHarness() {
  const { wishlistedIds, toggleSong, fabPosition } = useWishlist();

  return (
    <>
      <div role="toolbar" />
      <button type="button" onClick={() => toggleSong('song-1')}>
        toggle
      </button>
      <output data-testid="count">{wishlistedIds.length}</output>
      <output data-testid="position">
        {fabPosition.x},{fabPosition.y}
      </output>
    </>
  );
}

describe('useWishlist', () => {
  beforeEach(() => {
    mockLocalStorage();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1480 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.getAttribute('role') === 'toolbar') {
        return {
          left: 260,
          top: 144,
          width: 960,
          height: 54,
          right: 1220,
          bottom: 198,
          x: 260,
          y: 144,
          toJSON: () => {},
        };
      }

      return {
        left: 0,
        top: 0,
        width: 0,
        height: 0,
        right: 0,
        bottom: 0,
        x: 0,
        y: 0,
        toJSON: () => {},
      };
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('places the first wishlist button near the desktop toolbar', async () => {
    render(<TestHarness />);

    fireEvent.click(screen.getByText('toggle'));

    expect(screen.getByTestId('count')).toHaveTextContent('1');
    await waitFor(() => expect(screen.getByTestId('position')).toHaveTextContent('930,134'));
  });

  it('places the first wishlist button inside the mobile viewport', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });

    render(<TestHarness />);

    fireEvent.click(screen.getByText('toggle'));

    expect(screen.getByTestId('count')).toHaveTextContent('1');
    await waitFor(() => expect(screen.getByTestId('position')).toHaveTextContent('274,774'));
  });

  it('restores a saved wishlist and clamps a saved FAB position', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
    localStorage.setItem('zyleta-wishlist', JSON.stringify(['a', 'b']));
    localStorage.setItem('zyleta-wishlist-fab', JSON.stringify({ x: 380, y: 840 }));

    render(<TestHarness />);

    expect(screen.getByTestId('count')).toHaveTextContent('2');
    expect(screen.getByTestId('position')).toHaveTextContent('290,790');
  });

  it('re-clamps the FAB position when the viewport shrinks', () => {
    localStorage.setItem('zyleta-wishlist-fab', JSON.stringify({ x: 1200, y: 800 }));
    render(<TestHarness />);
    expect(screen.getByTestId('position')).toHaveTextContent('1200,800');

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });

    expect(screen.getByTestId('position')).toHaveTextContent('290,790');
  });

  it('removes the resize listener on unmount', () => {
    const removeListener = vi.spyOn(window, 'removeEventListener');
    const { unmount } = render(<TestHarness />);

    unmount();

    expect(removeListener).toHaveBeenCalledWith('resize', expect.any(Function));
  });
});

describe('useWishlist — render purity and stale ids', () => {
  let storage: ReturnType<typeof mockLocalStorage>;

  beforeEach(() => {
    storage = mockLocalStorage();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1480 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const isToolbar = this.getAttribute('role') === 'toolbar';
      return {
        left: isToolbar ? 260 : 0,
        top: isToolbar ? 144 : 0,
        width: isToolbar ? 960 : 0,
        height: isToolbar ? 54 : 0,
        right: isToolbar ? 1220 : 0,
        bottom: isToolbar ? 198 : 0,
        x: isToolbar ? 260 : 0,
        y: isToolbar ? 144 : 0,
        toJSON: () => {},
      };
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not read localStorage when it renders again', () => {
    render(<TestHarness />);
    storage.getItem.mockClear();

    fireEvent.click(screen.getByText('toggle'));
    fireEvent.click(screen.getByText('toggle'));

    expect(storage.getItem).not.toHaveBeenCalled();
  });

  it('reads the toolbar once when it adds the first song, even in StrictMode', () => {
    const querySelector = vi.spyOn(document, 'querySelector');
    render(
      <StrictMode>
        <TestHarness />
      </StrictMode>,
    );
    querySelector.mockClear();

    fireEvent.click(screen.getByText('toggle'));

    const toolbarReads = querySelector.mock.calls.filter(([selector]) =>
      String(selector).includes('toolbar'),
    );
    expect(toolbarReads).toHaveLength(1);
    expect(screen.getByTestId('position')).toHaveTextContent('930,134');
  });

  it('keeps a saved FAB position when it adds the first song', () => {
    localStorage.setItem('zyleta-wishlist-fab', JSON.stringify({ x: 1200, y: 800 }));
    render(<TestHarness />);

    fireEvent.click(screen.getByText('toggle'));

    expect(screen.getByTestId('count')).toHaveTextContent('1');
    expect(screen.getByTestId('position')).toHaveTextContent('1200,800');
  });

  it('treats an invalid saved FAB position as not saved', () => {
    localStorage.setItem('zyleta-wishlist-fab', 'not json');
    render(<TestHarness />);

    fireEvent.click(screen.getByText('toggle'));

    expect(screen.getByTestId('position')).toHaveTextContent('930,134');
  });

  it('pruneStaleIds removes the ids that are not in the valid set and saves the result', () => {
    localStorage.setItem('zyleta-wishlist', JSON.stringify(['a', 'b', 'c']));
    const { result } = renderHook(() => useWishlist());

    act(() => result.current.pruneStaleIds(new Set(['a', 'c'])));

    expect(result.current.wishlistedIds).toEqual(['a', 'c']);
    expect(storage.setItem).toHaveBeenLastCalledWith('zyleta-wishlist', JSON.stringify(['a', 'c']));
  });

  it('pruneStaleIds keeps the same array when no id is stale', () => {
    localStorage.setItem('zyleta-wishlist', JSON.stringify(['a', 'b']));
    const { result } = renderHook(() => useWishlist());
    const before = result.current.wishlistedIds;

    act(() => result.current.pruneStaleIds(new Set(['a', 'b', 'c'])));

    expect(result.current.wishlistedIds).toBe(before);
  });
});

describe('useWishlist — restricted storage', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts and toggles songs when storage access throws SecurityError', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('Storage is blocked.', 'SecurityError');
      },
    });

    render(<TestHarness />);
    fireEvent.click(screen.getByText('toggle'));

    expect(screen.getByTestId('count')).toHaveTextContent('1');
    expect(screen.getByTestId('position')).toHaveTextContent('274,774');
  });

  it('keeps toggling songs when storage writes throw QuotaExceededError', () => {
    const storage = mockLocalStorage();
    storage.setItem.mockImplementation(() => {
      throw new DOMException('Storage is full.', 'QuotaExceededError');
    });

    render(<TestHarness />);
    fireEvent.click(screen.getByText('toggle'));

    expect(screen.getByTestId('count')).toHaveTextContent('1');
  });
});

describe('clampFabPosition', () => {
  it('clamps mobile coordinates to the viewport minus the FAB size', () => {
    expect(clampFabPosition(500, 900, 390, 844)).toEqual({ x: 390 - FAB_W, y: 844 - FAB_H });
    expect(clampFabPosition(-20, -5, 390, 844)).toEqual({ x: 0, y: 0 });
    expect(clampFabPosition(100, 200, 390, 844)).toEqual({ x: 100, y: 200 });
  });

  it('uses the real FAB size of 100 by 54 pixels', () => {
    expect(FAB_W).toBe(100);
    expect(FAB_H).toBe(54);
  });
});
