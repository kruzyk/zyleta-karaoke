import { useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { safeGetItem, safeSetItem } from '@/utils/storage';

const WISHLIST_KEY = 'zyleta-wishlist';
const FAB_KEY = 'zyleta-wishlist-fab';

export const FAB_W = 100;
export const FAB_H = 54;
const FAB_GAP = 16;
const DESKTOP_MIN_WIDTH = 900;
const TOOLBAR_X_RATIO = 0.75;
const TOOLBAR_Y_OFFSET = 10;

interface FabPosition {
  x: number;
  y: number;
}

interface FabState {
  position: FabPosition;
  isSaved: boolean;
}

interface WishlistActions {
  wishlistedIds: string[];
  toggleSong: (id: string) => void;
  removeSong: (id: string) => void;
  clearAll: () => void;
  pruneStaleIds: (validIds: ReadonlySet<string>) => void;
  fabPosition: FabPosition;
  saveFabPosition: (x: number, y: number) => void;
}

export function clampFabPosition(
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number,
): FabPosition {
  return {
    x: Math.max(0, Math.min(x, viewportWidth - FAB_W)),
    y: Math.max(0, Math.min(y, viewportHeight - FAB_H)),
  };
}

function clampToViewport(x: number, y: number): FabPosition {
  return clampFabPosition(x, y, window.innerWidth, window.innerHeight);
}

function getDefaultFabPosition(): FabPosition {
  const fallback = clampToViewport(
    window.innerWidth - FAB_W - FAB_GAP,
    window.innerHeight - FAB_H - FAB_GAP,
  );

  if (window.innerWidth < DESKTOP_MIN_WIDTH) return fallback;

  const toolbar = document.querySelector<HTMLElement>('[role="toolbar"]');
  if (!toolbar) return fallback;

  const rect = toolbar.getBoundingClientRect();
  return clampToViewport(
    rect.left + rect.width * TOOLBAR_X_RATIO - FAB_W / 2,
    rect.top - TOOLBAR_Y_OFFSET,
  );
}

function readWishlist(): string[] {
  try {
    const stored = safeGetItem(WISHLIST_KEY);
    if (!stored) return [];
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

function parseFabPosition(stored: string | null): FabPosition | null {
  if (!stored) return null;
  try {
    const parsed: unknown = JSON.parse(stored);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'x' in parsed &&
      'y' in parsed &&
      typeof (parsed as FabPosition).x === 'number' &&
      typeof (parsed as FabPosition).y === 'number'
    ) {
      return clampToViewport((parsed as FabPosition).x, (parsed as FabPosition).y);
    }
    return null;
  } catch {
    return null;
  }
}

// A stored position that is not valid counts as not saved.
function readFabState(): FabState {
  const saved = parseFabPosition(safeGetItem(FAB_KEY));
  if (saved) return { position: saved, isSaved: true };
  return { position: getDefaultFabPosition(), isSaved: false };
}

export function useWishlist(): WishlistActions {
  const [wishlistedIds, setWishlistedIds] = useState<string[]>(readWishlist);
  const [fab, setFab] = useState<FabState>(readFabState);

  useEffect(() => {
    safeSetItem(WISHLIST_KEY, JSON.stringify(wishlistedIds));
  }, [wishlistedIds]);

  // Keep the button inside the viewport after a resize or an orientation change.
  useEffect(() => {
    const handleResize = () => {
      setFab((prev) => {
        const clamped = clampToViewport(prev.position.x, prev.position.y);
        if (clamped.x === prev.position.x && clamped.y === prev.position.y) return prev;
        return { ...prev, position: clamped };
      });
    };
    window.addEventListener('resize', handleResize, { passive: true });
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // The toggle callback keeps one identity. It reads the last committed state from this ref.
  const committedRef = useRef({ isEmpty: wishlistedIds.length === 0, isFabSaved: fab.isSaved });
  useLayoutEffect(() => {
    committedRef.current = { isEmpty: wishlistedIds.length === 0, isFabSaved: fab.isSaved };
  }, [wishlistedIds.length, fab.isSaved]);

  const toggleSong = useCallback((id: string) => {
    // The first song of a new wishlist puts the button next to the toolbar.
    if (committedRef.current.isEmpty && !committedRef.current.isFabSaved) {
      setFab({ position: getDefaultFabPosition(), isSaved: false });
    }
    setWishlistedIds((prev) =>
      prev.includes(id) ? prev.filter((sid) => sid !== id) : [...prev, id],
    );
  }, []);

  const removeSong = useCallback((id: string) => {
    setWishlistedIds((prev) => prev.filter((sid) => sid !== id));
  }, []);

  const clearAll = useCallback(() => {
    setWishlistedIds([]);
  }, []);

  const pruneStaleIds = useCallback((validIds: ReadonlySet<string>) => {
    setWishlistedIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, []);

  const saveFabPosition = useCallback((x: number, y: number) => {
    const clamped = clampToViewport(x, y);
    setFab({ position: clamped, isSaved: true });
    safeSetItem(FAB_KEY, JSON.stringify(clamped));
  }, []);

  return {
    wishlistedIds,
    toggleSong,
    removeSong,
    clearAll,
    pruneStaleIds,
    fabPosition: fab.position,
    saveFabPosition,
  };
}
