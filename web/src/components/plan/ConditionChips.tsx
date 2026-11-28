import { ArrowUpRightIcon, DropIcon, FireIcon, HurricaneIcon, MountainsIcon, PulseIcon, SnowflakeIcon, SignpostIcon, type Icon } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useId, useState, type ReactNode } from 'react';
import { cycloneTiming, etaFromReadings, type CycloneTiming, type HazardKind, type RouteHazard } from '../../domain/hazards';
import type { Journey } from '../../domain/journey';
import type { RiskLevel } from '../../domain/modes';
import { PASS_BY_ID } from '../../domain/passes';
import type { Evaluation, Plan } from '../../domain/window';
import type { HazardsState } from '../../hooks/useHazards';
import { clockParts, distance, type UnitSystem } from '../../lib/format';
import { EASE } from '../../lib/motion';
import { riskVar } from '../../lib/riskStyle';
import { sfx } from '../../sound';
import type { MapFocus } from '../map/RouteMap';

const HAZARD_ICON: Record<HazardKind, Icon> = {
  cyclone: HurricaneIcon,
  flood: DropIcon,
  wildfire: FireIcon,
  earthquake: PulseIcon,
  volcano: MountainsIcon,
  drought: DropIcon,
};

/** At most this many alert chips; the rest are counted in the credit line. */
const SHOWN = 3;

interface Chip {
  id: string;
  icon: Icon;
  label: string;
  /** Null for a note that isn't a condition (a pass the route was sent around). */
  level: RiskLevel | null;
  /** Opens on its own: a storm you'd be inside, a pass that's shut. */
  urgent: boolean;
  detail: ReactNode;
}

export interface ConditionChipsProps {
  plan: Plan;
  evaluation: Evaluation;
  hazards: HazardsState;
  units: UnitSystem;
  onFocus: (at: MapFocus | null) => void;
}

/**
 * What the road has that the forecast grid doesn't: official alerts (GDACS) touching the route,
 * seasonal passes that may be shut when you reach them, and passes the route was sent around. Each
 * is a chip inside the answer; tapping one opens what it means, read for the selected departure.
 */
