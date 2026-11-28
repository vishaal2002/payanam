import { ArrowClockwiseIcon, ArrowRightIcon, CheckIcon, PencilSimpleIcon, WarningCircleIcon } from '@phosphor-icons/react';
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform, type MotionValue } from 'motion/react';
import { useEffect, useState } from 'react';
import { MODE_ORDER, MODES, type ModeId } from '../../domain/modes';
import type { PlanStage, PlanState } from '../../hooks/usePlan';
import { MODE_ICON } from '../../lib/modeIcons';
import { EASE, SPRING } from '../../lib/motion';
import { tripToSearch, type TripRequest } from '../../lib/trip';
import { MiniAuto } from '../brand/MiniAuto';
import { PRIMARY, QUIET } from '../trip/buttons';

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
/** A stage that runs longer than this owns up to it. */
const SLOW_MS = 20_000;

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

/** True once `stage` has lasted `SLOW_MS`; resets when the stage changes. */
function useSlow(stage: string): boolean {
  const [slow, setSlow] = useState<{ stage: string; slow: boolean }>({ stage, slow: false });
  useEffect(() => {
    const t = window.setTimeout(() => setSlow({ stage, slow: true }), SLOW_MS);
    return () => window.clearTimeout(t);
  }, [stage]);
  return slow.stage === stage && slow.slow;
}

/** How each mode reads in a sentence. */
const HOW: Record<ModeId, string> = { car: 'by car', truck: 'by truck', motorcycle: 'on a two-wheeler', bike: 'by bike', walk: 'on foot' };

const STAGES: { id: PlanStage | 'answer'; text: string }[] = [
  { id: 'routes', text: 'Finding up to three roads' },
  { id: 'forecast', text: 'Reading the hourly forecast at every checkpoint, for every departure in the next two days' },
  { id: 'answer', text: 'Choosing when to leave' },
];

/**
 * Loading, in the brand's own terms: the trip being planned, and the auto from the reveal driving a
 * line through a row of pulli, lighting each dot as it rolls over it. It covers the first half while
 * routes are found, waits there with the engine running, and drives on while the forecast is read.
 * Each stage is listed and ticked off; a stage that runs long says so.
 */
