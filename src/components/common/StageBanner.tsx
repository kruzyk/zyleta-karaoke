import { useTranslation } from 'react-i18next';
import styles from './StageBanner.module.css';

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

export function StageBanner() {
  const { i18n } = useTranslation();
  const isPolish = (i18n.language ?? '').toLowerCase().startsWith('pl');
  const baseLabel = isPolish ? 'STAGE — Wersja testowa' : 'STAGE — Test build';

  const buildNumber = import.meta.env.VITE_STAGE_BUILD_NUMBER?.trim();
  const buildSha = import.meta.env.VITE_STAGE_BUILD_SHA?.trim();
  const buildUrl = import.meta.env.VITE_STAGE_BUILD_URL?.trim();

  if (!buildNumber || !buildSha || !buildUrl) {
    return (
      <div role="status" className={styles.banner}>
        {isPolish ? `${baseLabel} (lokalna)` : `${baseLabel} (local)`}
      </div>
    );
  }

  const buildWord = isPolish ? 'kompilacja' : 'build';
  const linkLabel = isPolish
    ? `Otwórz przebieg GitHub Actions dla kompilacji ${buildNumber} (otwiera w nowej karcie)`
    : `Open GitHub Actions run for build ${buildNumber} (opens in new tab)`;

  return (
    <div role="status" className={styles.banner}>
      {baseLabel} · {buildWord}{' '}
      {isHttpsUrl(buildUrl) ? (
        <a
          className={styles.link}
          href={buildUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={linkLabel}
        >
          {buildNumber}
        </a>
      ) : (
        buildNumber
      )}{' '}
      · {buildSha}
    </div>
  );
}
