import { PauseIcon, PlayIcon } from '@phosphor-icons/react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { RISK_LEVELS } from '../../domain/modes';
import type { Evaluation, Plan } from '../../domain/window';
import { clock, dayLabel, hourLabel } from '../../lib/format';
import { SPRING } from '../../lib/motion';
import { riskVar } from '../../lib/riskStyle';
import { sfx } from '../../sound';

interface DepartureStripProps {
  plan: Plan;
  journeyIndex: number;
  offset: number;
  onOffset: (offset: number) => void;
  /** Drawn straight onto a surface (the desktop dock) instead of its own tile. */
  bare?: boolean;
  /** Extra controls for the header row (the dock's expand toggle). */
  actions?: ReactNode;
}

/** Dots per column: a column fills with pulli as the margin grows. */
const ROWS = 8;
/** One frame of the sweep, per departure hour. */
const STEP_MS = 130;

const leaveText = (plan: Plan, o: number, ms: number) => (o === 0 ? 'Leave now' : `Leave ${clock(ms, plan.createdMs)}`);

/**
 * The departure window as a dot matrix: one column per departure hour, lit to its margin in the
 * colour of the worst condition you'd meet. A native range input sits on top, so dragging, clicking
 * and arrow keys all work. Play sweeps the window hour by hour, so the map's route re-colours like a
 * time-lapse of the weather moving across your road.
 */
