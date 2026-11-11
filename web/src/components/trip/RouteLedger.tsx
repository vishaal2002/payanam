import {
  CloudLightningIcon,
  FactoryIcon,
  ChargingStationIcon,
  GasPumpIcon,
  MoonStarsIcon,
  MountainsIcon,
  ThermometerHotIcon,
  type Icon,
} from '@phosphor-icons/react';
import { motion, useReducedMotion } from 'motion/react';
import { aqiBand } from '../../api/airQuality';
import { lensLevel, type Lens } from '../../domain/lenses';
import { PASS_BY_ID } from '../../domain/passes';
import { RISK_LEVELS, type RiskLevel } from '../../domain/modes';
import { FACTOR_LABEL } from '../../domain/verdict';
import type { Supply } from '../../domain/supply';
import type { Evaluation, Plan } from '../../domain/window';
import type { StopsState } from '../../hooks/useStops';
import { distance, temperature, type UnitSystem } from '../../lib/format';
import { riskVar } from '../../lib/riskStyle';
import { sfx } from '../../sound';

interface RouteLedgerProps {
  plan: Plan;
  evaluation: Evaluation;
  lens: Lens;
  onLens: (lens: Lens) => void;
  stops: StopsState;
  /** The same stops, checked against their hours at your ETA. */
  supply: Supply | null;
  units: UnitSystem;
}

type Row = { id: Exclude<Lens, 'all'>; label: string; icon: Icon };

const ROWS: Row[] = [
  { id: 'sky', label: 'Sky', icon: CloudLightningIcon },
  { id: 'air', label: 'Air', icon: FactoryIcon },
  { id: 'light', label: 'Light', icon: MoonStarsIcon },
  { id: 'heat', label: 'Heat', icon: ThermometerHotIcon },
  { id: 'land', label: 'Land', icon: MountainsIcon },
];

/** One sentence per lens, from what the traveller actually meets on this departure. */
function describe(id: Row['id'], plan: Plan, e: Evaluation, units: UnitSystem): string {
  const rs = e.readings.filter((r) => r.conditions && r.assessment);
  const total = plan.journeys[e.journeyIndex]!.distanceKm;
  switch (id) {
    case 'sky': {
      const worst = rs.reduce<(typeof rs)[number] | null>((w, r) => (lensLevel(r.assessment, 'sky')! > (w ? lensLevel(w.assessment, 'sky')! : 0) ? r : w), null);
      if (!worst) return 'Clear skies the whole way';
      const f = (['thunder', 'rain', 'snow', 'wind', 'visibility'] as const).find((k) => worst.assessment!.levels[k] === lensLevel(worst.assessment, 'sky'));
      return `${f ? FACTOR_LABEL[f][0]!.toUpperCase() + FACTOR_LABEL[f].slice(1) : 'Weather'} from ${distance(worst.checkpoint.km, units)}`;
    }
    case 'air': {
      if (!plan.coverage.air) return 'Air-quality forecast unavailable';
      const aqis = rs.map((r) => r.conditions!.aqi).filter((v): v is number => v !== null);
      if (!aqis.length) return 'Beyond the air-quality forecast';
      const max = Math.max(...aqis);
      return `AQI up to ${max} (${aqiBand(max).toLowerCase()}, est.)`;
    }
    case 'light': {
      const darkKm = rs.filter((r) => !r.conditions!.isDay).reduce((s, r) => s + r.checkpoint.spanKm, 0);
      const glareKm = rs.filter((r) => r.assessment!.levels.glare > 0).reduce((s, r) => s + r.checkpoint.spanKm, 0);
      const parts: string[] = [];
      if (glareKm >= 0.5) parts.push(`${distance(glareKm, units)} into a low sun`);
      if (darkKm > total - 0.5) parts.push('all after dark');
      else if (darkKm >= 0.5) parts.push(`${distance(darkKm, units)} after dark`);
      if (!parts.length) return 'All in daylight';
      const text = parts.join(', ');
      return text[0]!.toUpperCase() + text.slice(1);
    }
    case 'heat': {
      if (!rs.length) return 'No forecast';
      const max = Math.max(...rs.map((r) => r.conditions!.feelsC));
      const min = Math.min(...rs.map((r) => r.conditions!.tempC));
      return min < 3 ? `Down to ${temperature(min, units)}` : `Feels up to ${temperature(max, units)}`;
    }
    case 'land': {
      const shut = rs.find((r) => r.assessment!.levels.closure > 0 && r.checkpoint.passId);
      if (shut) return `${PASS_BY_ID[shut.checkpoint.passId!]!.name} ${shut.assessment!.levels.closure === 4 ? 'likely shut' : 'may be shut'}`;
      if (!plan.coverage.terrain) return 'Terrain unavailable';
      const steepest = Math.max(0, ...plan.journeys[e.journeyIndex]!.checkpoints.map((c) => c.gradePct));
      if (steepest < 3) return 'Mostly level roads';
      const wet = rs.some((r) => r.assessment!.levels.ghat > 0);
      return `Grades to ${steepest.toFixed(0)}%${wet ? ', wet' : ', dry'}`;
    }
  }
}

