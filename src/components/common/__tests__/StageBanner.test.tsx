import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import App from '@/App';
import { StageBanner } from '../StageBanner';

let currentLanguage = 'en';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: {
      language: currentLanguage,
      changeLanguage: vi.fn(),
    },
  }),
}));

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const RUN_URL = 'https://github.com/kruzyk/zyleta-karaoke/actions/runs/50663525762';

function stubBuildEnv(number: string, sha = '3a7dc5b', url = RUN_URL) {
  vi.stubEnv('VITE_STAGE_BUILD_NUMBER', number);
  vi.stubEnv('VITE_STAGE_BUILD_SHA', sha);
  vi.stubEnv('VITE_STAGE_BUILD_URL', url);
}

describe('StageBanner', () => {
  it('renders the English local build label without a link when build variables are absent', () => {
    currentLanguage = 'en';
    render(<StageBanner />);
    const banner = screen.getByRole('status');
    expect(banner).toBeInTheDocument();
    expect(banner).toHaveTextContent('STAGE — Test build (local)');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('renders the Polish local build label when language starts with pl', () => {
    currentLanguage = 'pl-PL';
    render(<StageBanner />);
    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent('STAGE — Wersja testowa (lokalna)');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows the build number as a link to the run, and the SHA', () => {
    currentLanguage = 'en';
    stubBuildEnv('2.1');
    render(<StageBanner />);
    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent('STAGE — Test build · build 2.1 · 3a7dc5b');
    expect(banner).not.toHaveTextContent('local');
    const link = screen.getByRole('link', {
      name: 'Open GitHub Actions run for build 2.1 (opens in new tab)',
    });
    expect(link).toHaveTextContent('2.1');
    expect(link).toHaveAttribute('href', RUN_URL);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('shows a new attempt number for the same commit', () => {
    currentLanguage = 'en';
    stubBuildEnv('2.2');
    render(<StageBanner />);
    expect(screen.getByRole('status')).toHaveTextContent('build 2.2 · 3a7dc5b');
    expect(screen.getByRole('link', { name: /build 2\.2/ })).toHaveAttribute('href', RUN_URL);
  });

  it('renders the Polish build label with the link', () => {
    currentLanguage = 'pl';
    stubBuildEnv('2.1');
    render(<StageBanner />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'STAGE — Wersja testowa · kompilacja 2.1 · 3a7dc5b',
    );
    expect(
      screen.getByRole('link', {
        name: 'Otwórz przebieg GitHub Actions dla kompilacji 2.1 (otwiera w nowej karcie)',
      }),
    ).toHaveAttribute('href', RUN_URL);
  });

  it('does not link a URL that does not use https', () => {
    currentLanguage = 'en';
    stubBuildEnv('2.1', '3a7dc5b', 'javascript:alert(1)');
    render(<StageBanner />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('build 2.1 · 3a7dc5b');
  });

  it('shows the local label when only some build variables exist', () => {
    currentLanguage = 'en';
    vi.stubEnv('VITE_STAGE_BUILD_NUMBER', '2.1');
    render(<StageBanner />);
    expect(screen.getByRole('status')).toHaveTextContent('STAGE — Test build (local)');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('App stage banner visibility', () => {
  it('renders StageBanner when VITE_APP_ENV is stage', async () => {
    currentLanguage = 'en';
    localStorage.setItem('zyleta-theme', 'dark');
    vi.stubEnv('VITE_APP_ENV', 'stage');

    render(<App />);

    const banner = screen.getByText('STAGE — Test build (local)');
    expect(banner).toBeInTheDocument();
    expect(banner).toHaveAttribute('role', 'status');
    await waitFor(() => {
      expect(screen.queryByRole('status', { busy: true })).not.toBeInTheDocument();
    });
  });

  it('omits StageBanner when VITE_APP_ENV is unset', async () => {
    currentLanguage = 'en';
    localStorage.setItem('zyleta-theme', 'dark');
    vi.unstubAllEnvs();
    expect(import.meta.env.VITE_APP_ENV).toBeUndefined();

    render(<App />);

    await waitFor(() => {
      expect(screen.queryByRole('status', { busy: true })).not.toBeInTheDocument();
    });
    expect(screen.queryByText(/STAGE/)).not.toBeInTheDocument();
  });

  it('omits StageBanner and the build identifier on production even with build variables', async () => {
    currentLanguage = 'en';
    localStorage.setItem('zyleta-theme', 'dark');
    vi.unstubAllEnvs();
    stubBuildEnv('2.1');
    expect(import.meta.env.VITE_APP_ENV).toBeUndefined();

    render(<App />);

    await waitFor(() => {
      expect(screen.queryByRole('status', { busy: true })).not.toBeInTheDocument();
    });
    expect(screen.queryByText(/STAGE/)).not.toBeInTheDocument();
    expect(screen.queryByText(/3a7dc5b/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /build 2\.1/ })).not.toBeInTheDocument();
  });
});
