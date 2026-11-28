import { ClockClockwiseIcon, PauseIcon, PlayIcon, StopIcon } from '@phosphor-icons/react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { boardLine } from '../../domain/answer';
import { RISK_LEVELS } from '../../domain/modes';
import type { Evaluation, Plan } from '../../domain/window';
import { dayLabel, hourLabel, type UnitSystem } from '../../lib/format';
import { SPRING } from '../../lib/motion';
import { riskVar } from '../../lib/riskStyle';
import { hourAxis, thinLabels } from '../../lib/timeAxis';
import { sfx } from '../../sound';
import { arrivesLate as late, riskInk, rowRuns, runLabel } from './stripRows';
import { useWidth } from './useWidth';

interface DepartureStripProps {
  plan: Plan;
  journeyIndex: number;
  offset: number;
  onOffset: (offset: number) => void;
  /** Drawn straight onto a surface (the desktop dock) instead of its own tile. */
  bare?: boolean;
  /** Extra controls for the header row (the dock's expand toggle). */
  actions?: ReactNode;
  units?: UnitSystem;
  /** Preview the drive: when given, the big play button plays the trip and the hour sweep moves aside. */
  onPreview?: () => void;
  previewing?: boolean;
}

/** Dots per column: a column fills with pulli as the margin grows. */
const ROWS = 8;
/** One frame of the sweep, per departure hour. */
const STEP_MS = 130;
/** Geist 12 px semibold, about this wide a character: for keeping band names apart. */
const LABEL_CHAR_PX = 7;

/** The one-line summary for a departure: its worst level, in an ink that reads as text, then the board line. */
export function Readout({ plan, e, units, className = '' }: Readonly<{ plan: Plan; e: Evaluation; units: UnitSystem; className?: string }>) {
  return (
    <p className={`font-mono text-[13px] leading-snug tnum text-ink-2 ${className}`}>
      <span className="font-semibold" style={{ color: riskInk(e.worst) }}>
        {RISK_LEVELS[e.worst]}
      </span>
      {' · '}
      {boardLine(plan, e, units)}
      {late(plan, e) && <span style={{ color: 'var(--risk-3-ink)' }}> · arrives too late</span>}
    </p>
  );
}

