import { CaretUpIcon } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { lazy, Suspense } from 'react';
import type { Pause, Plan } from '../../domain/window';
import type { UnitSystem } from '../../lib/format';
import { DOCK_H } from '../../lib/layout';
import { EASE, SPRING } from '../../lib/motion';
import { DepartureStrip } from './DepartureStrip';
import { sfx } from '../../sound';

const TripView = lazy(() => import('./TripView').then((m) => ({ default: m.TripView })));

interface TimeDockProps {
  plan: Plan;
  journeyIndex: number;
  offset: number;
  onOffset: (o: number) => void;
  units: UnitSystem;
  expanded: boolean;
  onExpanded: (e: boolean) => void;
  style: { left: number; right: number; bottom: number };
  pause?: Pause | null;
  /** Preview the drive at the selected departure (the dock's play button). */
  onPreview: () => void;
  previewing: boolean;
  /** The km under the pointer on the chart's trip line, for the map's playhead. */
  onHoverKm: (km: number | null) => void;
}

/**
 * Desktop: time lives on the map. The dock holds the departure scrubber, right under the route it
 * re-colours, and opens upward into the time-distance chart (or the 3D landscape).
 */
export function TimeDock({ plan, journeyIndex, offset, onOffset, units, expanded, onExpanded, style, pause = null, onPreview, previewing, onHoverKm }: Readonly<TimeDockProps>) {
  const reduce = useReducedMotion();
  return (
    <motion.section
      aria-label="Departure time"
      className="glass absolute z-20 flex flex-col overflow-hidden rounded-[26px]"
      style={style}
      initial={reduce ? false : { opacity: 0, y: 60 }}
      animate={{ opacity: 1, y: 0, height: expanded ? DOCK_H.expanded : DOCK_H.collapsed }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, y: 60, transition: { duration: 0.3, ease: EASE.depart } }}
      transition={{ ...SPRING.travel, opacity: { duration: 0.3 } }}
    >
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="chart"
            className="min-h-0 flex-1 px-3 pt-3"
            initial={reduce ? false : { opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16, transition: { duration: 0.18 } }}
            transition={{ ...SPRING.settle, delay: reduce ? 0 : 0.12 }}
          >
            <Suspense fallback={<div className="shimmer h-full rounded-2xl" />}>
              <TripView plan={plan} journeyIndex={journeyIndex} offset={offset} onOffset={onOffset} units={units} pause={pause} onHoverKm={onHoverKm} />
            </Suspense>
          </motion.div>
        )}
      </AnimatePresence>
      <div className={`shrink-0 px-5 pb-3 pt-3.5 ${expanded ? 'border-t border-line-2' : ''}`}>
        <DepartureStrip
          bare
          plan={plan}
          journeyIndex={journeyIndex}
          offset={offset}
          onOffset={onOffset}
          units={units}
          onPreview={onPreview}
          previewing={previewing}
          actions={
            <button
              type="button"
              onClick={() => {
                sfx.dock(!expanded);
                onExpanded(!expanded);
              }}
              aria-expanded={expanded}
              className="press inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:bg-raised hover:text-ink"
            >
              <motion.span animate={{ rotate: expanded ? 180 : 0 }} transition={SPRING.snap} className="grid place-items-center">
                <CaretUpIcon size={12} weight="bold" />
              </motion.span>
              {expanded ? 'Hide the forecast' : 'See it on the forecast'}
            </button>
          }
        />
      </div>
    </motion.section>
  );
}
