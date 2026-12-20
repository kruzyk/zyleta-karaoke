import { act, fireEvent, render, screen, within } from '@testing-library/react';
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

function stubReducedMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduce && query === '(prefers-reduced-motion: reduce)',
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

// Browsers refuse to focus an element inside an inert subtree and blur any
// focused element as soon as an ancestor becomes inert. Emulate both rules.
function emulateInertFocusRules() {
  const originalFocus = HTMLElement.prototype.focus;
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (
    this: HTMLElement,
    options?: FocusOptions,
  ) {
    if (this.closest('[inert]')) return;
    originalFocus.call(this, options);
  });

  const blurIfInside = (el: Element) => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && el.contains(active)) {
      active.blur();
    }
  };

  const originalSetAttribute = Element.prototype.setAttribute;
  vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (
    this: Element,
    name: string,
    value: string,
  ) {
    originalSetAttribute.call(this, name, value);
    if (name.toLowerCase() === 'inert') blurIfInside(this);
  });

  const inertDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'inert');
  if (inertDescriptor?.set) {
    const originalSet = inertDescriptor.set;
    vi.spyOn(HTMLElement.prototype, 'inert', 'set').mockImplementation(function (
      this: HTMLElement,
      value: boolean,
    ) {
      originalSet.call(this, value);
      if (value) blurIfInside(this);
    });
  }
}

describe('App — wishlist dialog is modal', () => {
  beforeEach(() => {
    localStorage.setItem(WISHLIST_KEY, JSON.stringify(['s1', 's2']));
    mockSongsState();
    emulateInertFocusRules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('makes the page behind the dialog inert while the dialog is open', async () => {
    stubReducedMotion(true);
    const { container } = render(<App />);
    const page = container.firstElementChild as HTMLElement;
    expect(page).not.toHaveAttribute('inert');

    await userEvent.setup().click(screen.getByRole('button', { name: /Open wishlist/ }));

    const dialog = screen.getByRole('dialog');
    expect(page).toHaveAttribute('inert');
    expect(page.contains(dialog)).toBe(false);
    expect(within(dialog).getByRole('button', { name: 'Close list' })).toHaveFocus();
  });

  it('returns focus to the button even when inert blurs it before the panel effect runs', async () => {
    stubReducedMotion(true);
    const user = userEvent.setup();
    render(<App />);
    const fab = screen.getByRole('button', { name: /Open wishlist/ });
    fab.focus();
    expect(fab).toHaveFocus();

    await user.click(fab);
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(fab).toHaveFocus();
  });

  it('clears inert and returns focus to the button after a reduced-motion close', async () => {
    stubReducedMotion(true);
    const user = userEvent.setup();
    const { container } = render(<App />);
    const page = container.firstElementChild as HTMLElement;
    const fab = screen.getByRole('button', { name: /Open wishlist/ });
    await user.click(fab);

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(page).not.toHaveAttribute('inert');
    expect(screen.getByRole('button', { name: /Open wishlist/ })).toHaveFocus();
  });

  it('clears inert and returns focus to the button after the closing animation', async () => {
    stubReducedMotion(false);
    const user = userEvent.setup();
    const { container } = render(<App />);
    const page = container.firstElementChild as HTMLElement;
    await user.click(screen.getByRole('button', { name: /Open wishlist/ }));

    await user.click(screen.getByRole('button', { name: 'Close list' }));
    fireEvent.animationEnd(screen.getByRole('dialog'));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(page).not.toHaveAttribute('inert');
    expect(screen.getByRole('button', { name: /Open wishlist/ })).toHaveFocus();
  });
});