export function PlanLoader({ state }: Readonly<{ state: Extract<PlanState, { status: 'loading' }> }>) {
  const reduce = useReducedMotion();
  const forecast = state.stage === 'forecast';
  const slow = useSlow(state.stage);
  const trip = state.trip;
  const ModeIcon = MODE_ICON[trip.mode];
  const current = STAGES.findIndex((s) => s.id === state.stage);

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
    <div className="space-y-4">
      <div className="rounded-[24px] bg-raised p-5 shadow-[inset_0_0_0_1px_var(--line-2),0_24px_48px_-32px_rgb(var(--shadow)/0.55)]">
        <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink-3">
          <ModeIcon size={14} weight="fill" aria-hidden /> Planning {HOW[trip.mode]}
        </p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-[17px] font-semibold tracking-[-0.01em] text-ink">
          {trip.from.name}
          <ArrowRightIcon size={14} weight="bold" className="self-center text-ink-3" aria-label="to" />
          {trip.to.name}
        </p>

        <div className="relative mt-4" style={{ aspectRatio: `${W} / ${H}` }} aria-hidden>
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

        <ol role="status" aria-live="polite" className="mt-4 space-y-2">
          {STAGES.map((s, i) => {
            const done = i < current;
            const now = i === current;
            return (
              <li key={s.id} className={`flex gap-2.5 text-[14px] leading-snug ${now ? 'font-medium text-ink' : done ? 'text-ink-2' : 'text-ink-3'}`}>
                <span
                  className={`mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full ${done ? 'bg-ink text-bg' : now ? 'shadow-[inset_0_0_0_2px_var(--brand)]' : 'shadow-[inset_0_0_0_1.5px_var(--line)]'}`}
                  aria-hidden
                >
                  {done && <CheckIcon size={11} weight="bold" />}
                  {now && <span className={`size-1.5 rounded-full bg-brand ${reduce ? '' : 'animate-pulse'}`} />}
                </span>
                <span>
                  <span className="sr-only">{done ? 'Done: ' : now ? 'Now: ' : 'Next: '}</span>
                  {s.text}
                </span>
              </li>
            );
          })}
        </ol>
        <AnimatePresence initial={false}>
          {slow && (
            <motion.p
              initial={reduce ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={SPRING.settle}
              className="mt-3 text-[13px] leading-relaxed text-ink-2"
            >
              {forecast
                ? 'The forecast is taking longer than usual. Free weather servers slow down at busy times; Payanam keeps trying and falls back to a second source.'
                : 'Finding roads is taking longer than usual. The free routing server may be busy; Payanam keeps trying.'}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
      {/* The answer's shape, waiting for its words. */}
      <div className="space-y-3 px-1" aria-hidden>
        <div className="shimmer h-5 w-2/5 rounded" />
        <div className="shimmer h-3 w-full rounded" />
        <div className="shimmer h-3 w-4/5 rounded" />
      </div>
    </div>
  );
}

type Failure = 'route' | 'long' | 'same' | 'busy' | 'offline' | 'slow' | 'other';

/** What went wrong, from the planner's message (its services name themselves). */
function failureOf(message: string): Failure {
  if (/No route connects|could not find a route|^Routing/i.test(message)) return 'route';
  if (/over 6 days/i.test(message)) return 'long';
  if (/same place/i.test(message)) return 'same';
  if (/hourly limit/i.test(message)) return 'busy';
  if (/Couldn.t reach|connection/i.test(message)) return 'offline';
  if (/took too long/i.test(message)) return 'slow';
  return 'other';
}

const TITLE: Record<Failure, (t: TripRequest) => string> = {
  route: (t) => `No route ${HOW[t.mode]} from ${t.from.name} to ${t.to.name}`,
  long: () => 'Too long for the forecast',
  same: () => 'Start and destination are the same place',
  busy: () => 'The free service is at its limit',
  offline: () => 'No connection',
  slow: () => 'A service took too long',
  other: () => 'This trip couldn’t be planned',
};

export interface PlanErrorProps {
  state: Extract<PlanState, { status: 'error' }>;
  onRetry: () => void;
  onEdit: () => void;
  /** Plan the same trip another way. Without it, the link reloads the trip in that mode. */
  onSwitchMode?: (mode: ModeId) => void;
}

/** What failed, in plain words, and the fixes that could work: try again, change the trip, or another way of travelling. */
export function PlanError({ state, onRetry, onEdit, onSwitchMode }: Readonly<PlanErrorProps>) {
  const reduce = useReducedMotion();
  const failure = failureOf(state.message);
  const trip = state.trip;
  // Only ways that could change the answer: another road network for "no route", a faster one for "too long".
  const profile = MODES[trip.mode].profile;
  let others: ModeId[] = [];
  if (failure === 'route') others = MODE_ORDER.filter((m) => MODES[m].profile !== profile).slice(0, 2);
  else if (failure === 'long' && profile !== 'car') others = ['car'];
  const switchTo = (m: ModeId) => (onSwitchMode ? onSwitchMode(m) : window.location.assign(tripToSearch({ ...trip, mode: m })));

  return (
    <motion.div
      role="alert"
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={SPRING.settle}
      className="rounded-[24px] bg-raised p-5 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--risk-3)_30%,var(--line-2))]"
    >
      <WarningCircleIcon size={22} weight="fill" className="text-risk-3-ink" aria-hidden />
      <h2 className="title plan-title mt-3 text-ink">{TITLE[failure](trip)}</h2>
      <p className="mt-1.5 max-w-[62ch] text-[14px] leading-relaxed text-ink-2">{state.message}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {state.retryable && (
          <button type="button" onClick={onRetry} className={PRIMARY}>
            <ArrowClockwiseIcon size={14} weight="bold" aria-hidden /> Try again
          </button>
        )}
        {others.map((m, i) => {
          const Icon = MODE_ICON[m];
          return (
            <button key={m} type="button" onClick={() => switchTo(m)} className={state.retryable || i > 0 ? QUIET : PRIMARY}>
              <Icon size={14} weight="fill" aria-hidden /> Try {HOW[m]}
            </button>
          );
        })}
        <button type="button" onClick={onEdit} className={QUIET}>
          <PencilSimpleIcon size={13} weight="bold" aria-hidden /> Change the trip
        </button>
      </div>
    </motion.div>
  );
}
