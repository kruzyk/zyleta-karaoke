import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StageBanner } from '../StageBanner';

let currentLanguage = 'en';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: currentLanguage },
  }),
}));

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
