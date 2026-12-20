import { useState, useEffect, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { Song } from '@/types/song';
import { WishlistItem } from './WishlistItem';
import styles from './WishlistPanel.module.css';

interface WishlistPanelProps {
  isOpen: boolean;
  onClose: () => void;
  songs: Song[];
  onDelete: (id: string) => void;
  onClearAll: () => void;
  openerRef?: React.RefObject<HTMLElement | null>;
  triggerRef?: React.RefObject<HTMLElement | null>;
}

// The CSS closing animation lasts less than this time.
const CLOSE_FALLBACK_MS = 350;

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

// Keep Tab and Shift+Tab inside the panel. The close button is always present.
function trapTab(e: KeyboardEvent, panel: HTMLElement) {
  const controls = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  const first = controls[0];
  const last = controls[controls.length - 1];
  const active = document.activeElement;

  if (!panel.contains(active)) {
    e.preventDefault();
    first.focus();
  } else if (e.shiftKey && (active === first || active === panel)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

export function WishlistPanel({
  isOpen,
  onClose,
  songs,
  onDelete,
  onClearAll,
  openerRef,
  triggerRef,
}: WishlistPanelProps) {
  const { t } = useTranslation();
  const [isClosing, setIsClosing] = useState(false);
  const [revealedId, setRevealedId] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const isVisible = isOpen || isClosing;

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const finishClose = useCallback(() => {
    setIsClosing(false);
    onCloseRef.current();
  }, []);

  const handleClose = useCallback(() => {
    if (prefersReducedMotion()) finishClose();
    else setIsClosing(true);
  }, [finishClose]);

  const handleAnimationEnd = useCallback(
    (e: React.AnimationEvent<HTMLDivElement>) => {
      // Ignore animations from child elements.
      if (e.target !== e.currentTarget) return;
      if (isClosing) finishClose();
    },
    [isClosing, finishClose],
  );

  // Close the panel if the browser never fires animationend.
  useEffect(() => {
    if (!isClosing) return;
    const timer = window.setTimeout(finishClose, CLOSE_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [isClosing, finishClose]);

  const handleClearAll = useCallback(() => {
    const confirmed = window.confirm(t('wishlist.clearAllConfirm'));
    if (confirmed) {
      onClearAll();
    }
  }, [t, onClearAll]);

  // Move focus into the panel when it opens. Return focus to the opener when it closes.
  // The cleanup runs after the commit that removes the panel and clears inert on the page.
  useEffect(() => {
    if (!isVisible) return;
    const captured = openerRef?.current;
    const fallbackTrigger = triggerRef?.current;
    const previous =
      captured instanceof HTMLElement && captured !== document.body
        ? captured
        : document.activeElement;
    closeButtonRef.current?.focus();
    return () => {
      const target =
        previous instanceof HTMLElement && previous !== document.body && previous.isConnected
          ? previous
          : fallbackTrigger;
      if (target && target.isConnected) target.focus();
    };
  }, [isVisible, openerRef, triggerRef]);

  useEffect(() => {
    if (!isVisible) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
      else if (e.key === 'Tab' && panelRef.current) trapTab(e, panelRef.current);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isVisible, handleClose]);

  if (!isVisible) return null;

  return (
    <div
      ref={panelRef}
      className={`${styles.panel} ${isClosing ? styles.panelClosing : ''}`}
      onAnimationEnd={handleAnimationEnd}
      role="dialog"
      aria-modal="true"
      aria-labelledby="wishlist-panel-title"
      tabIndex={-1}
    >
      {/* Header */}
      <div className={styles.header}>
        <div className={styles.headerLeft}>
          <h2 id="wishlist-panel-title" className={styles.title}>
            {t('wishlist.panelTitle')}
          </h2>
          <span className={styles.count}>{t('wishlist.itemCount', { count: songs.length })}</span>
        </div>
        <div className={styles.headerActions}>
          <button
            ref={closeButtonRef}
            className={styles.headerButton}
            onClick={handleClose}
            aria-label={t('wishlist.closePanel')}
            type="button"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      </div>

      {/* List */}
      <div
        className={styles.list}
        role="list"
        aria-label={t('wishlist.panelTitle')}
        onScroll={() => setRevealedId(null)}
      >
        {songs.length === 0 ? (
          <p className={styles.emptyState}>{t('wishlist.emptyState')}</p>
        ) : (
          songs.map((song) => (
            <WishlistItem
              key={song.id}
              song={song}
              onDelete={() => onDelete(song.id)}
              isForceClose={revealedId !== song.id}
              onReveal={() => setRevealedId(song.id)}
              onTap={() => setRevealedId(null)}
            />
          ))
        )}
      </div>

      {/* Footer */}
      {songs.length > 0 && (
        <div className={styles.footer}>
          <button className={styles.clearButton} onClick={handleClearAll} type="button">
            {t('wishlist.clearAll')}
          </button>
        </div>
      )}
    </div>
  );
}
