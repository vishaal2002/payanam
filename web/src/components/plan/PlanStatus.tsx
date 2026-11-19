import { ArrowClockwiseIcon, PencilSimpleIcon, WarningCircleIcon } from '@phosphor-icons/react';
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform, type MotionValue } from 'motion/react';
import { useEffect } from 'react';
import type { PlanState } from '../../hooks/usePlan';
import { EASE, SPRING } from '../../lib/motion';
import { MiniAuto } from '../brand/MiniAuto';

const DOTS = 15;
/** The row of pulli, in the drawing's units: 300 wide, 72 tall, the road wavering around y = 52. */
const W = 300;
const H = 72;
const X0 = 10;
const SPAN = 280;
const STEP = SPAN / (DOTS - 1);
const roadY = (x: number) => 52 + Math.sin(((x - X0) / STEP) * 0.9) * 7;
const slopeDeg = (x: number) => (Math.atan(Math.cos(((x - X0) / STEP) * 0.9) * (0.9 / STEP) * 7) * 180) / Math.PI;
const ROAD = Array.from({ length: 71 }, (_, i) => {
  const x = X0 + (i / 70) * SPAN;
  return `${i ? 'L' : 'M'}${x.toFixed(1)} ${roadY(x).toFixed(2)}`;
}).join(' ');
/** Where each dot sits along the drive, 0 to 1. */
const AT = Array.from({ length: DOTS }, (_, i) => i / (DOTS - 1));

/** A pulli the auto has rolled over: it lights, with a little pop. */
function Dot({ i, progress }: Readonly<{ i: number; progress: MotionValue<number> }>) {
  const at = AT[i]!;
  const scale = useTransform(progress, [at - 0.012, at + 0.006, at + 0.03], [0, 1.35, 1]);
  const x = X0 + i * STEP;
  return (
    <>
      <circle cx={x} cy={roadY(x)} r={2} fill="var(--line)" />
      <motion.circle cx={x} cy={roadY(x)} r={3.2} fill="var(--brand)" stroke="var(--raised)" strokeWidth={1.5} style={{ scale, transformBox: 'fill-box', transformOrigin: 'center' }} />
    </>
  );
}

/**
 * Loading, in the brand's own terms: the auto from the reveal drives a line through a row of pulli,
 * lighting each dot as it rolls over it. It covers the first half while routes are found, waits
 * there with the engine running, and drives on while the forecast is read at each checkpoint.
 */
export function PlanLoader({ state }: Readonly<{ state: Extract<PlanState, { status: 'loading' }> }>) {
  const reduce = useReducedMotion();
  const forecast = state.stage === 'forecast';
  const text = forecast ? 'Reading the hourly forecast at every checkpoint' : `Finding roads from ${state.trip.from.name} to ${state.trip.to.name}`;

  const progress = useMotionValue(0);
  useEffect(() => {
    // A quick run to the stage's mark, then a slow creep, so a long wait never looks stuck.
    const [mark, creep] = forecast ? [0.88, 0.97] : [0.42, 0.5];
    if (reduce) {
      progress.set(creep);
      return;
    }
    let c = animate(progress, mark, { duration: 1.5, ease: EASE.glide });
    void c.then(() => {
      c = animate(progress, creep, { duration: 10, ease: 'easeOut' });
    });
    return () => c.stop();
  }, [forecast, reduce, progress]);

  const x = useTransform(progress, (p) => X0 + p * SPAN);
  const left = useTransform(x, (v) => `${(v / W) * 100}%`);
  const top = useTransform(x, (v) => `${(roadY(v) / H) * 100}%`);
  const rotate = useTransform(x, slopeDeg);
  const travel = useTransform(progress, (p) => p * 330);
  // A small hop over every dot it lights.
  const hop = useTransform(progress, (p) => AT.reduce((s, a) => s + Math.exp(-(((p - a) / 0.01) ** 2)), 0) * 0.35);

  return (
    <div role="status" aria-live="polite" className="space-y-4">
      <div className="tile overflow-hidden rounded-[20px] p-5">
        <div className="relative" style={{ aspectRatio: `${W} / ${H}` }} aria-hidden>
          <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full overflow-visible">
            <path d={ROAD} fill="none" stroke="var(--line-2)" strokeWidth={2} strokeLinecap="round" strokeDasharray="1 7" />
            <motion.path d={ROAD} fill="none" stroke="var(--brand)" strokeWidth={2} strokeLinecap="round" style={{ pathLength: progress }} />
            {AT.map((_, i) => (
              <Dot key={i} i={i} progress={progress} />
            ))}
          </svg>
          <motion.span className="absolute block" style={{ left, top, rotate, x: '-50%', y: '-95%', transformOrigin: '50% 95%' }}>
            <MiniAuto width={52} travel={travel} hop={hop} honk={forecast ? 1 : 0} />
          </motion.span>
        </div>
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