/** One line under the strip that says what the colours, heights and dots mean. */
export function StripLegend({ className = '', compact = false }: Readonly<{ className?: string; /** The dock: the margin note waits for wide screens. */ compact?: boolean }>) {
  return (
    <p className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-3 ${className}`}>
      <span className="inline-flex items-center gap-1.5">
        {[0, 1, 2, 3, 4].map((l) => (
          <span key={l} className="inline-flex items-center gap-1">
            <span className="block size-2 rounded-full" style={{ background: riskVar(l as 0) }} aria-hidden />
            <span>{RISK_LEVELS[l]}</span>
          </span>
        ))}
      </span>
      <span className={compact ? 'hidden xl:inline' : undefined}>Taller columns leave more margin</span>
      <span className="inline-flex items-center gap-1">
        <span className="block size-1.5 rounded-full bg-milestone" aria-hidden />
        Leaving in daylight
      </span>
    </p>
  );
}

/**
 * The departure window as a dot matrix: one column per departure hour, lit to its margin in the
 * colour of the worst condition you'd meet. Calm runs are drawn as labelled bands, and an hour axis
 * names the days. A native range input sits on top, so dragging, clicking and arrow keys all work.
 * Play previews the drive at the selected departure; "Play the hours" sweeps the window hour by
 * hour, so the route re-colours like a time-lapse of the weather moving across your road.
 */
export function DepartureStrip({ plan, journeyIndex, offset, onOffset, bare = false, actions, units = 'metric', onPreview, previewing = false }: Readonly<DepartureStripProps>) {
  const id = useId();
  const reduce = useReducedMotion();
  const [hover, setHover] = useState<number | null>(null);
  const [sweep, setSweep] = useState(false);
  // A preview takes over the map: the sweep makes way.
  const playing = sweep && !previewing;
  const setPlaying = setSweep;
  const [axisRef, axisW] = useWidth<HTMLDivElement>();
  const row = plan.evaluations[journeyIndex]!;
  const n = row.length;
  const current = row[offset]!;
  const runs = useMemo(() => rowRuns(plan, journeyIndex), [plan, journeyIndex]);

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
  }, [playing, n, setPlaying]);

  const colW = n > 0 ? axisW / n : 0;
  const ticks = useMemo(
    () =>
      axisW > 0
        ? hourAxis({
            anchorMs: plan.anchorMs,
            t0: 0,
            t1: n - 1,
            axisW,
            dayName: (ms) => dayLabel(ms, plan.createdMs),
            hourName: hourLabel,
            startLabel: 'Now',
            xOf: (t) => (t + 0.5) * colW,
          })
        : [],
    [plan.anchorMs, plan.createdMs, n, axisW, colW],
  );
  // Band names, and a lone "Best" when the recommended hour isn't inside a calm run. Best always wins a collision.
  const bandLabels = useMemo(() => {
    if (axisW <= 0) return [];
    const labels = runs.map((r) => ({ x: ((r.from + r.to + 1) / 2) * colW, text: runLabel(plan, row, r), priority: r.best ? 3 : 1 }));
    const recHere = plan.recommended.journeyIndex === journeyIndex;
    if (recHere && !runs.some((r) => r.best)) labels.push({ x: (plan.recommended.offset + 0.5) * colW, text: 'Best', priority: 3 });
    return thinLabels(labels, axisW, 12, LABEL_CHAR_PX);
  }, [runs, plan, row, axisW, colW, journeyIndex]);

  if (n <= 1) {
    return (
      <p className={`text-sm text-ink-2 ${bare ? 'p-2' : 'tile rounded-[20px] p-4'}`}>
        This trip uses the whole forecast, so only “leave now” can be checked.
      </p>
    );
  }

  const shown = hover === null ? current : row[hover]!;
  const W = 100 / n;
  const calmLevel = runs[0]?.level ?? 0;

  const toggleSweep = () => {
    sfx.tap();
    // The hours and the preview both drive the map: starting one ends the other.
    if (previewing) onPreview?.();
    if (!playing && offset >= n - 1) onOffset(0);
    setPlaying(!playing);
  };

  const primary = onPreview
    ? { onClick: onPreview, label: previewing ? 'Stop the preview' : 'Preview the drive at this departure', on: previewing }
    : { onClick: toggleSweep, label: playing ? 'Pause the sweep' : 'Play every departure in turn', on: playing };

  return (
    <section className={bare ? '' : 'tile rounded-[20px] p-4 pb-3'} aria-labelledby={`${id}-label`}>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={primary.onClick}
          aria-label={primary.label}
          aria-pressed={primary.on}
          className="press grid size-11 shrink-0 place-items-center rounded-full bg-ink text-bg shadow-[0_8px_18px_-8px_rgb(var(--shadow)/0.7)] hover:scale-105"
        >
          {primary.on ? (
            onPreview ? <StopIcon size={15} weight="fill" /> : <PauseIcon size={15} weight="fill" />
          ) : (
            <PlayIcon size={15} weight="fill" className="translate-x-px" />
          )}
        </button>
        <div className="min-w-0 flex-1">
          <h3 id={`${id}-label`} className="title text-ink">
            When <em>to leave</em>
          </h3>
          <Readout plan={plan} e={shown} units={units} className={bare ? 'truncate' : 'line-clamp-2'} />
        </div>
        {onPreview && (
          <button
            type="button"
            onClick={toggleSweep}
            aria-pressed={playing}
            className="press inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-ink-2 hover:bg-raised hover:text-ink"
          >
            {playing ? <PauseIcon size={13} weight="fill" /> : <ClockClockwiseIcon size={14} weight="bold" />}
            <span className="hidden xl:inline">{playing ? 'Stop the hours' : 'Play the hours'}</span>
            <span className="sr-only xl:hidden">{playing ? 'Stop the hours' : 'Play the hours'}</span>
          </button>
        )}
        {actions}
      </div>

      {/* Calm runs: their names over the columns, so the window reads before you scrub it. */}
      <div className="relative mt-2 h-5" aria-hidden>
        {bandLabels.map((l) => {
          const half = (l.text.length * LABEL_CHAR_PX) / 2 + 6;
          return (
            <span
              key={`${l.text}-${Math.round(l.x)}`}
              className={`absolute top-0 -translate-x-1/2 whitespace-nowrap rounded-[6px] px-1.5 py-px text-[12px] font-semibold leading-4 ${
                l.priority === 3 ? 'bg-brand text-brand-ink' : ''
              }`}
              style={{ left: Math.min(Math.max(l.x, half), axisW - half), color: l.priority === 3 ? undefined : riskInk(calmLevel) }}
            >
              {l.text}
            </span>
          );
        })}
      </div>

      <div ref={axisRef} className="relative mt-2" style={{ height: ROWS * 8 }}>
        <div className="absolute inset-0" aria-hidden>
          {runs.map((r) => (
            <span
              key={`${r.from}-${r.to}`}
              className="absolute -inset-y-1.5 rounded-[10px]"
              style={{
                left: `${r.from * W}%`,
                width: `${(r.to - r.from + 1) * W}%`,
                background: `color-mix(in srgb, ${riskVar(r.level as 0)} ${r.best ? 16 : 10}%, transparent)`,
                boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${riskVar(r.level as 0)} ${r.best ? 45 : 25}%, transparent)`,
              }}
            />
          ))}
        </div>
        <div className="absolute inset-0 flex" aria-hidden>
          {row.map((e) => {
            const active = e.offset === offset;
            const lit = Math.max(1, Math.round((e.margin / 100) * ROWS));
            // Quiet when it's fine, loud when it isn't: a calm hour shouldn't shout like a stormy one.
            let colOpacity = [0.55, 0.62, 0.78, 0.9, 0.95][e.worst]!;
            // "Arrive by": departures that get in too late fade right back.
            if (late(plan, e)) colOpacity = 0.22;
            if (active || hover === e.offset) colOpacity = 1;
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
            if (e.pointerType !== 'mouse') return;
            const r = e.currentTarget.getBoundingClientRect();
            setHover(Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) / r.width) * n))));
          }}
          onPointerLeave={() => setHover(null)}
          aria-labelledby={`${id}-label`}
          aria-valuetext={`${boardLine(plan, current, units)}. Worst conditions: ${RISK_LEVELS[current.worst]}.`}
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
      <div className="relative mt-1.5 h-4 text-[12px] leading-4 text-ink-3" aria-hidden>
        {ticks.map((t) => {
          const strong = t.priority >= 2;
          const w = t.text.length * 7.2;
          return (
            <span
              key={`${t.text}-${t.x}`}
              className={`absolute top-0 whitespace-nowrap ${strong ? 'font-semibold text-ink-2' : 'font-mono tnum'}`}
              style={{ left: Math.min(Math.max(0, t.x - w / 2), Math.max(0, axisW - w)) }}
            >
              {t.text}
            </span>
          );
        })}
      </div>
      <StripLegend className="mt-2" compact={bare} />
    </section>
  );
}
