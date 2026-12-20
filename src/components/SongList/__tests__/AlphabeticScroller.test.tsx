import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AlphabeticScroller } from '../AlphabeticScroller';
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

beforeEach(() => {
  setPointerCoarse(false);
  stubResizeObserver(0);
});

// jsdom has no layout. This gives the nav a fixed box: 27 letters, 13 px each.
const NAV_HEIGHT = 351;
const LETTER_STEP = NAV_HEIGHT / 26;

function mockNavRect(): HTMLElement {
  const nav = screen.getByRole('navigation');
  nav.getBoundingClientRect = () =>
    ({
      top: 0,
      left: 0,
      right: 24,
      bottom: NAV_HEIGHT,
      width: 24,
      height: NAV_HEIGHT,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  return nav;
}

function letterY(letterIndex: number): number {
  return letterIndex * LETTER_STEP;
}

// Helpers
function makeSongs(count: number): Song[] {
  return Array.from({ length: count }, (_, i) => ({
    id: String(i),
    artist: `Artysta ${i}`,
    title: `Song ${i}`,
  }));
}

function makeSongsAB(): Song[] {
  return [
    ...Array.from({ length: 10 }, (_, i) => ({
      id: String(i),
      artist: `Alpha ${i}`,
      title: `Song ${i}`,
    })),
    ...Array.from({ length: 15 }, (_, i) => ({
      id: String(10 + i),
      artist: `Bravo ${i}`,
      title: `Song ${10 + i}`,
    })),
  ];
}

// ─────────────────────────────────────────────
describe('AlphabeticScroller — basic rendering', () => {
  it('returns null when song count is 20 or fewer', () => {
    const { container } = render(
      <AlphabeticScroller
        songs={makeSongs(20)}
        sortField="artist"
        topVisibleIndex={0}
        onScrollToIndex={vi.fn()}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders the nav element when song count exceeds 20', () => {
    render(
      <AlphabeticScroller
        songs={makeSongs(25)}
        sortField="artist"
        topVisibleIndex={0}
        onScrollToIndex={vi.fn()}
      />,
    );
    expect(screen.getByRole('navigation')).toBeInTheDocument();
  });
});

// ─────────────────────────────────────────────
describe('AlphabeticScroller — letter button clicks (fine pointer)', () => {
  it('calls onScrollToIndex with index 0 when clicking the active letter button', async () => {
    const user = userEvent.setup();
    const onScrollToIndex = vi.fn();

    render(
      <AlphabeticScroller
        songs={makeSongs(25)}
        sortField="artist"
        topVisibleIndex={0}
        onScrollToIndex={onScrollToIndex}
      />,
    );

    // All songs start with 'A', so the A button is enabled
    mockNavRect();
    const aButton = screen.getByRole('button', { name: 'Go to A' });
    await user.click(aButton);

    expect(onScrollToIndex).toHaveBeenCalledTimes(1);
    expect(onScrollToIndex).toHaveBeenCalledWith(0);
  });

  it('marks letters with no matching songs as disabled and not keyboard-focusable', () => {
    render(
      <AlphabeticScroller
        songs={makeSongs(25)}
        sortField="artist"
        topVisibleIndex={0}
        onScrollToIndex={vi.fn()}
      />,
    );

    const zButton = screen.getByRole('button', { name: 'Go to Z' });
    expect(zButton).toBeDisabled();
    expect(zButton).toHaveAttribute('tabindex', '-1');
  });
});

// ─────────────────────────────────────────────
describe('AlphabeticScroller — active letter indicator', () => {
  it('marks the A button active when topVisibleIndex is 0', () => {
    render(
      <AlphabeticScroller
        songs={makeSongsAB()}
        sortField="artist"
        topVisibleIndex={0}
        onScrollToIndex={vi.fn()}
      />,
    );

    const aButton = screen.getByRole('button', { name: 'Go to A' });
    expect(aButton).toHaveClass(/letterActive/);
  });

  it('marks the B button active when topVisibleIndex enters the B group', () => {
    render(
      <AlphabeticScroller
        songs={makeSongsAB()}
        sortField="artist"
        topVisibleIndex={10}
        onScrollToIndex={vi.fn()}
      />,
    );

    const bButton = screen.getByRole('button', { name: 'Go to B' });
    expect(bButton).toHaveClass(/letterActive/);
  });

  it('updates the active letter when topVisibleIndex changes', () => {
    const { rerender } = render(
      <AlphabeticScroller
        songs={makeSongsAB()}
        sortField="artist"
        topVisibleIndex={0}
        onScrollToIndex={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Go to A' })).toHaveClass(/letterActive/);

    rerender(
      <AlphabeticScroller
        songs={makeSongsAB()}
        sortField="artist"
        topVisibleIndex={10}
        onScrollToIndex={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Go to B' })).toHaveClass(/letterActive/);
    expect(screen.getByRole('button', { name: 'Go to A' })).not.toHaveClass(/letterActive/);
  });
});

// ─────────────────────────────────────────────
describe('AlphabeticScroller — keyboard navigation (track mode)', () => {
  beforeEach(() => {
    setPointerCoarse(true);
    // Provide a tall nav so track mode activates (navHeight / 44 < 27 letters)
    stubResizeObserver(600);
  });

  it('ArrowDown from A navigates to the B group', async () => {
    const user = userEvent.setup();
    const onScrollToIndex = vi.fn();

    render(
      <AlphabeticScroller
        songs={makeSongsAB()}
        sortField="artist"
        topVisibleIndex={0}
        onScrollToIndex={onScrollToIndex}
      />,
    );

    const slider = screen.getByRole('slider');
    slider.focus();
    await user.keyboard('{ArrowDown}');

    // A is ALL_LETTERS[1], B is ALL_LETTERS[2].
    // ArrowDown from A (index 1) → B (index 2). B is available at song index 10.
    expect(onScrollToIndex).toHaveBeenCalledWith(10);
  });

  it('ArrowUp from B navigates back to the A group', async () => {
    const user = userEvent.setup();
    const onScrollToIndex = vi.fn();

    render(
      <AlphabeticScroller
        songs={makeSongsAB()}
        sortField="artist"
        topVisibleIndex={10}
        onScrollToIndex={onScrollToIndex}
      />,
    );

    const slider = screen.getByRole('slider');
    slider.focus();
    await user.keyboard('{ArrowUp}');

    // ArrowUp from B (index 2) → A (index 1). A starts at song index 0.
    expect(onScrollToIndex).toHaveBeenCalledWith(0);
  });
});

describe('AlphabeticScroller — slider semantics (track mode)', () => {
  beforeEach(() => {
    setPointerCoarse(true);
    stubResizeObserver(600);
  });

  const renderTrack = (topVisibleIndex = 0, onScrollToIndex = vi.fn()) =>
    render(
      <AlphabeticScroller
        songs={makeSongsAB()}
        sortField="artist"
        topVisibleIndex={topVisibleIndex}
        onScrollToIndex={onScrollToIndex}
      />,
    );

  const getLiveRegion = (container: HTMLElement) =>
    container.querySelector('[aria-live]') as HTMLElement;

  it('exposes one focusable vertical slider and no focusable navigation landmark', () => {
    renderTrack();
    const slider = screen.getByRole('slider');

    expect(slider).toHaveAttribute('tabindex', '0');
    expect(slider).toHaveAttribute('aria-orientation', 'vertical');
    expect(screen.getByRole('navigation')).not.toHaveAttribute('tabindex');
  });

  it('reports the position among the letters that have songs', () => {
    const { rerender } = renderTrack(0);
    const slider = screen.getByRole('slider');

    expect(slider).toHaveAttribute('aria-valuemin', '0');
    expect(slider).toHaveAttribute('aria-valuemax', '1');
    expect(slider).toHaveAttribute('aria-valuenow', '0');
    expect(slider).toHaveAttribute('aria-valuetext', 'Section: A');

    rerender(
      <AlphabeticScroller
        songs={makeSongsAB()}
        sortField="artist"
        topVisibleIndex={10}
        onScrollToIndex={vi.fn()}
      />,
    );

    expect(slider).toHaveAttribute('aria-valuenow', '1');
    expect(slider).toHaveAttribute('aria-valuetext', 'Section: B');
  });

  it('jumps to the first and last letter with Home and End', async () => {
    const user = userEvent.setup();
    const onScrollToIndex = vi.fn();
    renderTrack(10, onScrollToIndex);
    screen.getByRole('slider').focus();

    await user.keyboard('{Home}');
    expect(onScrollToIndex).toHaveBeenLastCalledWith(0);

    await user.keyboard('{End}');
    expect(onScrollToIndex).toHaveBeenLastCalledWith(10);
  });

  it('steps over letters that have no songs', async () => {
    const user = userEvent.setup();
    const onScrollToIndex = vi.fn();
    const songs: Song[] = [
      ...makeSongsAB().slice(0, 10),
      ...Array.from({ length: 12 }, (_, i) => ({
        id: `z${i}`,
        artist: `Zeta ${i}`,
        title: `Song z${i}`,
      })),
    ];
    render(
      <AlphabeticScroller
        songs={songs}
        sortField="artist"
        topVisibleIndex={0}
        onScrollToIndex={onScrollToIndex}
      />,
    );
    screen.getByRole('slider').focus();

    await user.keyboard('{ArrowDown}');

    expect(onScrollToIndex).toHaveBeenCalledWith(10);
  });

  it('does not announce a section when only the scroll position changes', () => {
    const { container, rerender } = renderTrack(0);
    expect(getLiveRegion(container)).toBeEmptyDOMElement();

    rerender(
      <AlphabeticScroller
        songs={makeSongsAB()}
        sortField="artist"
        topVisibleIndex={10}
        onScrollToIndex={vi.fn()}
      />,
    );

    expect(getLiveRegion(container)).toBeEmptyDOMElement();
    expect(getLiveRegion(container)).toHaveAttribute('aria-live', 'polite');
  });

  it('announces the section after a keyboard jump', async () => {
    const user = userEvent.setup();
    const { container } = renderTrack(0);
    screen.getByRole('slider').focus();

    await user.keyboard('{ArrowDown}');

    expect(getLiveRegion(container)).toHaveTextContent('Section: B');
  });

  it('announces the section after a pointer press on the track', () => {
    const { container } = renderTrack(0);
    const nav = mockNavRect();

    fireEvent.pointerDown(nav, { pointerId: 1, clientY: letterY(2), buttons: 1 });

    expect(getLiveRegion(container)).toHaveTextContent('Section: B');
  });
});

describe('AlphabeticScroller — letter mode semantics', () => {
  const renderLetters = () =>
    render(
      <AlphabeticScroller
        songs={makeSongsAB()}
        sortField="artist"
        topVisibleIndex={0}
        onScrollToIndex={vi.fn()}
      />,
    );

  it('has no slider and no tab stop on the navigation landmark', () => {
    renderLetters();

    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(screen.getByRole('navigation')).not.toHaveAttribute('tabindex');
  });

  it('announces the section after a keyboard activation of a letter button', () => {
    const { container } = renderLetters();
    const liveRegion = container.querySelector('[aria-live]') as HTMLElement;
    expect(liveRegion).toBeEmptyDOMElement();

    fireEvent.click(screen.getByRole('button', { name: 'Go to B' }), { detail: 0 });

    expect(liveRegion).toHaveTextContent('Section: B');
  });
});

// ─────────────────────────────────────────────
describe('AlphabeticScroller — Polish initials', () => {
  const polishArtists = ['Łukasz', 'Śmiały', 'Żółw', 'Ćma', 'Ósemka', 'Ąkacja', 'Ęga', 'Ńuta'];
  const songs: Song[] = [
    ...polishArtists.map((artist, i) => ({ id: `p${i}`, artist, title: `Piosenka ${i}` })),
    ...Array.from({ length: 15 }, (_, i) => ({
      id: `b${i}`,
      artist: `Bravo ${i}`,
      title: `Song ${i}`,
    })),
  ];

  it.each([
    ['Ł', 'L', 0],
    ['Ś', 'S', 1],
    ['Ż', 'Z', 2],
    ['Ć', 'C', 3],
    ['Ó', 'O', 4],
    ['Ą', 'A', 5],
    ['Ę', 'E', 6],
    ['Ń', 'N', 7],
  ])('puts a song that starts with %s into the %s bucket', (_initial, letter, index) => {
    const onScrollToIndex = vi.fn();
    render(
      <AlphabeticScroller
        songs={songs}
        sortField="artist"
        topVisibleIndex={0}
        onScrollToIndex={onScrollToIndex}
      />,
    );

    const button = screen.getByRole('button', { name: `Go to ${letter}` });
    expect(button).toBeEnabled();

    fireEvent.click(button);
    expect(onScrollToIndex).toHaveBeenCalledWith(index);
  });

  it('does not put Polish initials into the # bucket', () => {
    render(
      <AlphabeticScroller
        songs={songs}
        sortField="artist"
        topVisibleIndex={0}
        onScrollToIndex={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Go to #' })).toBeDisabled();
  });

  it('uses the title when the sort field is title', () => {
    const onScrollToIndex = vi.fn();
    render(
      <AlphabeticScroller
        songs={songs}
        sortField="title"
        topVisibleIndex={0}
        onScrollToIndex={onScrollToIndex}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Go to P' }));
    expect(onScrollToIndex).toHaveBeenCalledWith(0);
  });
});

// ─────────────────────────────────────────────
describe('AlphabeticScroller — pointer and keyboard activation', () => {
  it('calls onScrollToIndex once for a pointer press on a letter button', () => {
    const onScrollToIndex = vi.fn();
    render(
      <AlphabeticScroller
        songs={makeSongsAB()}
        sortField="artist"
        topVisibleIndex={0}
        onScrollToIndex={onScrollToIndex}
      />,
    );
    mockNavRect();

    const bButton = screen.getByRole('button', { name: 'Go to B' });
    fireEvent.pointerDown(bButton, { pointerId: 1, clientY: letterY(2), buttons: 1 });
    fireEvent.pointerUp(bButton, { pointerId: 1, clientY: letterY(2) });
    fireEvent.click(bButton, { detail: 1 });

    expect(onScrollToIndex).toHaveBeenCalledTimes(1);
    expect(onScrollToIndex).toHaveBeenCalledWith(10);
  });

  it('still calls onScrollToIndex once for a keyboard activation', () => {
    const onScrollToIndex = vi.fn();
    render(
      <AlphabeticScroller
        songs={makeSongsAB()}
        sortField="artist"
        topVisibleIndex={0}
        onScrollToIndex={onScrollToIndex}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Go to B' }), { detail: 0 });

    expect(onScrollToIndex).toHaveBeenCalledTimes(1);
    expect(onScrollToIndex).toHaveBeenCalledWith(10);
  });
});

// ─────────────────────────────────────────────
describe('AlphabeticScroller — ResizeObserver lifecycle', () => {
  it('observes the nav again after the list shrinks to 20 songs and grows again', () => {
    let observeCount = 0;
    stubResizeObserver(0);
    const BaseObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class extends BaseObserver {
      observe(target: Element) {
        observeCount += 1;
        super.observe(target);
      }
    } as unknown as typeof ResizeObserver;

    const props = { sortField: 'artist' as const, topVisibleIndex: 0, onScrollToIndex: vi.fn() };
    const { rerender } = render(<AlphabeticScroller songs={makeSongs(25)} {...props} />);
    expect(observeCount).toBe(1);

    rerender(<AlphabeticScroller songs={makeSongs(20)} {...props} />);
    rerender(<AlphabeticScroller songs={makeSongs(25)} {...props} />);

    expect(observeCount).toBe(2);
  });

  it('applies the nav height after the list grows from 20 songs', () => {
    setPointerCoarse(true);
    stubResizeObserver(600);
    const props = { sortField: 'artist' as const, topVisibleIndex: 0, onScrollToIndex: vi.fn() };

    const { rerender } = render(<AlphabeticScroller songs={makeSongs(10)} {...props} />);
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();

    rerender(<AlphabeticScroller songs={makeSongs(25)} {...props} />);

    // Track mode shows no letter buttons. It needs the measured nav height.
    expect(screen.getByRole('navigation')).toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});

// ─────────────────────────────────────────────
describe('AlphabeticScroller — pointer cancel and pointer capture', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const renderAB = () =>
    render(
      <AlphabeticScroller
        songs={makeSongsAB()}
        sortField="artist"
        topVisibleIndex={0}
        onScrollToIndex={vi.fn()}
      />,
    );

  const getBadge = (container: HTMLElement) => container.querySelector('[class*="dragBadge"]');

  it('resets the drag state on pointer cancel', () => {
    vi.useFakeTimers();
    const { container } = renderAB();
    const nav = mockNavRect();

    fireEvent.pointerDown(nav, { pointerId: 1, clientY: letterY(2), buttons: 1 });
    expect(getBadge(container)).toHaveTextContent('B');

    fireEvent.pointerCancel(nav, { pointerId: 1 });
    // The drag letter is gone. The badge shows the active letter until it hides.
    expect(getBadge(container)).toHaveTextContent('A');

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(getBadge(container)).toBeNull();
  });

  it('does not move the list when the pointer moves without a pressed button', () => {
    const onScrollToIndex = vi.fn();
    render(
      <AlphabeticScroller
        songs={makeSongsAB()}
        sortField="artist"
        topVisibleIndex={0}
        onScrollToIndex={onScrollToIndex}
      />,
    );
    const nav = mockNavRect();

    fireEvent.pointerMove(nav, { pointerId: 1, clientY: letterY(2), buttons: 0 });

    expect(onScrollToIndex).not.toHaveBeenCalled();
  });

  it('releases the pointer capture only when the nav holds it', () => {
    renderAB();
    const nav = mockNavRect();
    const hasPointerCapture = vi.fn(() => false);
    const releasePointerCapture = vi.fn();
    nav.hasPointerCapture = hasPointerCapture;
    nav.releasePointerCapture = releasePointerCapture;

    fireEvent.pointerDown(nav, { pointerId: 7, clientY: letterY(2), buttons: 1 });
    fireEvent.pointerUp(nav, { pointerId: 7 });
    expect(releasePointerCapture).not.toHaveBeenCalled();

    hasPointerCapture.mockReturnValue(true);
    fireEvent.pointerDown(nav, { pointerId: 7, clientY: letterY(2), buttons: 1 });
    fireEvent.pointerUp(nav, { pointerId: 7 });
    expect(releasePointerCapture).toHaveBeenCalledTimes(1);
    expect(releasePointerCapture).toHaveBeenCalledWith(7);
  });

  it('releases the pointer capture on pointer cancel when the nav holds it', () => {
    renderAB();
    const nav = mockNavRect();
    const releasePointerCapture = vi.fn();
    nav.hasPointerCapture = () => true;
    nav.releasePointerCapture = releasePointerCapture;

    fireEvent.pointerDown(nav, { pointerId: 3, clientY: letterY(2), buttons: 1 });
    fireEvent.pointerCancel(nav, { pointerId: 3 });

    expect(releasePointerCapture).toHaveBeenCalledWith(3);
  });
});
