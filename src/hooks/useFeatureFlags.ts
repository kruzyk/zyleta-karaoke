import { useState, useEffect } from 'react';
import type { IConfigCatClient } from 'configcat-js';
import config from '@/config';

/**
 * Feature flags hook with three-tier resolution:
 *
 * 1. Vite env vars (local dev override):
 *    VITE_FF_DECADES=true / VITE_FF_INTERNATIONAL=true
 *
 * 2. ConfigCat (production, managed via dashboard UI):
 *    Requires VITE_CONFIGCAT_SDK_KEY in .env or GitHub Actions secret.
 *    Flags: "decades" (boolean), "international" (boolean)
 *
 * 3. Fallback to config.ts values (if ConfigCat unavailable or SDK key missing)
 */

export interface FeatureFlags {
  decades: boolean;
  international: boolean;
  wishlist: boolean;
  isLoading: boolean;
}

/** Check if a Vite env var is explicitly set */
function envFlag(name: string): boolean | undefined {
  const val = import.meta.env[name];
  if (val === undefined || val === '') return undefined;
  return val === 'true' || val === '1';
}

function getLocalOverrides(): Partial<
  Pick<FeatureFlags, 'decades' | 'international' | 'wishlist'>
> {
  const overrides: Partial<Pick<FeatureFlags, 'decades' | 'international' | 'wishlist'>> = {};
  const decades = envFlag('VITE_FF_DECADES');
  const international = envFlag('VITE_FF_INTERNATIONAL');
  const wishlist = envFlag('VITE_FF_WISHLIST');
  if (decades !== undefined) overrides.decades = decades;
  if (international !== undefined) overrides.international = international;
  if (wishlist !== undefined) overrides.wishlist = wishlist;
  return overrides;
}

type FlagValues = Pick<FeatureFlags, 'decades' | 'international' | 'wishlist'>;

function getFallbackFlags(overrides: Partial<FlagValues>): FlagValues {
  return {
    decades: overrides.decades ?? config.features.decades,
    international: overrides.international ?? config.features.international,
    wishlist: overrides.wishlist ?? config.features.wishlist,
  };
}

// ConfigCat answers only when an SDK key exists and an env override does not cover every flag.
function needsConfigCat(): boolean {
  const overrides = getLocalOverrides();
  const allOverridden =
    overrides.decades !== undefined &&
    overrides.international !== undefined &&
    overrides.wishlist !== undefined;
  return Boolean(import.meta.env.VITE_CONFIGCAT_SDK_KEY) && !allOverridden;
}

function getInitialFlags(): FeatureFlags {
  return { ...getFallbackFlags(getLocalOverrides()), isLoading: needsConfigCat() };
}

export function useFeatureFlags(): FeatureFlags {
  const [flags, setFlags] = useState<FeatureFlags>(getInitialFlags);

  useEffect(() => {
    const sdkKey = import.meta.env.VITE_CONFIGCAT_SDK_KEY;
    if (!sdkKey || !needsConfigCat()) return;

    let cancelled = false;
    let client: IConfigCatClient | undefined;

    async function loadFlags(key: string) {
      const localOverrides = getLocalOverrides();
      const fallback = getFallbackFlags(localOverrides);

      try {
        const configcat = await import('configcat-js');
        if (cancelled) return;

        client = configcat.getClient(key, configcat.PollingMode.AutoPoll, {
          pollIntervalSeconds: 300, // 5 min refresh
        });

        const [decadesVal, internationalVal, wishlistVal] = await Promise.all([
          client.getValueAsync('decadesFilter', config.features.decades),
          client.getValueAsync('international', config.features.international),
          client.getValueAsync('wishlist', config.features.wishlist),
        ]);

        if (!cancelled) {
          setFlags({
            decades: localOverrides.decades ?? decadesVal,
            international: localOverrides.international ?? internationalVal,
            wishlist: localOverrides.wishlist ?? wishlistVal,
            isLoading: false,
          });
        }
      } catch {
        // ConfigCat failed — use config.ts fallback
        if (!cancelled) {
          setFlags({ ...fallback, isLoading: false });
        }
      }
    }

    loadFlags(sdkKey);
    return () => {
      cancelled = true;
      client?.dispose();
    };
  }, []);

  return flags;
}
