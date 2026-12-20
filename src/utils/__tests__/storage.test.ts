import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTheme } from '@/hooks/useTheme';
import { safeGetItem, safeRemoveItem, safeSetItem } from '../storage';

const originalDescriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');

function blockStorageAccess(errorName: string) {
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    get() {
      throw new DOMException('Storage is blocked.', errorName);
    },
  });
}

function stubStorageMethods(errorName: string) {
  const fail = () => {
    throw new DOMException('Storage call failed.', errorName);
  };
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: fail, setItem: fail, removeItem: fail },
  });
}

function restoreStorage() {
  if (originalDescriptor) {
    Object.defineProperty(window, 'localStorage', originalDescriptor);
  }
}

beforeEach(() => {
  restoreStorage();
  window.localStorage.clear();
});

afterEach(() => {
  restoreStorage();
  vi.resetModules();
  vi.unstubAllGlobals();
});

describe('storage helpers — working storage', () => {
  it('reads, writes, and removes values', () => {
    expect(safeGetItem('key')).toBeNull();
    expect(safeSetItem('key', 'value')).toBe(true);
    expect(safeGetItem('key')).toBe('value');
    expect(safeRemoveItem('key')).toBe(true);
    expect(safeGetItem('key')).toBeNull();
  });
});

describe('storage helpers — restricted storage', () => {
  it.each(['SecurityError', 'QuotaExceededError'])(
    'does not throw when the storage getter fails with %s',
    (errorName) => {
      blockStorageAccess(errorName);

      expect(safeGetItem('key')).toBeNull();
      expect(safeSetItem('key', 'value')).toBe(false);
      expect(safeRemoveItem('key')).toBe(false);
    },
  );

  it.each(['SecurityError', 'QuotaExceededError'])(
    'does not throw when a storage call fails with %s',
    (errorName) => {
      stubStorageMethods(errorName);

      expect(safeGetItem('key')).toBeNull();
      expect(safeSetItem('key', 'value')).toBe(false);
      expect(safeRemoveItem('key')).toBe(false);
    },
  );

  it('does not throw when storage is missing', () => {
    Object.defineProperty(window, 'localStorage', { configurable: true, value: undefined });

    expect(safeGetItem('key')).toBeNull();
    expect(safeSetItem('key', 'value')).toBe(false);
    expect(safeRemoveItem('key')).toBe(false);
  });
});

describe('startup with restricted storage', () => {
  it('initializes i18n with the default language', async () => {
    blockStorageAccess('SecurityError');

    const { default: i18n } = await import('@/i18n/i18n');

    expect(i18n.language).toBe('en');
    await expect(i18n.changeLanguage('pl')).resolves.toBeDefined();
    expect(document.documentElement.lang).toBe('pl');
  });

  it('initializes the theme from the system preference', async () => {
    blockStorageAccess('SecurityError');
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-color-scheme: light)',
    }));
    const { result } = renderHook(() => useTheme());

    expect(result.current.theme).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });
});
