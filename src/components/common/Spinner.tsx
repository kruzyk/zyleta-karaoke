import { useTranslation } from 'react-i18next';
import styles from './Spinner.module.css';

interface SpinnerProps {
  /** Set to false when another element already announces the loading state. */
  announce?: boolean;
}

export function Spinner({ announce = true }: SpinnerProps) {
  const { t } = useTranslation();

  if (!announce) {
    return (
      <div className={styles.spinner} aria-hidden="true">
        <div className={styles.ring} />
      </div>
    );
  }

  return (
    <div className={styles.spinner} role="status" aria-busy="true">
      <div className={styles.ring} />
      <span className={styles.srOnly}>{t('common.loading')}</span>
    </div>
  );
}
