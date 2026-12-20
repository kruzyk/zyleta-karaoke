import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const configcat = vi.hoisted(() => {
  const dispose = vi.fn();
  const getValueAsync = vi.fn(async (_key: string, fallback: boolean) => fallback);
  const getClient = vi.fn(() => ({ getValueAsync, dispose }));
  return { dispose, getValueAsync, getClient };
});

vi.mock('configcat-js', () => ({
  PollingMode: { AutoPoll: 1 },
  getClient: configcat.getClient,
}));

import { useFeatureFlags, type FeatureFlags } from '../useFeatureFlags';

function renderFirstFlags() {
  const renders: FeatureFlags[] = [];
  const view = renderHook(() => {
    const flags = useFeatureFlags();
    renders.push(flags);
    return flags;
  });
  return { ...view, firstRender: renders[0] };
}

describe('useFeatureFlags', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_CONFIGCAT_SDK_KEY', '');
    vi.stubEnv('VITE_FF_DECADES', '');
    vi.stubEnv('VITE_FF_INTERNATIONAL', '');
    vi.stubEnv('VITE_FF_WISHLIST', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('is not loading on the first render when no SDK key exists', () => {
    const { firstRender } = renderFirstFlags();

    expect(firstRender).toEqual({
      decades: true,
      international: true,
      wishlist: true,
      isLoading: false,
    });
    expect(configcat.getClient).not.toHaveBeenCalled();
  });

  it('is not loading on the first render when env overrides resolve all flags', () => {
    vi.stubEnv('VITE_CONFIGCAT_SDK_KEY', 'test-key');
    vi.stubEnv('VITE_FF_DECADES', 'false');
    vi.stubEnv('VITE_FF_INTERNATIONAL', '0');
    vi.stubEnv('VITE_FF_WISHLIST', 'true');

    const { firstRender } = renderFirstFlags();

    expect(firstRender).toEqual({
      decades: false,
      international: false,
      wishlist: true,
      isLoading: false,
    });
    expect(configcat.getClient).not.toHaveBeenCalled();
  });

  it('keeps the loading state until ConfigCat answers, then uses its values', async () => {
    vi.stubEnv('VITE_CONFIGCAT_SDK_KEY', 'test-key');
    configcat.getValueAsync.mockImplementation(async (key: string) => key !== 'decadesFilter');

    const { result } = renderHook(() => useFeatureFlags());

    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current).toMatchObject({ decades: false, international: true, wishlist: true });
  });

  it('disposes the ConfigCat client on unmount', async () => {
    vi.stubEnv('VITE_CONFIGCAT_SDK_KEY', 'test-key');

    const { result, unmount } = renderHook(() => useFeatureFlags());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(configcat.dispose).not.toHaveBeenCalled();

    unmount();

    expect(configcat.dispose).toHaveBeenCalledTimes(1);
  });

  it('does not create a ConfigCat client when the hook unmounts before the SDK loads', async () => {
    vi.stubEnv('VITE_CONFIGCAT_SDK_KEY', 'test-key');

    const { unmount } = renderHook(() => useFeatureFlags());
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(configcat.getClient).not.toHaveBeenCalled();
    expect(configcat.dispose).not.toHaveBeenCalled();
  });
});
