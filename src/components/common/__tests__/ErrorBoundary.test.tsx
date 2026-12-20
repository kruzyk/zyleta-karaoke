import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App';
import { useSongs } from '@/hooks/useSongs';
import i18n from '@/i18n/i18n';
import en from '@/i18n/en.json';
import pl from '@/i18n/pl.json';
import { ErrorBoundary } from '../ErrorBoundary';

vi.mock('@/hooks/useSongs');
vi.mock('@/hooks/useFeatureFlags', () => ({
  useFeatureFlags: () => ({ decades: true, international: true, wishlist: true, isLoading: false }),
}));

const messages = { en, pl };

function Bomb(): never {
  throw new Error('boom');
}

function mockSongsState(overrides: Partial<ReturnType<typeof useSongs>> = {}) {
  vi.mocked(useSongs).mockReturnValue({
    songs: [],
    allSongs: [],
    isLoading: false,
    error: null,
    totalCount: 0,
    sortField: 'artist',
    setSortField: vi.fn(),
    retry: vi.fn(),
    ...overrides,
  });
}

beforeEach(() => {
  localStorage.setItem('zyleta-theme', 'dark');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  await act(() => i18n.changeLanguage('en'));
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ErrorBoundary', () => {
  it('renders its children when nothing throws', () => {
    render(
      <ErrorBoundary>
        <p>safe content</p>
      </ErrorBoundary>,
    );

    expect(screen.getByText('safe content')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each(['en', 'pl'] as const)('renders a %s fallback with a reload button', async (lng) => {
    await act(() => i18n.changeLanguage(lng));

    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(messages[lng].error.title);
    expect(alert).toHaveTextContent(messages[lng].error.description);
    expect(screen.getByRole('button', { name: messages[lng].error.reload })).toBeInTheDocument();
  });

  it('reloads the page when the user clicks the reload button', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );

    await userEvent.setup().click(screen.getByRole('button', { name: en.error.reload }));

    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('App error states', () => {
  it.each(['en', 'pl'] as const)(
    'renders a %s load error with a retry button when songs fail to load',
    async (lng) => {
      await act(() => i18n.changeLanguage(lng));
      const retry = vi.fn();
      mockSongsState({ error: 'songs.loadError', retry });

      render(<App />);

      expect(screen.getByRole('alert')).toHaveTextContent(messages[lng].songs.loadError);
      await userEvent
        .setup()
        .click(screen.getByRole('button', { name: messages[lng].songs.retry }));
      expect(retry).toHaveBeenCalledTimes(1);
    },
  );

  it('shows the boundary fallback when a hook in the app throws', () => {
    vi.mocked(useSongs).mockImplementation(() => {
      throw new Error('boom');
    });

    render(<App />);

    expect(screen.getByRole('alert')).toHaveTextContent(en.error.title);
    expect(screen.getByRole('button', { name: en.error.reload })).toBeInTheDocument();
  });
});
