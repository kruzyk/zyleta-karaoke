import { useState } from 'react';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { WishlistPanel } from '../WishlistPanel';
import type { Song } from '@/types/song';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key}:${JSON.stringify(opts)}` : key,
  }),
}));

const songs: Song[] = [
  { id: '1', title: 'Bohemian Rhapsody', artist: 'Queen' },
  { id: '2', title: 'Hotel California', artist: 'Eagles' },
];

const defaultProps = {
  isOpen: true,
  onClose: vi.fn(),
  songs,
  onDelete: vi.fn(),
  onClearAll: vi.fn(),
};

describe('WishlistPanel — renders song list', () => {
  it('renders all wishlist songs when panel is open', () => {
    render(<WishlistPanel {...defaultProps} />);
    expect(screen.getByText('Queen')).toBeInTheDocument();
    expect(screen.getByText('Eagles')).toBeInTheDocument();
  });

  it('renders empty state when no songs', () => {
    render(<WishlistPanel {...defaultProps} songs={[]} />);
    expect(screen.getByText('wishlist.emptyState')).toBeInTheDocument();
  });

  it('renders nothing when panel is not open', () => {
    const { container } = render(<WishlistPanel {...defaultProps} isOpen={false} />);
    expect(container.firstChild).toBeNull();
  });
});

describe('WishlistPanel — no sort mode', () => {
  it('should NOT have a sort-mode toggle button', () => {
    // RED before D&D removal: sort button exists (aria-pressed).
    // GREEN after removal: no aria-pressed button in the header.
    render(<WishlistPanel {...defaultProps} />);
    const sortButton = document.querySelector('button[aria-pressed]');
    expect(sortButton).toBeNull();
  });
});

function stubReducedMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduce && query === '(prefers-reduced-motion: reduce)',
  }));
}

function PanelHarness({ onClose }: { onClose: () => void }) {
  const [isOpen, setIsOpen] = useState(true);

  return (
    <WishlistPanel
      {...defaultProps}
      isOpen={isOpen}
      onClose={() => {
        setIsOpen(false);
        onClose();
      }}
    />
  );
}

function clickClose() {
  fireEvent.click(screen.getByRole('button', { name: 'wishlist.closePanel' }));
}

describe('WishlistPanel — closing', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('closes immediately when the user prefers reduced motion', () => {
    stubReducedMotion(true);
    const onClose = vi.fn();
    render(<PanelHarness onClose={onClose} />);

    clickClose();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes immediately on Escape when the user prefers reduced motion', () => {
    stubReducedMotion(true);
    const onClose = vi.fn();
    render(<PanelHarness onClose={onClose} />);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('waits for the animation of the panel itself when motion is allowed', () => {
    stubReducedMotion(false);
    const onClose = vi.fn();
    render(<PanelHarness onClose={onClose} />);

    clickClose();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog').className).toMatch(/panelClosing/);

    fireEvent.animationEnd(screen.getByRole('dialog'));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('ignores animationend events that bubble from child elements', () => {
    stubReducedMotion(false);
    const onClose = vi.fn();
    render(<PanelHarness onClose={onClose} />);

    clickClose();
    fireEvent.animationEnd(screen.getByRole('heading', { name: 'wishlist.panelTitle' }));

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('closes after 350 ms when animationend never fires', () => {
    stubReducedMotion(false);
    const onClose = vi.fn();
    render(<PanelHarness onClose={onClose} />);

    clickClose();
    act(() => {
      vi.advanceTimersByTime(349);
    });
    expect(onClose).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('clears the fallback timer when animationend finishes the close', () => {
    stubReducedMotion(false);
    const onClose = vi.fn();
    render(<PanelHarness onClose={onClose} />);

    clickClose();
    fireEvent.animationEnd(screen.getByRole('dialog'));
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the fallback timer when the panel unmounts while closing', () => {
    stubReducedMotion(false);
    const onClose = vi.fn();
    const { unmount } = render(<PanelHarness onClose={onClose} />);

    clickClose();
    unmount();
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(onClose).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
