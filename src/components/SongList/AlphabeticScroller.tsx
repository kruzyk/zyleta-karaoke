import { useMemo, useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { Song, SortField } from '@/types/song';
import { normalizeText } from '@/utils/normalize';
import { stripLeadingQuote } from '@/utils/sort-key';
import styles from './AlphabeticScroller.module.css';

interface AlphabeticScrollerProps {
  songs: Song[];
  sortField: SortField;
  topVisibleIndex: number;
  onScrollToIndex: (index: number) => void;
}

const ALL_LETTERS = [
  '#',
  'A',
  'B',
  'C',
  'D',
  'E',
  'F',
  'G',
  'H',
  'I',
  'J',
  'K',
  'L',
  'M',
  'N',
  'O',
  'P',
  'Q',
  'R',
  'S',
  'T',
  'U',
  'V',
  'W',
  'X',
  'Y',
  'Z',
];

// Minimum pixel height per letter slot — below this letters start overlapping
const MIN_SLOT_PX = 13;

// Polish initials share the bucket of their base letter (Ł → L, Ś → S).
function getLetter(song: Song, sortField: SortField): string {
  const raw = sortField === 'artist' ? song.artist : song.title;
  const initial = normalizeText(stripLeadingQuote(raw)).charAt(0).toUpperCase();
  return /^[A-Z]$/.test(initial) ? initial : '#';
}

export function AlphabeticScroller({
  songs,
  sortField,
  topVisibleIndex,
  onScrollToIndex,
}: AlphabeticScrollerProps) {
  const { t } = useTranslation();
  const isVisible = songs.length > 20;
  const navRef = useRef<HTMLElement>(null);
  const [navHeight, setNavHeight] = useState(0);
  const [dragLetter, setDragLetter] = useState<string | null>(null);
  const [showBadge, setShowBadge] = useState(false);
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const hideBadgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isCoarse, setIsCoarse] = useState<boolean>(
    () => window.matchMedia('(pointer: coarse)').matches,
  );

  // letter → index of first song with that starting letter
  const letterMap = useMemo(() => {
    const map = new Map<string, number>();
    songs.forEach((song, i) => {
      const letter = getLetter(song, sortField);
      if (!map.has(letter)) map.set(letter, i);
    });
    return map;
  }, [songs, sortField]);

  // sorted entries used for active-letter tracking
  const sortedLetterEntries = useMemo(
    () => [...letterMap.entries()].sort((a, b) => a[1] - b[1]),
    [letterMap],
  );

  // Subset of ALL_LETTERS that fits the available height.
  // When bar is short we thin the alphabet (every 2nd, every 3rd …)
  const visibleLetters = useMemo(() => {
    if (navHeight === 0) return ALL_LETTERS;
    const maxSlots = Math.floor(navHeight / MIN_SLOT_PX);
    if (maxSlots >= ALL_LETTERS.length) return ALL_LETTERS;
    const step = Math.ceil(ALL_LETTERS.length / Math.max(1, maxSlots));
    return ALL_LETTERS.filter((_, i) => i % step === 0);
  }, [navHeight]);

  // Track nav height so visibleLetters adapts on resize.
  // The nav is not in the DOM while the list has 20 songs or fewer, so observe again when it appears.
  useEffect(() => {
    const nav = navRef.current;
    if (!isVisible || !nav) return;
    const ro = new ResizeObserver((entries) => {
      setNavHeight(entries[0].contentRect.height);
    });
    ro.observe(nav);
    return () => ro.disconnect();
  }, [isVisible]);

  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse)');
    const handler = (e: MediaQueryListEvent) => setIsCoarse(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    return () => {
      if (hideBadgeTimerRef.current !== null) clearTimeout(hideBadgeTimerRef.current);
    };
  }, []);

  // Derive active letter from the virtualizer-provided top visible index.
  // No DOM querying needed — SongList passes topVisibleIndex directly.
  const activeLetter = useMemo(() => {
    let active: string | null = null;
    for (const [letter, firstIdx] of sortedLetterEntries) {
      if (firstIdx <= topVisibleIndex) active = letter;
      else break;
    }
    return active;
  }, [sortedLetterEntries, topVisibleIndex]);

  if (!isVisible) return null;

  // Track mode: coarse pointer and 44px-tall buttons would overflow the nav
  const isTrackMode = isCoarse && navHeight > 0 && navHeight / 44 < ALL_LETTERS.length;
  const thumbPct =
    activeLetter !== null
      ? (ALL_LETTERS.indexOf(activeLetter) / (ALL_LETTERS.length - 1)) * 100
      : 0;

  // The slider steps only over letters that have songs.
  const availableLetters = ALL_LETTERS.filter((letter) => letterMap.has(letter));
  const currentLetter = activeLetter ?? availableLetters[0];
  const currentLetterIdx = Math.max(0, availableLetters.indexOf(currentLetter));

  // Given a target letter, find the nearest available letter (true nearest-neighbor).
  // Checks both directions at the same distance d simultaneously.
  const findNearestLetter = (targetLetter: string): string | undefined => {
    if (letterMap.has(targetLetter)) return targetLetter;
    const ti = ALL_LETTERS.indexOf(targetLetter);
    for (let d = 1; d < ALL_LETTERS.length; d++) {
      const before = ALL_LETTERS[ti - d];
      const after = ALL_LETTERS[ti + d];
      const hasBefore = before !== undefined && letterMap.has(before);
      const hasAfter = after !== undefined && letterMap.has(after);
      if (hasBefore || hasAfter) return hasBefore ? before : after;
    }
    return undefined;
  };

  // Jumps to the first song of a letter. Only user actions call this, so the live region
  // never announces a change that comes from normal scrolling.
  const jumpToLetter = (letter: string) => {
    onScrollToIndex(letterMap.get(letter)!);
    setAnnouncement(letter);
  };

  // Maps pointer Y to a letter, shows drag badge, and triggers navigation.
  // Track mode maps across ALL_LETTERS; letter mode maps across the thinned visibleLetters.
  const navigateToY = (clientY: number) => {
    const nav = navRef.current;
    if (!nav) return;
    const { top, height } = nav.getBoundingClientRect();
    const ratio = Math.max(0, Math.min((clientY - top) / height, 1));
    const letters = isTrackMode ? ALL_LETTERS : visibleLetters;
    const idx = Math.round(ratio * (letters.length - 1));
    const letter = letters[idx];
    setDragLetter(letter);
    const nearest = findNearestLetter(letter);
    if (nearest !== undefined) jumpToLetter(nearest);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    if (hideBadgeTimerRef.current !== null) {
      clearTimeout(hideBadgeTimerRef.current);
      hideBadgeTimerRef.current = null;
    }
    setShowBadge(true);
    navigateToY(e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!e.buttons) return;
    navigateToY(e.clientY);
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragLetter(null);
    if (hideBadgeTimerRef.current !== null) clearTimeout(hideBadgeTimerRef.current);
    hideBadgeTimerRef.current = setTimeout(() => {
      setShowBadge(false);
      hideBadgeTimerRef.current = null;
    }, 400);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (!isTrackMode) return;
    let targetIdx: number;
    if (e.key === 'ArrowDown') targetIdx = currentLetterIdx + 1;
    else if (e.key === 'ArrowUp') targetIdx = currentLetterIdx - 1;
    else if (e.key === 'Home') targetIdx = 0;
    else if (e.key === 'End') targetIdx = availableLetters.length - 1;
    else return;
    e.preventDefault();
    const clampedIdx = Math.max(0, Math.min(targetIdx, availableLetters.length - 1));
    jumpToLetter(availableLetters[clampedIdx]);
  };

  return (
    <nav
      ref={navRef}
      className={styles.scroller}
      aria-label={t('alphabeticScroller.navLabel')}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={handleKeyDown}
    >
      <span className={styles.srOnly} aria-live="polite" aria-atomic="true">
        {announcement ? t('alphabeticScroller.currentSection', { letter: announcement }) : ''}
      </span>
      {/* Badge: only visible when interacting with the scroller track, fades out after release */}
      {showBadge && (dragLetter ?? activeLetter) && (
        <span className={styles.dragBadge} aria-hidden="true">
          {dragLetter ?? activeLetter}
        </span>
      )}

      {isTrackMode ? (
        <>
          <div
            className={styles.slider}
            role="slider"
            tabIndex={0}
            aria-label={t('alphabeticScroller.navLabel')}
            aria-orientation="vertical"
            aria-valuemin={0}
            aria-valuemax={availableLetters.length - 1}
            aria-valuenow={currentLetterIdx}
            aria-valuetext={t('alphabeticScroller.currentSection', { letter: currentLetter })}
          />
          <div className={styles.track} aria-hidden="true">
            {ALL_LETTERS.map((letter, i) =>
              letterMap.has(letter) ? (
                <div
                  key={letter}
                  className={styles.trackTick}
                  style={{ top: `${(i / (ALL_LETTERS.length - 1)) * 100}%` }}
                />
              ) : null,
            )}
          </div>
          {activeLetter !== null && (
            <div className={styles.trackThumb} style={{ top: `${thumbPct}%` }} aria-hidden="true" />
          )}
        </>
      ) : (
        visibleLetters.map((letter) => {
          const hasMatch = letterMap.has(letter);
          const isActive = letter === activeLetter;
          return (
            <button
              key={letter}
              className={`${styles.letter} ${!hasMatch ? styles.letterDisabled : ''} ${isActive ? styles.letterActive : ''}`}
              // Pointer presses (detail > 0) already navigate at nav level.
              // Keyboard and assistive technology clicks have detail 0.
              onClick={
                hasMatch
                  ? (e) => {
                      if (e.detail === 0) jumpToLetter(letter);
                    }
                  : undefined
              }
              disabled={!hasMatch}
              tabIndex={hasMatch ? 0 : -1}
              aria-label={t('alphabeticScroller.scrollTo', { letter })}
              type="button"
            >
              {letter}
            </button>
          );
        })
      )}
    </nav>
  );
}
