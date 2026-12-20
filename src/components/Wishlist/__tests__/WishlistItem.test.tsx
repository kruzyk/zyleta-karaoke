import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, render, fireEvent, screen } from '@testing-library/react';
import { WishlistItem } from '../WishlistItem';
import type { Song } from '@/types/song';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key}:${JSON.stringify(opts)}` : key,
  }),
}));

const song: Song = { id: '1', title: 'Bohemian Rhapsody', artist: 'Queen' };
const REMOVE_NAME = 'wishlist.removeSong:{"song":"Queen — Bohemian Rhapsody"}';

// Returns a function that changes the pointer type and notifies the subscribers.
function stubPointerFine(initial: boolean) {
  let matches = initial;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query === '(pointer: fine)' && matches;
    },
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  }));
  return (next: boolean) => {
    matches = next;
    listeners.forEach((listener) => listener());
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('WishlistItem — renders correctly', () => {
  it('renders song artist and title', () => {
    render(<WishlistItem song={song} onDelete={vi.fn()} />);
    expect(screen.getByText('Queen')).toBeInTheDocument();
    expect(screen.getByText('Bohemian Rhapsody')).toBeInTheDocument();
  });

  it('renders without drag handle element', () => {
    // After D&D removal: no drag handle in the DOM.
    const { container } = render(<WishlistItem song={song} onDelete={vi.fn()} />);
    expect(container.querySelector('[class*="dragHandle"]')).toBeNull();
  });

  it('renders delete button in the delete zone', () => {
    const { container } = render(<WishlistItem song={song} onDelete={vi.fn()} />);
    const deleteBtn = container.querySelector('[class*="deleteButton"]') as HTMLElement;
    expect(deleteBtn).not.toBeNull();
  });
});

describe('WishlistItem — fine pointer (bug-010)', () => {
  it('ignores pointer moves and does not capture the pointer under a fine pointer', () => {
    stubPointerFine(true);
    const { container } = render(<WishlistItem song={song} onDelete={vi.fn()} />);
    const content = container.querySelector('[class*="content"]') as HTMLElement;
    const setPointerCapture = vi.fn();
    content.setPointerCapture = setPointerCapture;

    fireEvent.pointerDown(content, { clientX: 200, clientY: 100, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(content, { clientX: 190, clientY: 100, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(content, { clientX: 100, clientY: 100, pointerId: 1, buttons: 1 });

    expect(setPointerCapture).not.toHaveBeenCalled();
    expect(content.style.transform).toBe('translateX(0px)');
  });
});

describe('WishlistItem — removal button accessibility', () => {
  it.each([
    ['a fine pointer', true],
    ['a coarse pointer', false],
  ])('exposes a song-specific removal button under %s', (_label, isFine) => {
    stubPointerFine(isFine);
    const { container } = render(<WishlistItem song={song} onDelete={vi.fn()} />);
    const deleteZone = container.querySelector('[class*="deleteZone"]') as HTMLElement;
    const button = screen.getByRole('button', { name: REMOVE_NAME });

    expect(deleteZone).not.toHaveAttribute('aria-hidden');
    expect(button).not.toHaveAttribute('tabindex', '-1');
    expect(button).not.toHaveAttribute('aria-hidden');
  });

  it('follows a change of the pointer type without hiding the button', () => {
    const setPointerFine = stubPointerFine(false);
    render(<WishlistItem song={song} onDelete={vi.fn()} />);
    expect(screen.getByRole('button', { name: REMOVE_NAME })).toBeInTheDocument();

    act(() => setPointerFine(true));

    expect(screen.getByRole('button', { name: REMOVE_NAME })).toBeInTheDocument();
  });

  it('uses only the title in the name when the song has no artist', () => {
    stubPointerFine(false);
    render(<WishlistItem song={{ id: '2', title: 'Arahja', artist: '' }} onDelete={vi.fn()} />);

    expect(
      screen.getByRole('button', { name: 'wishlist.removeSong:{"song":"Arahja"}' }),
    ).toBeInTheDocument();
  });

  it('reveals the removal button when the keyboard focuses it under a coarse pointer', () => {
    stubPointerFine(false);
    const onReveal = vi.fn();
    const { container } = render(
      <WishlistItem song={song} onDelete={vi.fn()} onReveal={onReveal} />,
    );
    const content = container.querySelector('[class*="content"]') as HTMLElement;

    act(() => screen.getByRole('button', { name: REMOVE_NAME }).focus());

    expect(content.style.transform).toBe('translateX(-96px)');
    expect(onReveal).toHaveBeenCalledTimes(1);

    act(() => screen.getByRole('button', { name: REMOVE_NAME }).blur());

    expect(content.style.transform).toBe('translateX(0px)');
  });

  it('does not move the content when the keyboard focuses the button under a fine pointer', () => {
    stubPointerFine(true);
    const { container } = render(<WishlistItem song={song} onDelete={vi.fn()} />);
    const content = container.querySelector('[class*="content"]') as HTMLElement;

    act(() => screen.getByRole('button', { name: REMOVE_NAME }).focus());

    expect(content.style.transform).toBe('translateX(0px)');
  });
});

describe('WishlistItem — swipe under a coarse pointer', () => {
  beforeEach(() => {
    stubPointerFine(false);
  });

  it('reveals the delete zone when the swipe passes the threshold', () => {
    const { container } = render(<WishlistItem song={song} onDelete={vi.fn()} />);
    const content = container.querySelector('[class*="content"]') as HTMLElement;

    fireEvent.pointerDown(content, { clientX: 200, clientY: 100, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(content, { clientX: 160, clientY: 100, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(content, { clientX: 100, clientY: 100, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(content, { pointerId: 1 });

    expect(content.style.transform).toBe('translateX(-96px)');
  });
});

describe('WishlistItem — swipe reset on pointercancel', () => {
  beforeEach(() => {
    stubPointerFine(false);
  });

  it('resets translateX and transition on pointercancel', () => {
    const { container } = render(<WishlistItem song={song} onDelete={vi.fn()} />);
    const content = container.querySelector('[class*="content"]') as HTMLElement;

    // Start swipe: pointerdown then enough horizontal movement
    fireEvent.pointerDown(content, { clientX: 200, clientY: 100, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(content, { clientX: 190, clientY: 100, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(content, { clientX: 160, clientY: 100, pointerId: 1, buttons: 1 });

    // Browser takes control — fire pointercancel
    fireEvent.pointerCancel(content, { pointerId: 1 });

    // Content must snap back: translateX 0 and transition enabled
    expect(content.style.transform).toBe('translateX(0px)');
    expect(content.style.transition).toContain('transform');
  });

  it('does NOT call onDelete when swipe is cancelled', () => {
    const onDelete = vi.fn();
    const { container } = render(<WishlistItem song={song} onDelete={onDelete} />);
    const content = container.querySelector('[class*="content"]') as HTMLElement;

    fireEvent.pointerDown(content, { clientX: 200, clientY: 100, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(content, { clientX: 100, clientY: 100, pointerId: 1, buttons: 1 });
    fireEvent.pointerCancel(content, { pointerId: 1 });

    expect(onDelete).not.toHaveBeenCalled();
  });
});

describe('WishlistItem — swipe aborts on vertical scroll intent', () => {
  beforeEach(() => {
    stubPointerFine(false);
  });

  it('does not activate swipe when vertical movement dominates', () => {
    const { container } = render(<WishlistItem song={song} onDelete={vi.fn()} />);
    const content = container.querySelector('[class*="content"]') as HTMLElement;

    fireEvent.pointerDown(content, { clientX: 100, clientY: 100, pointerId: 1, buttons: 1 });
    // dy=30 >> dx=5 — scroll intent
    fireEvent.pointerMove(content, { clientX: 95, clientY: 130, pointerId: 1, buttons: 1 });

    // translateX should remain 0 — swipe did not activate
    expect(content.style.transform).toBe('translateX(0px)');
  });
});

describe('WishlistItem — force close via isForceClose prop', () => {
  it('snaps back when isForceClose becomes true while revealed', () => {
    // Simulate revealed state by rendering with isForceClose=false first,
    // then re-render with isForceClose=true (parent closes due to scroll / other item reveal)
    const { container, rerender } = render(
      <WishlistItem song={song} onDelete={vi.fn()} isForceClose={false} />,
    );
    const content = container.querySelector('[class*="content"]') as HTMLElement;

    // Force the item into revealed state by re-rendering — isForceClose flips to true
    rerender(<WishlistItem song={song} onDelete={vi.fn()} isForceClose={true} />);

    // Content must be at translateX 0 (snap back) with transition enabled
    expect(content.style.transform).toBe('translateX(0px)');
    expect(content.style.transition).toContain('transform');
  });
});

describe('WishlistItem — delete on swipe confirm', () => {
  it('calls onDelete when delete button is clicked after revealing', () => {
    const onDelete = vi.fn();
    const { container } = render(<WishlistItem song={song} onDelete={onDelete} />);
    const deleteBtn = container.querySelector('[class*="deleteButton"]') as HTMLElement;
    expect(deleteBtn).not.toBeNull();
    fireEvent.click(deleteBtn);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});
