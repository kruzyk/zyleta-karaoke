/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ComponentProps } from 'react';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n/i18n';
import { FilterChips } from '@/components/FilterChips/FilterChips';
import { Header } from '@/components/Header/Header';
import { SearchBar } from '@/components/SearchBar/SearchBar';
import { Spinner } from '@/components/common/Spinner';
import { WishlistFAB } from '@/components/Wishlist/WishlistFAB';
import type { FeatureFlags } from '@/hooks/useFeatureFlags';

beforeEach(async () => {
  await act(() => i18n.changeLanguage('en'));
});

// Vitest returns an empty string for CSS imports, so the tests read the files from disk.
function readStyle(name: string): string {
  return readFileSync(resolve(process.cwd(), 'src/styles', name), 'utf8');
}

const themesCss = readStyle('themes.css');
const globalCss = readStyle('global.css');

// ── Color contrast ─────────────────────────────────────────────────────────
function readTokens(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  const block = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  return Object.fromEntries(
    [...block.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((match) => [match[1], match[2]]),
  );
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: string, background: string): number {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

const AA_TEXT = 4.5;
const SURFACES = ['--bg-primary', '--bg-surface', '--bg-surface-hover'];
const TEXT_ON_SURFACE = [
  '--text-primary',
  '--text-secondary',
  '--text-muted',
  '--neon-primary',
  '--neon-secondary',
  '--danger-text',
];

describe.each([
  ['dark', readTokens(themesCss, ":root[data-theme='dark'] {")],
  ['light', readTokens(themesCss, ":root[data-theme='light'] {")],
])('theme contrast — %s', (_theme, tokens) => {
  it.each(SURFACES.flatMap((surface) => TEXT_ON_SURFACE.map((text) => [text, surface])))(
    'keeps %s readable on %s',
    (text, surface) => {
      expect(tokens[text], `${text} is missing`).toBeDefined();
      expect(contrast(tokens[text], tokens[surface])).toBeGreaterThanOrEqual(AA_TEXT);
    },
  );

  it.each([
    ['--on-neon-primary', '--neon-primary'],
    ['--on-neon-secondary', '--neon-secondary'],
  ])('keeps %s readable on %s', (text, background) => {
    expect(tokens[text], `${text} is missing`).toBeDefined();
    expect(contrast(tokens[text], tokens[background])).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it('keeps white text readable on the danger background', () => {
    expect(tokens['--danger-bg'], '--danger-bg is missing').toBeDefined();
    expect(contrast('#ffffff', tokens['--danger-bg'])).toBeGreaterThanOrEqual(AA_TEXT);
  });
});

describe('reduced motion styles', () => {
  const reducedMotionBlock = globalCss.slice(
    globalCss.indexOf('@media (prefers-reduced-motion: reduce)'),
  );

  it('turns off smooth scrolling for every element, including pseudo-elements', () => {
    expect(reducedMotionBlock).toMatch(/\*::before/);
    expect(reducedMotionBlock).toMatch(/\*::after/);
    expect(reducedMotionBlock).toMatch(/scroll-behavior:\s*auto\s*!important/);
  });

  it('shortens animations and transitions', () => {
    expect(reducedMotionBlock).toMatch(/animation-duration:\s*0\.01ms\s*!important/);
    expect(reducedMotionBlock).toMatch(/transition-duration:\s*0\.01ms\s*!important/);
  });
});

// ── FilterChips ────────────────────────────────────────────────────────────
describe('FilterChips', () => {
  const featureFlags: FeatureFlags = {
    decades: true,
    international: true,
    wishlist: true,
    isLoading: false,
  };

  function renderChips(props: Partial<ComponentProps<typeof FilterChips>> = {}) {
    const onMainChange = vi.fn();
    render(
      <FilterChips
        activeMain="all"
        activeDecade={null}
        activeCountry={null}
        availableCountries={['PL', 'EN']}
        availableDecades={['pre60s', '60s']}
        featureFlags={featureFlags}
        onMainChange={onMainChange}
        onDecadeChange={vi.fn()}
        onCountryChange={vi.fn()}
        {...props}
      />,
    );
    return { onMainChange };
  }

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('exposes the main chips as a group of toggle buttons', () => {
    renderChips({ activeMain: 'polish' });
    const group = screen.getByRole('group', { name: 'Categories' });

    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(within(group).getByRole('button', { name: 'Polish' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(group).getByRole('button', { name: 'All' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    within(group)
      .getAllByRole('button')
      .forEach((button) => expect(button).toHaveAttribute('type', 'button'));
  });

  it('exposes the country chips as a group of toggle buttons', () => {
    renderChips({ activeMain: 'international', activeCountry: 'PL' });

    const countries = screen.getByRole('group', { name: 'Filter by country' });

    expect(within(countries).getByRole('button', { name: /Poland/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(countries).getByRole('button', { name: /English/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('exposes the decade chips, including the pre-60s chip', () => {
    renderChips({ activeMain: 'decades', activeDecade: 'pre60s' });

    const decades = screen.getByRole('group', { name: 'Filter by decade' });

    expect(within(decades).getByRole('button', { name: 'Pre-60s' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(decades).getByRole('button', { name: '60s' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('moves focus with the arrow keys and wraps at both ends', async () => {
    const user = userEvent.setup();
    renderChips();
    screen.getByRole('button', { name: 'All' }).focus();

    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: 'International' })).toHaveFocus();

    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(screen.getByRole('button', { name: 'Decades' })).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: 'All' })).toHaveFocus();
  });

  it('moves focus to the first and last chip with Home and End', async () => {
    const user = userEvent.setup();
    renderChips();
    screen.getByRole('button', { name: 'Polish' }).focus();

    await user.keyboard('{End}');
    expect(screen.getByRole('button', { name: 'Decades' })).toHaveFocus();

    await user.keyboard('{Home}');
    expect(screen.getByRole('button', { name: 'All' })).toHaveFocus();
  });

  it('calls the change handler when the user presses a chip', async () => {
    const { onMainChange } = renderChips();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Polish' }));

    expect(onMainChange).toHaveBeenCalledWith('polish');
  });
});

// ── Header ─────────────────────────────────────────────────────────────────
describe('Header', () => {
  function renderHeader() {
    return render(<Header theme="dark" onToggleTheme={vi.fn()} />);
  }

  it('puts the logo link inside the only level-one heading', () => {
    renderHeader();

    const headings = screen.getAllByRole('heading', { level: 1 });

    expect(headings).toHaveLength(1);
    expect(within(headings[0]).getByRole('link', { name: 'Żyleta Karaoke' })).toBeInTheDocument();
  });

  it('hides the decorative logo graphic from assistive technology', () => {
    const { container } = renderHeader();
    const logo = container.querySelector('a svg') as SVGElement;

    expect(logo).toHaveAttribute('aria-hidden', 'true');
    expect(logo).not.toHaveAttribute('role');
    expect(logo.querySelector('title')).toBeNull();
  });

  it.each(['Facebook', 'Instagram'])('warns that the %s link opens a new tab', (network) => {
    renderHeader();

    const link = screen.getByRole('link', {
      name: `Żyleta Karaoke on ${network} (opens in new tab)`,
    });

    expect(link).toHaveAttribute('target', '_blank');
    expect(link).not.toHaveAttribute('aria-label');
  });

  it.each([
    ['Facebook', 'Żyleta Karaoke na Facebooku'],
    ['Instagram', 'Żyleta Karaoke na Instagramie'],
  ])('uses the approved Polish new-tab wording on the %s link', async (_network, label) => {
    await act(() => i18n.changeLanguage('pl'));
    renderHeader();

    const link = screen.getByRole('link', { name: `${label} (otwiera w nowej karcie)` });

    expect(link).toHaveAttribute('target', '_blank');
  });

  it('starts the language button name with its visible text', async () => {
    renderHeader();
    const button = screen.getByRole('button', { name: /^PL\b/ });

    expect(button).toHaveTextContent('PL');
    expect(button).toHaveAttribute('type', 'button');

    await userEvent.setup().click(button);

    expect(screen.getByRole('button', { name: /^EN\b/ })).toHaveTextContent('EN');
  });

  it('gives the theme button a button type', () => {
    renderHeader();

    expect(screen.getByRole('button', { name: 'Toggle theme' })).toHaveAttribute('type', 'button');
  });
});

// ── SearchBar ──────────────────────────────────────────────────────────────
describe('SearchBar', () => {
  it('uses a search input', () => {
    render(
      <SearchBar query="" onChange={vi.fn()} resultCount={0} totalCount={10} isSearching={false} />,
    );

    expect(screen.getByRole('searchbox')).toHaveAttribute('type', 'search');
  });

  it('clears the query and returns focus to the input', async () => {
    const onChange = vi.fn();
    render(
      <SearchBar
        query="abba"
        onChange={onChange}
        resultCount={1}
        totalCount={10}
        isSearching={true}
      />,
    );

    await userEvent.setup().click(screen.getByRole('button', { name: 'Clear search' }));

    expect(onChange).toHaveBeenCalledWith('');
    expect(screen.getByRole('searchbox')).toHaveFocus();
  });
});

// ── Spinner ────────────────────────────────────────────────────────────────
describe('Spinner', () => {
  it('announces a localized loading text', async () => {
    const { rerender } = render(<Spinner />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading...');

    await act(() => i18n.changeLanguage('pl'));
    rerender(<Spinner />);

    expect(screen.getByRole('status')).toHaveTextContent('Ładowanie...');
  });

  it('stays silent when another element announces the loading state', () => {
    const { container } = render(<Spinner announce={false} />);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    expect(container).not.toHaveTextContent('Loading');
  });
});

// ── WishlistFAB ────────────────────────────────────────────────────────────
describe('WishlistFAB', () => {
  function renderFab(isHidden?: boolean) {
    return render(
      <WishlistFAB
        count={2}
        position={{ x: 10, y: 10 }}
        onOpen={vi.fn()}
        onPositionChange={vi.fn()}
        isHidden={isHidden}
      />,
    );
  }

  it('hides the button visually while the panel covers it', () => {
    renderFab(true);

    expect(screen.getByRole('button', { hidden: true }).className).toMatch(/fabHidden/);
  });

  it('shows the button when it is not hidden', () => {
    renderFab();

    expect(screen.getByRole('button').className).not.toMatch(/fabHidden/);
  });
});
