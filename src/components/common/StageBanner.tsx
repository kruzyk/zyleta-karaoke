import { useTranslation } from 'react-i18next';
import styles from './StageBanner.module.css';

export function StageBanner() {
  const { i18n } = useTranslation();
  const language = (i18n.language ?? '').toLowerCase();
  const label = language.startsWith('pl') ? 'STAGE — Wersja testowa' : 'STAGE — Test build';

  return (
    <div role="status" className={styles.banner}>
      {label}
    </div>
  );
}
