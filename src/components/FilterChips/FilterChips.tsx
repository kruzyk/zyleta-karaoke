import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { MainFilter, DecadeFilter, SongCountry } from '@/types/song';
import type { FeatureFlags } from '@/hooks/useFeatureFlags';
import { countryCodeToFlag, getCountryName } from '@/utils/country-flags';
import styles from './FilterChips.module.css';

function handleChipRowKeyDown(e: KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
  const chips = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
  const focused = chips.indexOf(document.activeElement as HTMLButtonElement);
  if (focused === -1) return;
  e.preventDefault();
  let next: number;
  if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = chips.length - 1;
  else if (e.key === 'ArrowRight') next = (focused + 1) % chips.length;
  else next = (focused - 1 + chips.length) % chips.length;
  chips[next].focus();
  chips[next].scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

interface FilterChipsProps {
  activeMain: MainFilter;
  activeDecade: DecadeFilter | null;
  activeCountry: SongCountry | null;
  availableCountries: SongCountry[];
  availableDecades: DecadeFilter[];
  featureFlags: FeatureFlags;
  onMainChange: (main: MainFilter) => void;
  onDecadeChange: (decade: DecadeFilter | null) => void;
  onCountryChange: (country: SongCountry | null) => void;
}

const MAIN_FILTERS: MainFilter[] = ['all', 'international', 'polish'];

export function FilterChips({
  activeMain,
  activeDecade,
  activeCountry,
  availableCountries,
  availableDecades,
  featureFlags,
  onMainChange,
  onDecadeChange,
  onCountryChange,
}: FilterChipsProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;

  // Build main chips list — "decades" only shows if feature flag enabled
  const mainChips: MainFilter[] = featureFlags.decades
    ? [...MAIN_FILTERS, 'decades']
    : MAIN_FILTERS;

  // Show country sub-chips when "international" is active AND feature flag is on
  const showCountrySubChips =
    activeMain === 'international' && featureFlags.international && availableCountries.length > 0;

  // Show decade sub-chips when "decades" is active AND feature flag is on
  const showDecadeSubChips =
    activeMain === 'decades' && featureFlags.decades && availableDecades.length > 0;

  return (
    <div className={styles.container} role="navigation" aria-label={t('filter.ariaLabel')}>
      {/* Main filter chips */}
      <div
        className={styles.chipRow}
        role="group"
        aria-label={t('filter.mainLabel')}
        onKeyDown={handleChipRowKeyDown}
      >
        {mainChips.map((filter) => (
          <button
            key={filter}
            type="button"
            className={`${styles.chip} ${activeMain === filter ? styles.chipActive : ''}`}
            onClick={() => onMainChange(filter)}
            aria-pressed={activeMain === filter}
          >
            {t(`filter.main.${filter}`)}
          </button>
        ))}
      </div>

      {/* Country sub-chips */}
      {showCountrySubChips && (
        <div
          className={styles.subChipRow}
          role="group"
          aria-label={t('filter.countryLabel')}
          onKeyDown={handleChipRowKeyDown}
        >
          {availableCountries.map((code) => (
            <button
              key={code}
              type="button"
              className={`${styles.subChip} ${activeCountry === code ? styles.subChipActive : ''}`}
              onClick={() => onCountryChange(activeCountry === code ? null : code)}
              aria-pressed={activeCountry === code}
              title={getCountryName(code, lang)}
            >
              <span className={styles.flag} aria-hidden="true">
                {countryCodeToFlag(code)}
              </span>
              {getCountryName(code, lang)}
            </button>
          ))}
        </div>
      )}

      {/* Decade sub-chips */}
      {showDecadeSubChips && (
        <div
          className={styles.subChipRow}
          role="group"
          aria-label={t('filter.decadeLabel')}
          onKeyDown={handleChipRowKeyDown}
        >
          {availableDecades.map((decade) => (
            <button
              key={decade}
              type="button"
              className={`${styles.subChip} ${activeDecade === decade ? styles.subChipActive : ''}`}
              onClick={() => onDecadeChange(activeDecade === decade ? null : decade)}
              aria-pressed={activeDecade === decade}
            >
              {t(`filter.decade.${decade}`)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
