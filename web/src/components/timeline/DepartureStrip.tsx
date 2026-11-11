import { motion, useReducedMotion } from 'motion/react';
import { useId, useState } from 'react';
import { RISK_LEVELS } from '../../domain/modes';
import type { Plan } from '../../domain/window';
import { clock, dayLabel, hourLabel } from '../../lib/format';
import { riskVar } from '../../lib/riskStyle';

interface DepartureStripProps {
  plan: Plan;
  journeyIndex: number;
  offset: number;
  onOffset: (offset: number) => void;
}

const leaveText = (plan: Plan, o: number, ms: number) => (o === 0 ? 'Leave now' : `Leave ${clock(ms, plan.createdMs)}`);

/**
 * One bar per departure hour: colour is the worst condition you'd meet, height is the margin.
 * A native range input sits on top, so dragging, clicking and arrow keys all work.
 */
export function DepartureStrip({ plan, journeyIndex, offset, onOffset }: Readonly<DepartureStripProps>) {
  const id = useId();
  const reduce = useReducedMotion();
  const [hover, setHover] = useState<number | null>(null);
  const row = plan.evaluations[journeyIndex]!;
  const n = row.length;
  const rec = plan.recommended;
  const current = row[offset]!;

  if (n <= 1) {
    return (
      <p className="rounded-[18px] bg-raised p-4 text-sm text-ink-2 shadow-[inset_0_0_0_1px_var(--line-2)]">
        This trip uses the whole forecast, so only “leave now” can be checked.
      </p>
    );
  }

  const W = 100 / n;
  const ticks = row.filter((e) => e.offset >= 6 && new Date(e.departMs).getHours() % 6 === 0);
  const shown = hover === null ? null : row[hover];

  return (
    <section className="rounded-[22px] bg-raised p-4 pb-3 shadow-[inset_0_0_0_1px_var(--line-2)]">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={`${id}-label`} className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
          When to leave
        </h3>
        <span className="truncate font-mono text-xs tnum text-ink-2">
          {shown ? (
            <>
              {leaveText(plan, shown.offset, shown.departMs)} ·{' '}
              <span style={{ color: riskVar(shown.worst) }}>{RISK_LEVELS[shown.worst]}</span> · {shown.margin}
            </>
          ) : (
            leaveText(plan, offset, current.departMs)
          )}
        </span>
      </div>

      <div className="relative mt-5 h-24">
        <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {row.map((e) => {
            const h = 10 + (e.margin / 100) * 90;
            const active = e.offset === offset;
            // Quiet when it's fine, loud when it isn't: a calm hour shouldn't shout like a stormy one.
            let barOpacity = [0.42, 0.5, 0.68, 0.82, 0.9][e.worst]!;
            if (active) barOpacity = 1;
            else if (hover === e.offset) barOpacity = Math.min(1, barOpacity + 0.25);
            return (
              <motion.rect
                key={e.offset}
                x={e.offset * W + W * 0.14}
                width={W * 0.72}
                rx={0.7}
                initial={false}
                animate={{ y: 100 - h, height: h, opacity: barOpacity }}
                transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 220, damping: 24, delay: e.offset * 0.006 }}
                style={{ fill: riskVar(e.worst) }}
              />
            );
          })}
        </svg>
        <motion.div
          className="pointer-events-none absolute -bottom-1.5 -top-1.5 w-[3px] rounded-full bg-ink shadow-[0_0_0_3px_var(--raised)]"
          animate={{ left: `calc(${(offset + 0.5) * W}% - 1.5px)` }}
          transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 500, damping: 38 }}
          aria-hidden
        />
        {rec.journeyIndex === journeyIndex && (
          <div
            className="pointer-events-none absolute -top-5 -translate-x-1/2 rounded-[5px] bg-brand px-1.5 py-[1px] text-[9px] font-bold uppercase tracking-wider text-brand-ink"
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
          onChange={(e) => onOffset(Number(e.target.value))}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setHover(Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) / r.width) * n))));
          }}
          onPointerLeave={() => setHover(null)}
          aria-labelledby={`${id}-label`}
          aria-valuetext={`${leaveText(plan, offset, current.departMs)}. Worst conditions: ${RISK_LEVELS[current.worst]}. Margin ${current.margin}.`}
          className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
        />
      </div>

      {/* Daylight at the start of the trip for each departure: sun band vs night band. */}
      <div className="mt-2 flex h-[5px] overflow-hidden rounded-full" aria-hidden>
        {row.map((e) => (
          <span
            key={e.offset}
            className="h-full"
            style={{ width: `${W}%`, background: e.readings[0]?.conditions?.isDay === false ? 'var(--ink)' : 'var(--milestone)', opacity: e.readings[0]?.conditions?.isDay === false ? 0.7 : 0.85 }}
          />
        ))}
      </div>
      <div className="relative mt-1.5 h-5 text-[10px] text-ink-3" aria-hidden>
        <span className="absolute left-0 font-semibold text-ink-2">Now</span>
        {ticks.map((e) => {
          const midnight = new Date(e.departMs).getHours() === 0;
          return (
            <span
              key={e.offset}
              className="absolute -translate-x-1/2 whitespace-nowrap font-mono tnum"
              style={{ left: `${(e.offset + 0.5) * W}%` }}
            >
              {midnight ? <span className="font-sans font-semibold text-ink-2">{dayLabel(e.departMs, plan.createdMs)}</span> : hourLabel(e.departMs)}
            </span>
          );
        })}
      </div>
      <p className="mt-1 text-xs text-ink-3">Taller is calmer. The thin band shows day and night at departure.</p>
    </section>
  );
}
