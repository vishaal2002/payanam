import { ArrowUpRightIcon, DropIcon, FireIcon, HurricaneIcon, MountainsIcon, PulseIcon, type Icon } from '@phosphor-icons/react';
import { motion, useReducedMotion } from 'motion/react';
import { cycloneTiming, etaFromReadings, type CycloneTiming, type HazardKind, type RouteHazard } from '../../domain/hazards';
import type { Journey } from '../../domain/journey';
import type { RiskLevel } from '../../domain/modes';
import type { Evaluation, Plan } from '../../domain/window';
import type { HazardsState } from '../../hooks/useHazards';
import { clockParts, distance, type UnitSystem } from '../../lib/format';
import { SPRING } from '../../lib/motion';
import { riskVar } from '../../lib/riskStyle';
import type { MapFocus } from '../map/RouteMap';

const ICONS: Record<HazardKind, Icon> = {
  cyclone: HurricaneIcon,
  flood: DropIcon,
  wildfire: FireIcon,
  earthquake: PulseIcon,
  volcano: MountainsIcon,
  drought: DropIcon,
};

/** At most this many cards; the rest are counted in the credit line. */
const SHOWN = 3;

export interface HazardAlertProps {
  plan: Plan;
  evaluation: Evaluation;
  hazards: HazardsState;
  units: UnitSystem;
  onFocus: (at: MapFocus | null) => void;
}

/**
 * Official alerts from GDACS that touch the selected route: a cyclone's wind zones, and floods,
 * fires and earthquakes close to the road. Cyclone zones are read at the hour you'd pass them on the
 * departure you're looking at. Renders nothing when nothing touches the route.
 */
export function HazardAlert({ plan, evaluation, hazards, units, onFocus }: Readonly<HazardAlertProps>) {
  const journey = plan.journeys[evaluation.journeyIndex];
  if (hazards.status !== 'ready' || !journey || hazards.journey.id !== journey.id || !hazards.hazards.length) return null;
  const eta = etaFromReadings(evaluation.readings);
  const shown = hazards.hazards.slice(0, SHOWN);
  const more = hazards.hazards.length - shown.length;

  return (
    <div className="space-y-2">
      {shown.map((h) => (
        <HazardCard
          key={h.id}
          hazard={h}
          timing={h.kind === 'cyclone' && h.onRoute ? cycloneTiming(h, journey, eta) : null}
          journey={journey}
          nowMs={plan.createdMs}
          units={units}
          onFocus={onFocus}
        />
      ))}
      <p className="px-1 text-[11.5px] leading-relaxed text-ink-3 [text-wrap:pretty]">
        {more > 0 ? `${more} more ${more === 1 ? 'alert' : 'alerts'} near this road. ` : ''}
        Alerts from{' '}
        <a href="https://www.gdacs.org/" target="_blank" rel="noreferrer" className="underline decoration-line-2 underline-offset-2 hover:text-ink">
          GDACS
        </a>
        , the Global Disaster Alert and Coordination System of the UN and the European Commission. Confirm with official sources
        before you go.
      </p>
    </div>
  );
}

