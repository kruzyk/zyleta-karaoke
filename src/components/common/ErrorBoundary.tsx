import { Component, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './ErrorBoundary.module.css';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

function ErrorFallback() {
  const { t } = useTranslation();

  return (
    <main className={styles.container}>
      <div className={styles.panel} role="alert">
        <h1 className={styles.title}>{t('error.title')}</h1>
        <p className={styles.description}>{t('error.description')}</p>
        <button
          type="button"
          className={styles.reloadButton}
          onClick={() => window.location.reload()}
        >
          {t('error.reload')}
        </button>
      </div>
    </main>
  );
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) return <ErrorFallback />;
    return this.props.children;
  }
}
