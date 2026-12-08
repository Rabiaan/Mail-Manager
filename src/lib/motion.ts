import type { Transition, Variants } from 'motion/react';

/**
 * Single source of truth for animation timing across the app.
 * Tweak timings/stagger here — every view and wrapper reads from this file.
 */

// Primary easing: cubic-bezier(0.22, 1, 0.36, 1) — a gentle "ease-out" curve.
export const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const DURATION = {
  /** Old view out — kept short so switching feels instant. */
  exit: 0.12,
  /** Small state changes (status crossfade, error slide). */
  fast: 0.16,
  /** Default transition for most entrances. */
  base: 0.22,
  /** View entrance / horizontal slide. */
  enter: 0.24,
  /** Row status highlight flash fade-out. */
  flash: 1.2,
  /** Stat number count-up. */
  count: 0.6,
} as const;

export const STAGGER = {
  /** Delay between table rows. */
  row: 0.04,
  /** Delay between page sections / stat cards. */
  section: 0.06,
  /** Hard cap on cumulative row delay. */
  rowCap: 0.4,
} as const;

/** Only the first N rows stagger; the rest appear instantly (perf with 100+ rows). */
export const MAX_STAGGER_ROWS = 15;

export const SPRING = {
  /** Shared-layout pill (sidebar active indicator). */
  pill: { type: 'spring', stiffness: 350, damping: 30 },
  /** Generic layout shifts (rows re-ordering). */
  layout: { type: 'spring', stiffness: 350, damping: 30, mass: 0.9 },
} satisfies Record<string, Transition>;

/** Stagger container for grouped entrances (sections, stat cards). */
export function staggerContainer(
  reduced: boolean,
  stagger: number = STAGGER.section,
  delayChildren = 0.02,
): Variants {
  return {
    hidden: {},
    show: {
      transition: {
        staggerChildren: reduced ? 0 : stagger,
        delayChildren: reduced ? 0 : delayChildren,
      },
    },
  };
}

/** Fade + rise entrance. Distance collapses to 0 under reduced motion (opacity only). */
export function fadeUpItem(reduced: boolean, distance = 12): Variants {
  return {
    hidden: { opacity: 0, y: reduced ? 0 : distance },
    show: {
      opacity: 1,
      y: 0,
      transition: { duration: DURATION.base, ease: EASE_OUT },
    },
  };
}

/** Fade + scale entrance (stat cards). Scale is dropped under reduced motion. */
export function fadeScaleItem(reduced: boolean, from = 0.97): Variants {
  return {
    hidden: { opacity: 0, scale: reduced ? 1 : from },
    show: {
      opacity: 1,
      scale: 1,
      transition: { duration: DURATION.base, ease: EASE_OUT },
    },
  };
}

/** Compute the per-row entrance delay, capped and skipped after MAX_STAGGER_ROWS. */
export function rowDelay(index: number, reduced: boolean): number {
  if (reduced || index >= MAX_STAGGER_ROWS) return 0;
  return Math.min(index * STAGGER.row, STAGGER.rowCap);
}
