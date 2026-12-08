import {
  AnimatePresence,
  motion,
  useReducedMotion,
  animate as animateDom,
  type HTMLMotionProps,
} from 'motion/react';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  DURATION,
  EASE_OUT,
  fadeScaleItem,
  fadeUpItem,
  rowDelay,
  staggerContainer,
  STAGGER,
} from '../../lib/motion';

function useReduced(): boolean {
  return Boolean(useReducedMotion());
}

/* -------------------------------------------------------------------------- */
/* View transition                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Wraps a view so AnimatePresence can fade it out and slide it in.
 * - direction 0  → tab switch: fade + rise 8px
 * - direction >0 → forward (detail enters from the right)
 * - direction <0 → back (list enters from the left)
 */
export function PageTransition({
  direction = 0,
  className,
  children,
}: {
  direction?: number;
  className?: string;
  children: ReactNode;
}) {
  const reduced = useReduced();

  const initial = reduced
    ? { opacity: 0 }
    : direction === 0
      ? { opacity: 0, y: 8 }
      : { opacity: 0, x: direction > 0 ? 24 : -24 };

  return (
    <motion.div
      className={className}
      initial={initial}
      animate={{ opacity: 1, x: 0, y: 0 }}
      exit={{
        opacity: 0,
        transition: { duration: DURATION.exit, ease: EASE_OUT },
      }}
      transition={{ duration: DURATION.enter, ease: EASE_OUT }}
    >
      {children}
    </motion.div>
  );
}

/* -------------------------------------------------------------------------- */
/* Staggered groups                                                           */
/* -------------------------------------------------------------------------- */

export function StaggerGroup({
  children,
  className,
  stagger = STAGGER.section,
  delayChildren = 0.02,
}: {
  children: ReactNode;
  className?: string;
  stagger?: number;
  delayChildren?: number;
}) {
  const reduced = useReduced();
  return (
    <motion.div
      className={className}
      initial="hidden"
      animate="show"
      variants={staggerContainer(reduced, stagger, delayChildren)}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  children,
  className,
  scale = false,
  distance = 12,
}: {
  children: ReactNode;
  className?: string;
  scale?: boolean;
  distance?: number;
}) {
  const reduced = useReduced();
  return (
    <motion.div
      className={className}
      variants={
        scale ? fadeScaleItem(reduced) : fadeUpItem(reduced, distance)
      }
    >
      {children}
    </motion.div>
  );
}

/* -------------------------------------------------------------------------- */
/* Animated table row                                                         */
/* -------------------------------------------------------------------------- */

/** Applies a fast highlight flash on the row via an imperative background fade. */
function useRowFlash(flash: 'active' | 'failed' | null) {
  const reduced = useReduced();
  const ref = useRef<HTMLTableRowElement>(null);

  useEffect(() => {
    const node = ref.current;
    if (!flash || reduced || !node) return;
    const tint =
      flash === 'active' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)';
    const controls = animateDom(
      node,
      { backgroundColor: [tint, 'rgba(0, 0, 0, 0)'] },
      { duration: DURATION.flash, ease: 'easeOut' },
    );
    controls.finished
      .then(() => node.style.removeProperty('background-color'))
      .catch(() => undefined);
    return () => controls.stop();
  }, [flash, reduced]);

  return ref;
}

type AnimatedRowProps = Omit<
  HTMLMotionProps<'tr'>,
  'initial' | 'animate' | 'transition' | 'variants' | 'exit'
> & {
  /** Row position — drives the entrance stagger (only the first N rows animate). */
  index?: number;
  /** When set, the row briefly flashes emerald (active) or red (failed). */
  flash?: 'active' | 'failed' | null;
};

export function AnimatedRow({
  index = 0,
  flash = null,
  children,
  className,
  ...rest
}: AnimatedRowProps) {
  const reduced = useReduced();
  const ref = useRowFlash(flash);
  const delay = rowDelay(index, reduced);

  return (
    <motion.tr
      ref={ref}
      layout={!reduced}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: DURATION.base, ease: EASE_OUT, delay }}
      className={`transition-colors duration-150 hover:bg-slate-50/70 ${className ?? ''}`}
      {...rest}
    >
      {children}
    </motion.tr>
  );
}

/* -------------------------------------------------------------------------- */
/* Count-up number                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Animates a number from its previous value up to `value` over ~600ms.
 * Starts at 0 on first mount. Disabled (shows final value) under reduced motion.
 */
export function CountUp({
  value,
  duration = DURATION.count,
  className,
}: {
  value: number;
  duration?: number;
  className?: string;
}) {
  const reduced = useReduced();
  const [display, setDisplay] = useState(reduced ? value : 0);
  const fromRef = useRef(reduced ? value : 0);

  useEffect(() => {
    if (reduced) {
      fromRef.current = value;
      setDisplay(value);
      return;
    }

    const from = fromRef.current;
    if (from === value) {
      setDisplay(value);
      return;
    }

    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / (duration * 1000));
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(from + (value - from) * eased));
      if (progress < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        fromRef.current = value;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration, reduced]);

  return <span className={className}>{display}</span>;
}

/* -------------------------------------------------------------------------- */
/* Loading skeleton bar                                                       */
/* -------------------------------------------------------------------------- */

/** Slate placeholder bar with a GPU-friendly shimmer sweep. */
export function SkeletonBar({
  className,
  style,
}: {
  className: string;
  style?: CSSProperties;
}) {
  const reduced = useReduced();
  return (
    <span
      style={style}
      className={`relative block overflow-hidden rounded bg-slate-100 ${className}`}
    >
      {!reduced && (
        <motion.span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.65) 50%, rgba(255,255,255,0) 100%)',
          }}
          initial={{ x: '-100%' }}
          animate={{ x: '100%' }}
          transition={{ repeat: Infinity, duration: 1.4, ease: 'linear' }}
        />
      )}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Status-change flash detector                                               */
/* -------------------------------------------------------------------------- */

/**
 * Watches a list of items and returns which rows just changed to ACTIVE / FAILED.
 * The entry auto-clears after ~1.2s so the row flash plays once.
 * Silent polling that does not change a status never triggers a flash.
 */
export function useStatusFlash<T extends { id: string; status: string }>(
  items: T[],
): Record<string, 'active' | 'failed'> {
  const previous = useRef<Record<string, string>>({});
  const [flash, setFlash] = useState<Record<string, 'active' | 'failed'>>({});

  useEffect(() => {
    const before = previous.current;
    const triggered: Record<string, 'active' | 'failed'> = {};
    let hasChange = false;

    for (const item of items) {
      const prevStatus = before[item.id];
      if (prevStatus !== undefined && prevStatus !== item.status) {
        if (item.status === 'ACTIVE') {
          triggered[item.id] = 'active';
          hasChange = true;
        } else if (item.status === 'FAILED') {
          triggered[item.id] = 'failed';
          hasChange = true;
        }
      }
      before[item.id] = item.status;
    }

    if (!hasChange) return;

    setFlash((current) => ({ ...current, ...triggered }));
    const timer = setTimeout(() => {
      setFlash((current) => {
        const next = { ...current };
        for (const id of Object.keys(triggered)) delete next[id];
        return next;
      });
    }, DURATION.flash * 1000);

    return () => clearTimeout(timer);
  }, [items]);

  return flash;
}

export { AnimatePresence };