function HazardCard({
  hazard: h,
  timing,
  journey,
  nowMs,
  units,
  onFocus,
}: Readonly<{ hazard: RouteHazard; timing: CycloneTiming | null; journey: Journey; nowMs: number; units: UnitSystem; onFocus: (at: MapFocus | null) => void }>) {
  const reduce = useReducedMotion();
  const level = levelFor(h, timing);
  const color = riskVar(level);
  const Glyph = ICONS[h.kind];
  const urgent = h.onRoute && h.alert !== 'Green' && timing?.kind !== 'clear';
  const focus = timing?.kind === 'in-zone' ? timing.at : h.at;

  return (
    <motion.section
      role={urgent ? 'alert' : undefined}
      aria-label={urgent ? undefined : h.name}
      initial={reduce ? false : { opacity: 0, y: -8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={SPRING.settle}
      className="relative overflow-hidden rounded-[22px] p-4 pl-[3.25rem]"
      style={{ background: `color-mix(in srgb, ${color} 9%, var(--raised))`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} 30%, transparent)` }}
    >
      <span className="absolute left-4 top-4 grid size-7 place-items-center rounded-full text-white" style={{ background: color }}>
        <Glyph size={15} weight="bold" />
      </span>
      <p className="font-mono text-[10.5px] uppercase tracking-[0.16em]" style={{ color }}>
        {eyebrow(h, timing)}
      </p>
      <h3 className="mt-1 text-[15px] font-semibold leading-snug tracking-[-0.01em] text-ink">{h.name || 'GDACS alert'}</h3>
      <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2 [text-wrap:pretty]">{body(h, timing, journey, nowMs, units)}</p>
      {h.severityText && <p className="mt-1 text-[12px] leading-relaxed text-ink-3">GDACS: {h.severityText}.</p>}
      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px] font-medium">
        <button type="button" onClick={() => onFocus(focus)} className="press min-h-8 text-ink underline decoration-line-2 underline-offset-2 hover:decoration-ink">
          Show on the map
        </button>
        <a
          href={h.reportUrl}
          target="_blank"
          rel="noreferrer"
          className="group inline-flex min-h-8 items-center gap-1 text-ink-2 hover:text-ink"
        >
          GDACS report
          <ArrowUpRightIcon size={12} weight="bold" className="transition-transform duration-200 group-hover:-translate-y-px group-hover:translate-x-px" />
        </a>
      </div>
    </motion.section>
  );
}

/** A storm's zone at the hour you'd pass sets the colour; a zone that's moved on by then is only a note. */
function levelFor(h: RouteHazard, timing: CycloneTiming | null): RiskLevel {
  if (timing?.kind === 'in-zone') return timing.band === 'Green' ? 3 : 4;
  if (timing?.kind === 'clear') return 1;
  return h.level;
}

function eyebrow(h: RouteHazard, timing: CycloneTiming | null): string {
  if (h.kind === 'cyclone') {
    if (timing?.kind === 'in-zone') return 'Cyclone on your road';
    if (h.onRoute) return timing?.kind === 'clear' ? 'Cyclone path crosses this road' : 'Cyclone on the route';
    return 'Cyclone near the route';
  }
  const what: Record<Exclude<HazardKind, 'cyclone'>, string> = {
    flood: 'Flood alert',
    wildfire: 'Fire near the road',
    earthquake: 'Earthquake near the road',
    volcano: 'Volcano alert',
    drought: 'Drought alert',
  };
  return `${what[h.kind]} · ${h.alert}`;
}

const KM_MI = 0.621371;
/** "km 140" or "mile 87": a point on the road, counted from the start. */
const mark = (km: number, u: UnitSystem) => (u === 'imperial' ? `mile ${Math.round(km * KM_MI)}` : `km ${Math.round(km)}`);

function when(ms: number, nowMs: number): string {
  const { time, day } = clockParts(ms, nowMs);
  if (day === 'Today') return `around ${time}`;
  if (day === 'Tomorrow') return `around ${time} tomorrow`;
  return `around ${time} on ${day}`;
}

function ago(ms: number, nowMs: number): string {
  if (!Number.isFinite(ms)) return '';
  const h = Math.max(0, Math.round((nowMs - ms) / 3_600_000));
  if (h < 1) return 'within the hour';
  if (h < 36) return `${h} ${h === 1 ? 'hour' : 'hours'} ago`;
  const d = Math.round(h / 24);
  return `${d} days ago`;
}

function body(h: RouteHazard, timing: CycloneTiming | null, journey: Journey, nowMs: number, u: UnitSystem): string {
  const span = h.toKm - h.fromKm > 3 ? `between ${mark(h.fromKm, u)} and ${mark(h.toKm, u)}` : `near ${mark(h.fromKm, u)}`;
  const away = h.distanceKm < 1 ? 'right by the road' : `${distance(h.distanceKm, u)} from the road`;
  switch (h.kind) {
    case 'cyclone': {
      if (h.zonesUnread) {
        return `Its centre is ${away} near ${mark(h.fromKm, u)}. Payanam couldn't read its wind zones, so it can't say whether they reach this road. Check the GDACS report.`;
      }
      if (!h.onRoute) {
        return `Its forecast path passes ${away} near ${mark(h.fromKm, u)}, but its wind zones miss this route for now. Forecast tracks shift, so check again before you go.`;
      }
      const zone = h.band?.label ?? 'wind';
      if (timing?.kind === 'in-zone') {
        const end = journey.distanceKm - timing.km < 1 ? 'as you arrive' : `near ${mark(timing.km, u)}`;
        return `On this departure you'd be inside its ${timing.label} wind zone ${end} ${when(timing.etaMs, nowMs)}, by the latest forecast. Its ${zone} zone covers the road ${span}.`;
      }
      if (timing?.kind === 'clear') {
        return `Its ${zone} zone covers the road ${span}, but by the latest forecast the storm's winds aren't there at the hours you'd pass on this departure.`;
      }
      return `Its ${zone} zone covers the road ${span}. The forecast doesn't reach the hours you'd be there, so check again before you go.`;
    }
    case 'flood':
      return `GDACS reports flooding ${away} ${span}. Low bridges and causeways can be shut; check local closures before you go.`;
    case 'wildfire':
      return `A forest fire is burning ${away} ${span}. Smoke can cut visibility, and roads near the fire can be closed.`;
    case 'earthquake': {
      const t = ago(h.fromMs, nowMs);
      return `It struck ${away} ${span}${t ? `, ${t}` : ''}. Landslides and damaged bridges can close roads after a quake.`;
    }
    default:
      return `GDACS reports it ${away} ${span}.`;
  }
}
