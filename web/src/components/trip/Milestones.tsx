import { BedIcon, CoffeeIcon } from '@phosphor-icons/react';
import { motion, useReducedMotion } from 'motion/react';
import { lensLevel, type Lens } from '../../domain/lenses';
import { RISK_LEVELS } from '../../domain/modes';
import { FACTOR_LABEL } from '../../domain/verdict';
import type { Evaluation, Plan } from '../../domain/window';
import { clockParts, type UnitSystem } from '../../lib/format';
import { riskVar } from '../../lib/riskStyle';
import type { MapFocus } from '../map/RouteMap';

interface MilestonesProps {
  plan: Plan;
  evaluation: Evaluation;
  destination: string;
  lens: Lens;
  units: UnitSystem;
  onFocus: (at: MapFocus | null) => void;
}

/** "NH48" -> "NH 48" with the cap colour Indian milestones use for that class of road. */
function roadStyle(ref: string): { label: string; cap: string; capInk: string } {
  // Split class from number only where there is a number: NH48 -> NH 48, but GMLR stays GMLR.
  const m = /^([A-Z]+)\s*-?\s*(\d+[A-Z]*)$/.exec(ref.toUpperCase().trim());
  const label = m ? `${m[1]} ${m[2]}` : ref.toUpperCase().slice(0, 8);
  if (/^(NH|NE|AH)/i.test(ref)) return { label, cap: 'var(--milestone)', capInk: '#16181a' };
  if (/^SH/i.test(ref)) return { label, cap: 'var(--milestone-sh)', capInk: '#ffffff' };
  return { label: label || 'ROAD', cap: 'var(--line)', capInk: 'var(--ink-2)' };
}

const KM_MI = 0.621371;

export function Milestones({ plan, evaluation, destination, lens, units, onFocus }: Readonly<MilestonesProps>) {
  const reduce = useReducedMotion();
  const journey = plan.journeys[evaluation.journeyIndex]!;
  const place = destination.toUpperCase().slice(0, 12);
  const items = [
    ...evaluation.readings.map((r) => ({ kind: 'stone' as const, km: r.checkpoint.km, r })),
    ...journey.stops.map((s) => ({ kind: 'stop' as const, km: s.km + 0.001, s })),
  ].sort((a, b) => a.km - b.km);

  return (
    <section>
      <h3 className="mb-3 flex items-baseline justify-between gap-3">
        <span className="title text-ink">
          Milestones <em>you’ll pass</em>
        </span>
        <span className="text-xs text-ink-3">Scroll the road</span>
      </h3>
      <ol className="rail -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-3 pt-1 sm:-mx-5 sm:scroll-px-5 sm:px-5">
        {items.map((it, i) => {
          if (it.kind === 'stop') {
            const rest = it.s.kind === 'rest';
            const at = clockParts(evaluation.departMs + it.s.startS * 1000, plan.createdMs);
            return (
              <li key={`s${i}`} className="flex w-14 shrink-0 snap-start flex-col items-center justify-end pb-[46px] text-center text-[10px] text-ink-3">
                <span className="grid size-9 place-items-center rounded-full bg-line-2 text-ink-2">
                  {rest ? <BedIcon size={16} /> : <CoffeeIcon size={16} />}
                </span>
                <span className="mt-1 leading-tight">{rest ? '10 h rest' : 'Break'}</span>
                <span className="font-mono">{at.time}</span>
              </li>
            );
          }
          const { r } = it;
          const road = roadStyle(r.checkpoint.road);
          const left = Math.max(0, journey.distanceKm - r.checkpoint.km);
          const shown = units === 'imperial' ? left * KM_MI : left;
          const level = lensLevel(r.assessment, lens);
          const eta = clockParts(r.etaMs, plan.createdMs);
          const factor = r.assessment?.factor && r.assessment.level > 0 ? FACTOR_LABEL[r.assessment.factor] : null;
          return (
            <motion.li
              key={`c${i}`}
              className="w-[96px] shrink-0 snap-start"
              onMouseEnter={() => onFocus({ lat: r.checkpoint.lat, lng: r.checkpoint.lng })}
              onMouseLeave={() => onFocus(null)}
              whileHover={reduce ? undefined : { y: -4 }}
              initial={reduce ? false : { opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.4 }}
              transition={{ type: 'spring', stiffness: 260, damping: 24 }}
            >
              {/* The stone: rounded cap in road-class colour, white body with destination and distance. */}
              <div className="overflow-hidden rounded-t-[48px] rounded-b-[6px] bg-[#f6f4ee] text-center text-[#16181a] shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.12),0_10px_22px_-14px_rgb(var(--shadow)/0.7)]">
                <div className="flex h-[38px] items-end justify-center pb-1 text-[10px] font-bold tracking-wider" style={{ background: road.cap, color: road.capInk }}>
                  {road.label}
                </div>
                <div className="px-1.5 pb-2 pt-1.5">
                  <div className="truncate text-[9.5px] font-bold tracking-[0.06em]">{place}</div>
                  <div className="display text-[24px] leading-none">{Math.round(shown)}</div>
                  <div className="text-[9px] font-semibold">{units === 'imperial' ? 'MI' : 'KM'}</div>
                </div>
              </div>
              <div className="mt-2 text-center">
                <div className="font-mono text-[12px] font-medium tnum text-ink">{eta.time}</div>
                <div className="text-[10px] text-ink-3">{eta.day === 'Today' ? ' ' : eta.day}</div>
                <div
                  className="mx-auto mt-1 w-fit max-w-full truncate rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
                  style={{ color: riskVar(level), background: `color-mix(in srgb, ${riskVar(level)} 14%, transparent)` }}
                  title={factor ?? undefined}
                >
                  {level === null ? 'No forecast' : lens === 'all' && factor ? factor : RISK_LEVELS[level]}
                </div>
              </div>
            </motion.li>
          );
        })}
      </ol>
    </section>
  );
}