export function RouteLedger({ plan, evaluation, lens, onLens, stops, supply, units }: Readonly<RouteLedgerProps>) {
  const reduce = useReducedMotion();
  const journey = plan.journeys[evaluation.journeyIndex]!;
  const total = journey.distanceKm;

  return (
    <section>
      <div className="mb-3 flex items-baseline justify-between">
        <h3 className="title text-ink">
          On this <em>road</em>
        </h3>
        {lens !== 'all' && (
          <button type="button" onClick={() => onLens('all')} className="press text-xs font-medium text-brand hover:underline">
            Show everything
          </button>
        )}
      </div>
      <p className="-mt-1.5 mb-3 text-[12px] text-ink-3">Tap a lens to colour the map by it.</p>
      <ul className="tile overflow-hidden rounded-[20px]">
        {ROWS.map(({ id, label, icon: RowIcon }, rowIndex) => {
          const levels = evaluation.readings.map((r) => lensLevel(r.assessment, id));
          const worst = levels.reduce<RiskLevel>((m, l) => (l !== null && l > m ? l : m), 0);
          const active = lens === id;
          return (
            <li key={id} className={rowIndex ? 'border-t border-line-2' : ''}>
              <button
                type="button"
                onClick={() => {
                  sfx.tap();
                  onLens(active ? 'all' : id);
                }}
                aria-pressed={active}
                className={`press relative grid w-full grid-cols-[2rem_1fr] items-center gap-x-3 px-3.5 py-3 text-left ${active ? 'bg-sunken' : 'hover:bg-sunken/60'}`}
              >
                {active && <motion.span layoutId="lens-edge" className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-ink" aria-hidden />}
                <span
                  className="row-span-2 grid size-8 place-items-center rounded-[10px]"
                  style={{ color: riskVar(worst), background: `color-mix(in srgb, ${riskVar(worst)} 13%, transparent)` }}
                >
                  <RowIcon size={17} weight="duotone" />
                </span>
                <span className="flex items-baseline justify-between gap-2 text-[13px]">
                  <span className="font-semibold text-ink">{label}</span>
                  <span className="truncate text-ink-2">{describe(id, plan, evaluation, units)}</span>
                </span>
                <span className="mt-1.5 flex h-[6px] gap-px overflow-hidden rounded-full" aria-label={`${label}: worst ${RISK_LEVELS[worst]}`}>
                  {evaluation.readings.map((r, i) => (
                    <motion.span
                      key={i}
                      className="h-full"
                      style={{ width: `${(r.checkpoint.spanKm / total) * 100}%`, background: riskVar(levels[i] ?? null), transformOrigin: 'left' }}
                      initial={reduce ? false : { scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ delay: rowIndex * 0.06 + (r.checkpoint.km / total) * 0.5, duration: 0.25 }}
                    />
                  ))}
                </span>
              </button>
            </li>
          );
        })}
        <SupportRow stops={stops} supply={supply} total={total} units={units} />
      </ul>
    </section>
  );
}

const STOP_LABEL = { fuel: 'fuel', ev: 'EV', hospital: 'hospital', food: 'food', toilets: 'toilet' } as const;

function SupportRow({ stops, supply, total, units }: Readonly<{ stops: StopsState; supply: Supply | null; total: number; units: UnitSystem }>) {
  let text = 'Looking up fuel, charging and hospitals…';
  const Icon = supply?.key === 'ev' ? ChargingStationIcon : GasPumpIcon;
  if (stops.status === 'error') text = 'Stops unavailable right now';
  const keyStops = supply ? supply.stops.filter((s) => s.kind === supply.key || (supply.key === 'fuel' && s.kind === 'ev')) : [];
  if (supply) {
    const main = keyStops.filter((s) => s.kind === supply.key).length;
    const ev = keyStops.length - main;
    const gap = supply.gap ? supply.gap.toKm - supply.gap.fromKm : 0;
    // Read at your ETA: a pump that's shut when you pass isn't part of the count that matters.
    const label = supply.key === 'ev' ? 'chargers' : STOP_LABEL[supply.key];
    text = `${main} ${label}${ev ? ` + ${ev} EV` : ''}${supply.closed ? `, ${supply.closed} shut then` : ''} · gap ${distance(gap, units)}${supply.beyondRange ? ', past your range' : ''}`;
  }
  const gap = supply?.gap ?? null;

  return (
    <li className="border-t border-line-2">
      <div className="grid grid-cols-[2rem_1fr] items-center gap-x-3 px-3.5 py-3">
        <span className="row-span-2 grid size-8 place-items-center rounded-[10px] bg-line-2 text-ink-2">
          <Icon size={17} weight="duotone" />
        </span>
        <span className="flex items-baseline justify-between gap-2 text-[13px]">
          <span className="font-semibold text-ink">Support</span>
          <span className={`truncate ${stops.status === 'loading' ? 'animate-pulse text-ink-3' : 'text-ink-2'}`}>{text}</span>
        </span>
        <span className="relative mt-1.5 h-[6px] rounded-full bg-line-2" aria-hidden>
          {gap && (
            <span
              className={`absolute inset-y-0 rounded-full ${supply?.beyondRange ? 'bg-risk-3/60' : 'bg-risk-1/50'}`}
              style={{ left: `${(gap.fromKm / total) * 100}%`, width: `${((gap.toKm - gap.fromKm) / total) * 100}%` }}
            />
          )}
          {keyStops.map((s) => (
            <span
              key={s.id}
              className={`absolute w-[2px] rounded-full ${s.open === false ? 'top-0 h-[6px] bg-ink-3/45' : 'top-[-2px] h-[10px] bg-ink'}`}
              style={{ left: `${(s.km / total) * 100}%` }}
              title={s.open === false ? 'Shut when you pass' : undefined}
            />
          ))}
        </span>
      </div>
    </li>
  );
}
