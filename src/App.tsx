import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Header } from '@/components/Header/Header';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { StageBanner } from '@/components/common/StageBanner';
import { SearchBar } from '@/components/SearchBar/SearchBar';
import { FilterChips } from '@/components/FilterChips/FilterChips';
import { SongList } from '@/components/SongList/SongList';
import { WishlistFAB } from '@/components/Wishlist/WishlistFAB';
import { WishlistPanel } from '@/components/Wishlist/WishlistPanel';
import { useTheme } from '@/hooks/useTheme';
import { useSongs } from '@/hooks/useSongs';
import { useFeatureFlags } from '@/hooks/useFeatureFlags';
import { useDisplaySongs } from '@/hooks/useDisplaySongs';
import { useWishlist } from '@/hooks/useWishlist';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import styles from './App.module.css';

function AppContent() {
  const { t } = useTranslation();
  const { theme, toggleTheme } = useTheme();
  const { songs, isLoading, error, retry, sortField, setSortField } = useSongs();
  const featureFlags = useFeatureFlags();
  const [isWishlistOpen, setIsWishlistOpen] = useState(false);
  const [isToolbarHidden, setIsToolbarHidden] = useState(false);
  const fabRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const isCoarsePointer = useMediaQuery('(pointer: coarse)');
  const handleScrollHide = useCallback((hidden: boolean) => setIsToolbarHidden(hidden), []);
  // Record the opener before inert and visibility changes clear document.activeElement.
  const handleOpenWishlist = useCallback(() => {
    openerRef.current =
      document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : fabRef.current;
    setIsWishlistOpen(true);
  }, []);
  const handleCloseWishlist = useCallback(() => setIsWishlistOpen(false), []);
  const {
    wishlistedIds,
    toggleSong,
    removeSong,
    clearAll,
    pruneStaleIds,
    fabPosition,
    saveFabPosition,
  } = useWishlist();

  const wishlistedSet = useMemo(() => new Set(wishlistedIds), [wishlistedIds]);
  const songsById = useMemo(() => new Map(songs.map((song) => [song.id, song])), [songs]);
  // The wishlist order stays. An id that is not in the song list is skipped.
  const wishlistSongs = useMemo(
    () =>
      wishlistedIds.flatMap((id) => {
        const song = songsById.get(id);
        return song ? [song] : [];
      }),
    [wishlistedIds, songsById],
  );
  const wishlistCount = wishlistSongs.length;

  // Remove ids of deleted songs after the songs load. An empty list means loading or a load error.
  useEffect(() => {
    if (isLoading || songs.length === 0) return;
    pruneStaleIds(new Set(songsById.keys()));
  }, [isLoading, songs.length, songsById, pruneStaleIds]);

  const {
    filter,
    filteredSongs,
    availableCountries,
    availableDecades,
    setMainFilter,
    setDecadeFilter,
    setCountryFilter,
    search,
    displaySongs,
  } = useDisplaySongs(songs, featureFlags);

  return (
    <>
      <div className={styles.app} inert={isWishlistOpen}>
        <a href="#main-content" className={styles.skipLink}>
          {t('common.skipToContent')}
        </a>
        {import.meta.env.VITE_APP_ENV === 'stage' && <StageBanner />}
        <Header theme={theme} onToggleTheme={toggleTheme} />

        <main id="main-content" className={styles.main}>
          {error ? (
            <div className={styles.loadError} role="alert">
              <p className={styles.loadErrorText}>{t(error)}</p>
              <button type="button" className={styles.retryButton} onClick={retry}>
                {t('songs.retry')}
              </button>
            </div>
          ) : (
            <div className={styles.content}>
              <div
                className={`${styles.toolbar}${isToolbarHidden ? ` ${styles.toolbarHidden}` : ''}`}
                inert={isToolbarHidden && isCoarsePointer}
              >
                <SearchBar
                  query={search.query}
                  onChange={search.setQuery}
                  resultCount={displaySongs.length}
                  totalCount={filteredSongs.length}
                  isSearching={search.isSearching}
                />
                <FilterChips
                  activeMain={filter.main}
                  activeDecade={filter.decade}
                  activeCountry={filter.country}
                  availableCountries={availableCountries}
                  availableDecades={availableDecades}
                  featureFlags={featureFlags}
                  onMainChange={setMainFilter}
                  onDecadeChange={setDecadeFilter}
                  onCountryChange={setCountryFilter}
                />
              </div>
              <SongList
                songs={displaySongs}
                isLoading={isLoading}
                sortField={sortField}
                onSortChange={setSortField}
                wishlistedSet={featureFlags.wishlist ? wishlistedSet : undefined}
                onToggleWishlist={featureFlags.wishlist ? toggleSong : undefined}
                isToolbarHidden={isToolbarHidden}
                onScrollHide={handleScrollHide}
              />
            </div>
          )}
        </main>

        {/* The button stays mounted while the panel is open. The panel returns focus to it. */}
        {featureFlags.wishlist && wishlistCount > 0 && (
          <WishlistFAB
            buttonRef={fabRef}
            count={wishlistCount}
            position={fabPosition}
            isHidden={isWishlistOpen}
            onOpen={handleOpenWishlist}
            onPositionChange={saveFabPosition}
          />
        )}
      </div>

      {featureFlags.wishlist && (
        <WishlistPanel
          isOpen={isWishlistOpen}
          onClose={handleCloseWishlist}
          openerRef={openerRef}
          triggerRef={fabRef}
          songs={wishlistSongs}
          onDelete={removeSong}
          onClearAll={clearAll}
        />
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
