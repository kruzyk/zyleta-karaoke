import { useRef, useEffect, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useTranslation } from 'react-i18next';
import type { Song, SortField } from '@/types/song';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { SongItem } from './SongItem';
import { Spinner } from '../common/Spinner';
import { AlphabeticScroller } from './AlphabeticScroller';
import styles from './SongList.module.css';

interface SongListProps {
  songs: Song[];
  isLoading: boolean;
  sortField: SortField;
  onSortChange: (field: SortField) => void;
  wishlistedIds?: string[];
  onToggleWishlist?: (id: string) => void;
  isToolbarHidden?: boolean;
  onScrollHide?: (hidden: boolean) => void;
}

export function SongList({
  songs,
  isLoading,
  sortField,
  onSortChange,
  wishlistedIds,
  onToggleWishlist,
  isToolbarHidden,
  onScrollHide,
}: SongListProps) {
  const { t } = useTranslation();
  const isCoarsePointer = useMediaQuery('(pointer: coarse)');
  const parentRef = useRef<HTMLDivElement>(null);
  const lastScrollTopRef = useRef(0);
  const scrollDirectionRef = useRef<'up' | 'down' | null>(null);

  const [showBackToTop, setShowBackToTop] = useState(false);

  // The scroll container exists only when the list has rows.
  const hasScrollableList = !isLoading && songs.length > 0;

  useEffect(() => {
    if (parentRef.current) {
      parentRef.current.scrollTop = 0;
    }
  }, [songs]);

  useEffect(() => {
    const el = parentRef.current;
    if (!el) return;
    const handleScroll = () => {
      const scrollTop = el.scrollTop;
      setShowBackToTop(scrollTop > 300);

      const diff = scrollTop - lastScrollTopRef.current;
      lastScrollTopRef.current = scrollTop;

      if (scrollTop <= 5) {
        if (scrollDirectionRef.current !== 'up') {
          scrollDirectionRef.current = 'up';
          onScrollHide?.(false);
        }
      } else if (diff > 10 && scrollDirectionRef.current !== 'down') {
        scrollDirectionRef.current = 'down';
        onScrollHide?.(true);
      } else if (diff < -10 && scrollDirectionRef.current !== 'up') {
        scrollDirectionRef.current = 'up';
        onScrollHide?.(false);
      }
    };
    el.addEventListener('scroll', handleScroll, { passive: true });
    return () => el.removeEventListener('scroll', handleScroll);
  }, [onScrollHide, hasScrollableList]);

  const scrollToTop = () => {
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    parentRef.current?.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  const virtualizer = useVirtualizer({
    count: songs.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => (window.matchMedia?.('(max-width: 400px)').matches ? 48 : 56),
    overscan: 5,
  });

  const virtualItems = virtualizer.getVirtualItems();
  const topVisibleIndex =
    virtualizer.getVirtualItemForOffset(virtualizer.scrollOffset ?? 0)?.index ?? 0;

  if (isLoading) {
    return (
      <div className={styles.stateContainer}>
        <Spinner announce={false} />
        <p role="status">{t('songList.loading')}</p>
      </div>
    );
  }

  if (songs.length === 0) {
    return (
      <div className={styles.stateContainer}>
        <p className={styles.noResults} aria-live="polite">
          {t('songList.noResults')}
        </p>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div
        className={`${styles.sortBar}${isToolbarHidden ? ` ${styles.sortBarHidden}` : ''}`}
        role="toolbar"
        aria-label={t('songList.sortLabel')}
        inert={isToolbarHidden && isCoarsePointer}
      >
        <span className={styles.sortLabel}>{t('songList.sortLabel')}:</span>
        <button
          type="button"
          className={`${styles.sortButton} ${sortField === 'artist' ? styles.sortActive : ''}`}
          onClick={() => onSortChange('artist')}
          aria-pressed={sortField === 'artist'}
        >
          {t('songList.sortByArtist')}
        </button>
        <button
          type="button"
          className={`${styles.sortButton} ${sortField === 'title' ? styles.sortActive : ''}`}
          onClick={() => onSortChange('title')}
          aria-pressed={sortField === 'title'}
        >
          {t('songList.sortByTitle')}
        </button>
      </div>

      <div className={styles.listArea}>
        <div
          ref={parentRef}
          className={styles.scrollContainer}
          role="list"
          aria-label={t('songList.ariaLabel')}
        >
          <div
            role="none"
            style={{
              height: `${virtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {virtualItems.map((virtualItem) => (
              <div
                key={virtualItem.key}
                role="none"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${virtualItem.start}px)`,
                }}
                data-index={virtualItem.index}
                ref={virtualizer.measureElement}
              >
                <SongItem
                  song={songs[virtualItem.index]}
                  isInWishlist={wishlistedIds?.includes(songs[virtualItem.index].id)}
                  onToggleWishlist={
                    onToggleWishlist
                      ? () => onToggleWishlist(songs[virtualItem.index].id)
                      : undefined
                  }
                  aria-setsize={songs.length}
                  aria-posinset={virtualItem.index + 1}
                />
              </div>
            ))}
          </div>
        </div>

        <AlphabeticScroller
          songs={songs}
          sortField={sortField}
          topVisibleIndex={topVisibleIndex}
          onScrollToIndex={(index) =>
            virtualizer.scrollToIndex(index, { align: 'start', behavior: 'auto' })
          }
        />
      </div>

      {showBackToTop && (
        <button
          type="button"
          onClick={scrollToTop}
          className={styles.backToTop}
          aria-label={t('common.scrollToTop')}
          title={t('common.scrollToTop')}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polyline points="18 15 12 9 6 15" />
          </svg>
        </button>
      )}
    </div>
  );
}