export function ConditionChips(p: Readonly<ConditionChipsProps>) {
  const id = useId();
  const reduce = useReducedMotion();
  const chips = chipsFor(p);
  const firstUrgent = chips.find((c) => c.urgent)?.id ?? null;
  const [open, setOpen] = useState<{ id: string | null; touched: boolean }>({ id: null, touched: false });
  const openId = open.touched ? open.id : firstUrgent;
  if (!chips.length) return null;
  const shown = chips.find((c) => c.id === openId) ?? null;

  return (
    <div className="mt-4">
      <ul className="flex flex-wrap gap-1.5" aria-label="On this road">
        {chips.map((c) => {
          const on = c.id === openId;
          const color = c.level === null ? 'var(--ink-3)' : riskVar(c.level);
          return (
            <li key={c.id}>
              <button
                type="button"
                aria-expanded={on}
                aria-controls={`${id}-detail`}
                onClick={() => {
                  sfx.tap();
                  setOpen({ id: on ? null : c.id, touched: true });
                }}
                className="press inline-flex min-h-11 items-center gap-2 rounded-full py-1 pl-1.5 pr-3.5 text-left text-[13px] font-medium text-ink"
                style={{
                  background: `color-mix(in srgb, ${color} ${on ? 16 : 10}%, transparent)`,
                  boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} ${on ? 55 : 30}%, transparent)`,
                }}
              >
                <span
                  className="grid size-7 shrink-0 place-items-center rounded-full"
                  style={{ background: `color-mix(in srgb, ${color} 22%, var(--raised))`, color: c.level === null ? 'var(--ink-2)' : `var(--risk-${c.level}-ink)` }}
                >
                  <c.icon size={14} weight="bold" aria-hidden />
                </span>
                {c.label}
              </button>
            </li>
          );
        })}
      </ul>
      <div id={`${id}-detail`}>
        <AnimatePresence initial={false} mode="wait">
          {shown && (
            <motion.div
              key={shown.id}
              initial={reduce ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: EASE.glide }}
              className="mt-3 border-l-2 pl-3 text-[13.5px] leading-relaxed text-ink-2"
              style={{ borderColor: shown.level === null ? 'var(--line)' : riskVar(shown.level) }}
            >
              {shown.detail}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function chipsFor({ plan, evaluation, hazards, units, onFocus }: Readonly<ConditionChipsProps>): Chip[] {
  const journey = plan.journeys[evaluation.journeyIndex]!;
  const chips: Chip[] = [];

  const hit = evaluation.readings.find((r) => r.checkpoint.passId && (r.assessment?.levels.closure ?? 0) > 0);
  if (hit) {
    const pass = PASS_BY_ID[hit.checkpoint.passId!]!;
    const shut = hit.assessment!.levels.closure === 4;
    const at = clockParts(hit.etaMs, plan.createdMs);
    const month = new Intl.DateTimeFormat(undefined, { month: 'long' }).format(hit.etaMs);
    const height = units === 'imperial' ? `${Math.round(pass.elevationM * 3.28084).toLocaleString()} ft` : `${pass.elevationM.toLocaleString()} m`;
    const day = at.day === 'Today' ? '' : at.day === 'Tomorrow' ? ' tomorrow' : ` on ${at.day}`;
    chips.push({
      id: `pass-${pass.id}`,
      icon: SnowflakeIcon,
      label: `${pass.name} ${shut ? 'likely shut' : 'may be shut'}`,
      level: shut ? 4 : 3,
      urgent: shut,
      detail: (
        <p className="max-w-[62ch]">
          {pass.name} ({height}) in {month}. You’d reach it around {at.time}
          {day}. It carries the {pass.road} road and is {pass.season}. Route engines don’t know when snow shuts it, so Payanam marks it{' '}
          {shut ? 'No-go' : 'Severe'}. Check BRO and local updates before you go.
        </p>
      ),
    });
  }

  for (const n of journey.closures ?? []) {
    const name = PASS_BY_ID[n.passId]?.name ?? 'That pass';
    chips.push({
      id: `closure-${n.passId}`,
      icon: SignpostIcon,
      label: n.viaName ? `Around ${name}` : `${name} not offered`,
      level: null,
      urgent: false,
      detail: (
        <p className="max-w-[62ch]">
          {n.viaName ? `${name} is shut for the season, so this route uses the ${n.viaName}.` : `${name} is shut for the season, so that way isn’t offered.`}
        </p>
      ),
    });
  }

  if (hazards.status === 'ready' && hazards.journey.id === journey.id && hazards.hazards.length) {
    const eta = etaFromReadings(evaluation.readings);
    const shown = hazards.hazards.slice(0, SHOWN);
    const more = hazards.hazards.length - shown.length;
    for (const h of shown) {
      const timing = h.kind === 'cyclone' && h.onRoute ? cycloneTiming(h, journey, eta) : null;
      const level = levelFor(h, timing);
      const focus = timing?.kind === 'in-zone' ? timing.at : h.at;
      chips.push({
        id: `hazard-${h.id}`,
        icon: HAZARD_ICON[h.kind],
        label: eyebrow(h, timing),
        level,
        urgent: h.onRoute && h.alert !== 'Green' && timing?.kind !== 'clear',
        detail: (
          <>
            <p className="font-medium text-ink">{h.name || 'GDACS alert'}</p>
            <p className="mt-1 max-w-[62ch]">{body(h, timing, journey, plan.createdMs, units)}</p>
            {h.severityText && <p className="mt-1 text-ink-3">GDACS: {h.severityText}.</p>}
            <p className="mt-1.5 flex flex-wrap items-center gap-x-4 font-medium">
              <button type="button" onClick={() => onFocus(focus)} className="press min-h-11 text-ink underline decoration-line underline-offset-2 hover:decoration-ink">
                Show on the map
              </button>
              <a href={h.reportUrl} target="_blank" rel="noreferrer" className="group inline-flex min-h-11 items-center gap-1 text-ink-2 hover:text-ink">
                GDACS report
                <ArrowUpRightIcon size={12} weight="bold" aria-hidden className="transition-transform duration-200 group-hover:-translate-y-px group-hover:translate-x-px" />
              </a>
            </p>
            <p className="mt-1 text-[13px] text-ink-3">
              {more > 0 ? `${more} more ${more === 1 ? 'alert' : 'alerts'} near this road. ` : ''}
              Alerts from GDACS, the Global Disaster Alert and Coordination System of the UN and the European Commission. Confirm with official sources before you go.
            </p>
          </>
        ),
      });
    }
  }
  return chips;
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
  return `${what[h.kind]}, ${h.alert.toLowerCase()}`;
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