export function DepartureStrip({ plan, journeyIndex, offset, onOffset, bare = false, actions }: Readonly<DepartureStripProps>) {
  const id = useId();
  const reduce = useReducedMotion();
  const [hover, setHover] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const row = plan.evaluations[journeyIndex]!;
  const late = (e: Evaluation) => plan.deadlineMs !== null && e.arriveMs > plan.deadlineMs;
  const n = row.length;
  const rec = plan.recommended;
  const current = row[offset]!;

  // The sweep reads the latest offset without restarting its timer.
  const live = useRef({ offset, onOffset, row });
  useEffect(() => {
    live.current = { offset, onOffset, row };
  }, [offset, onOffset, row]);
  useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(() => {
      const next = live.current.offset + 1;
      if (next > n - 1) {
        setPlaying(false);
        return;
      }
      live.current.onOffset(next);
      sfx.detent(live.current.row[next]!.worst);
    }, STEP_MS);
    return () => window.clearInterval(t);
  }, [playing, n]);

  if (n <= 1) {
    return (
      <p className={`text-sm text-ink-2 ${bare ? 'p-2' : 'tile rounded-[20px] p-4'}`}>
        This trip uses the whole forecast, so only “leave now” can be checked.
      </p>
    );
  }

  const ticks = row.filter((e) => e.offset >= 6 && new Date(e.departMs).getHours() % 6 === 0);
  const shown = hover === null ? null : row[hover];
  const W = 100 / n;

  const togglePlay = () => {
    sfx.tap();
    if (!playing && offset >= n - 1) onOffset(0);
    setPlaying((p) => !p);
  };

  return (
    <section className={bare ? '' : 'tile rounded-[20px] p-4 pb-3'} aria-labelledby={`${id}-label`}>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? 'Pause the sweep' : 'Play every departure in turn'}
          aria-pressed={playing}
          className="press grid size-9 shrink-0 place-items-center rounded-full bg-ink text-bg shadow-[0_8px_18px_-8px_rgb(var(--shadow)/0.7)] hover:scale-105"
        >
          {playing ? <PauseIcon size={14} weight="fill" /> : <PlayIcon size={14} weight="fill" className="translate-x-px" />}
        </button>
        <div className="min-w-0 flex-1">
          <h3 id={`${id}-label`} className="title text-ink">
            When <em>to leave</em>
          </h3>
          <p className="truncate font-mono text-[11.5px] tnum text-ink-2" aria-live="off">
            {shown ? (
              <>
                {leaveText(plan, shown.offset, shown.departMs)} · <span style={{ color: riskVar(shown.worst) }}>{RISK_LEVELS[shown.worst]}</span> ·{' '}
                {late(shown) ? 'arrives too late' : `margin ${shown.margin}`}
              </>
            ) : (
              <>
                {leaveText(plan, offset, current.departMs)} · <span style={{ color: riskVar(current.worst) }}>{RISK_LEVELS[current.worst]}</span> ·{' '}
                {late(current) ? 'arrives too late' : `margin ${current.margin}`}
              </>
            )}
          </p>
        </div>
        {actions}
      </div>

      <div className="relative mt-7" style={{ height: ROWS * 8 }}>
        <div className="absolute inset-0 flex" aria-hidden>
          {row.map((e) => {
            const active = e.offset === offset;
            const lit = Math.max(1, Math.round((e.margin / 100) * ROWS));
            // Quiet when it's fine, loud when it isn't: a calm hour shouldn't shout like a stormy one.
            let colOpacity = [0.55, 0.62, 0.78, 0.9, 0.95][e.worst]!;
            // "Arrive by": departures that get in too late fade right back.
            if (late(e)) colOpacity = 0.22;
            if (active) colOpacity = 1;
            else if (hover === e.offset) colOpacity = 1;
            return (
              <div key={e.offset} className="relative flex flex-1 flex-col-reverse items-center justify-between py-px" style={{ opacity: colOpacity }}>
                {active && (
                  <motion.span
                    layoutId={`${id}-col`}
                    className="absolute -inset-y-1.5 inset-x-0 rounded-full bg-ink/12 shadow-[inset_0_0_0_1.5px_var(--ink)]"
                    transition={reduce ? { duration: 0 } : SPRING.snap}
                  />
                )}
                {Array.from({ length: ROWS }, (_, k) => (
                  <span
                    key={k}
                    className="relative block aspect-square w-[min(5px,70%)] rounded-full transition-[background-color] duration-300"
                    style={{ background: k < lit ? riskVar(e.worst) : 'var(--line)', transitionDelay: reduce ? '0ms' : `${k * 22}ms` }}
                  />
                ))}
              </div>
            );
          })}
        </div>
        {rec.journeyIndex === journeyIndex && (
          <div
            className="pointer-events-none absolute -top-6 -translate-x-1/2 rounded-[6px] bg-brand px-1.5 py-[2px] text-[9px] font-bold uppercase tracking-wider text-brand-ink"
            style={{ left: `${(rec.offset + 0.5) * W}%` }}
            aria-hidden
          >
            Best
          </div>
        )}
        <input
          type="range"
          min={0}
          max={n - 1}
          step={1}
          value={offset}
          onChange={(e) => {
            const o = Number(e.target.value);
            sfx.detent(row[o]!.worst);
            onOffset(o);
          }}
          onPointerDown={() => setPlaying(false)}
          onKeyDown={() => setPlaying(false)}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setHover(Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) / r.width) * n))));
          }}
          onPointerLeave={() => setHover(null)}
          aria-labelledby={`${id}-label`}
          aria-valuetext={`${leaveText(plan, offset, current.departMs)}. Worst conditions: ${RISK_LEVELS[current.worst]}. Margin ${current.margin}.`}
          className="absolute -inset-y-2 inset-x-0 h-[calc(100%+16px)] w-full cursor-ew-resize opacity-0"
        />
      </div>

      {/* Daylight at the start of the trip for each departure: a sun pulli or an empty moon ring. */}
      <div className="mt-3 flex" aria-hidden>
        {row.map((e) => {
          const night = e.readings[0]?.conditions?.isDay === false;
          return (
            <span key={e.offset} className="flex flex-1 justify-center">
              <span
                className="block aspect-square w-[min(4px,60%)] rounded-full"
                style={night ? { boxShadow: 'inset 0 0 0 1px var(--ink-3)' } : { background: 'var(--milestone)' }}
              />
            </span>
          );
        })}
      </div>
      <div className="relative mt-1.5 h-4 text-[10px] text-ink-3" aria-hidden>
        <span className="absolute left-0 font-semibold text-ink-2">Now</span>
        {ticks.map((e) => {
          const midnight = new Date(e.departMs).getHours() === 0;
          return (
            <span key={e.offset} className="absolute -translate-x-1/2 whitespace-nowrap font-mono tnum" style={{ left: `${(e.offset + 0.5) * W}%` }}>
              {midnight ? <span className="font-sans font-semibold text-ink-2">{dayLabel(e.departMs, plan.createdMs)}</span> : hourLabel(e.departMs)}
            </span>
          );
        })}
      </div>
      {!bare && <p className="mt-2 text-[11.5px] text-ink-3">Fuller columns are calmer. Yellow dots are departures in daylight.</p>}
    </section>
  );
}
