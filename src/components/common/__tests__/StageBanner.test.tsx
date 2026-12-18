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

describe('StageBanner', () => {
  it('renders English stage text inside an accessible status region', () => {
    currentLanguage = 'en';
    render(<StageBanner />);
    const banner = screen.getByRole('status');
    expect(banner).toBeInTheDocument();
    expect(banner).toHaveTextContent('STAGE — Test build');
  });

  it('renders Polish stage text when language starts with pl', () => {
    currentLanguage = 'pl-PL';
    render(<StageBanner />);
    expect(screen.getByRole('status')).toHaveTextContent('STAGE — Wersja testowa');
  });
});

describe('App stage banner visibility', () => {
  it('renders StageBanner when VITE_APP_ENV is stage', async () => {
    currentLanguage = 'en';
    localStorage.setItem('zyleta-theme', 'dark');
    vi.stubEnv('VITE_APP_ENV', 'stage');

    render(<App />);

    const banner = screen.getByText('STAGE — Test build');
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
});
