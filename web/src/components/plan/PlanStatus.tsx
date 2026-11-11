import { ArrowClockwiseIcon, PencilSimpleIcon, WarningCircleIcon } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { PlanState } from '../../hooks/usePlan';
import { EASE, SPRING } from '../../lib/motion';

const DOTS = 15;

/**
 * Loading, in the brand's own terms: a line drawn through a row of pulli. The first half lights
 * while routes are found, the second while the forecast is read at each checkpoint.
 */
export function PlanLoader({ state }: Readonly<{ state: Extract<PlanState, { status: 'loading' }> }>) {
  const reduce = useReducedMotion();
  const forecast = state.stage === 'forecast';
  const text = forecast ? 'Reading the hourly forecast at every checkpoint' : `Finding roads from ${state.trip.from.name} to ${state.trip.to.name}`;
  const lit = forecast ? DOTS : Math.ceil(DOTS / 2);

  return (
    <div role="status" aria-live="polite" className="space-y-4">
      <div className="tile overflow-hidden rounded-[20px] p-5">
        <svg viewBox={`0 0 ${DOTS * 20} 40`} className="h-10 w-full" aria-hidden>
          {Array.from({ length: DOTS }, (_, i) => (
            <circle key={`g${i}`} cx={10 + i * 20} cy={20 + Math.sin(i * 0.9) * 8} r={2} fill="var(--line)" />
          ))}
          <motion.path
            d={Array.from({ length: DOTS }, (_, i) => `${i ? 'L' : 'M'}${10 + i * 20} ${(20 + Math.sin(i * 0.9) * 8).toFixed(1)}`).join(' ')}
            fill="none"
            stroke="var(--brand)"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: lit / DOTS }}
            transition={{ duration: reduce ? 0 : 1.6, ease: EASE.glide }}
          />
          {Array.from({ length: lit }, (_, i) => (
            <motion.circle
              key={`l${i}`}
              cx={10 + i * 20}
              cy={20 + Math.sin(i * 0.9) * 8}
              r={3.2}
              fill="var(--brand)"
              stroke="var(--raised)"
              strokeWidth={1.5}
              initial={reduce ? false : { scale: 0 }}
              animate={{ scale: 1 }}
              style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
              transition={{ ...SPRING.snap, delay: reduce ? 0 : (i % Math.ceil(DOTS / 2)) * 0.1 }}
            />
          ))}
        </svg>
        <div className="mt-4 h-[22px] overflow-hidden">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.p
              key={state.stage}
              className="truncate text-[14px] font-medium text-ink"
              initial={reduce ? false : { y: '100%', opacity: 0 }}
              animate={{ y: '0%', opacity: 1 }}
              exit={{ y: '-100%', opacity: 0 }}
              transition={SPRING.settle}
            >
              {text}
            </motion.p>
          </AnimatePresence>
        </div>
        <p className="mt-1 text-[12px] text-ink-3">{forecast ? 'Every departure in the next two days, at the hour you reach each stretch.' : 'Up to three alternatives, so the weather can choose between them.'}</p>
      </div>
      {/* The verdict's shape, waiting for its words. */}
      <div className="tile space-y-3 rounded-[20px] p-5" aria-hidden>
        <div className="shimmer h-3 w-14 rounded" />
        <div className="shimmer h-9 w-4/5 rounded-lg" />
        <div className="shimmer h-3 w-full rounded" />
        <div className="shimmer mt-5 h-12 w-full rounded-xl" />
      </div>
    </div>
  );
}

export function PlanError({ state, onRetry, onEdit }: Readonly<{ state: Extract<PlanState, { status: 'error' }>; onRetry: () => void; onEdit: () => void }>) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      role="alert"
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={SPRING.settle}
      className="rounded-[20px] p-5"
      style={{ background: 'color-mix(in srgb, var(--risk-3) 7%, var(--raised))', boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--risk-3) 28%, transparent)' }}
    >
      <WarningCircleIcon size={22} weight="fill" className="text-risk-3" aria-hidden />
      <p className="title mt-3 text-ink">This trip couldn’t be read.</p>
      <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-2 [text-wrap:pretty]">{state.message}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {state.retryable && (
          <button type="button" onClick={onRetry} className="press inline-flex min-h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-medium text-bg">
            <ArrowClockwiseIcon size={13} weight="bold" /> Try again
          </button>
        )}
        <button type="button" onClick={onEdit} className="press inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-line-2/60">
          <PencilSimpleIcon size={13} weight="bold" /> Change the trip
        </button>
      </div>
    </motion.div>
  );
}
