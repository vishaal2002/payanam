/**
 * "Open when you get there": every stop on the route checked against its opening hours at the
 * moment you'll reach it, on the place's own clock, for the departure you've picked. A stop that's
 * shut when you pass doesn't count, so the longest gap is the one you'll actually drive.
 */
import type { RoadStop } from '../api/stops';
import type { ModeId } from './modes';
import { isOpenAt, parseOpeningHours } from './openingHours';
import { elapsedAtKm } from './story';
import type { Evaluation, Plan } from './window';

export interface TimedStop extends RoadStop {
  km: number;
  etaMs: number;
  /** Open at your ETA; null when its hours aren't mapped or can't be read. */
  open: boolean | null;
}

export interface Gap {
  fromKm: number;
  toKm: number;
  /** The last usable stop before the gap; null when the gap starts at the door. */
  before: TimedStop | null;
}

export interface Supply {
  stops: TimedStop[];
  /** The supply that matters for this way of travelling. */
  key: 'fuel' | 'food';
  /** Key stops shut when you pass. */
  closed: number;
  /** Key stops whose hours say open when you pass. */
  confirmedOpen: number;
  gap: Gap | null;
}

/** Engines run on fuel (or charge); walkers and cyclists on food and water. */
export const supplyKey = (mode: ModeId): Supply['key'] => (mode === 'bike' || mode === 'walk' ? 'food' : 'fuel');

const isKey = (s: RoadStop, key: Supply['key']) => s.kind === key || (key === 'fuel' && s.kind === 'ev');

/** UTC offset of the forecast point nearest `km` on the selected route. */
function offsetAt(plan: Plan, journeyIndex: number, km: number): number {
  const cps = plan.journeys[journeyIndex]!.checkpoints;
  let best = 0;
  for (let i = 1; i < cps.length; i++) if (Math.abs(cps[i]!.km - km) < Math.abs(cps[best]!.km - km)) best = i;
  return plan.forecasts[plan.assignment.index[journeyIndex]![best]!]?.utcOffsetS ?? 0;
}

export function longestGap(stops: TimedStop[], distanceKm: number): Gap | null {
  const sorted = [...stops].sort((a, b) => a.km - b.km);
  let gap: Gap | null = null;
  let prevKm = 0;
  let prev: TimedStop | null = null;
  for (const s of [...sorted, null]) {
    const km = s ? s.km : distanceKm;
    if (!gap || km - prevKm > gap.toKm - gap.fromKm) gap = { fromKm: prevKm, toKm: km, before: prev };
    if (s) {
      prevKm = s.km;
      prev = s;
    }
  }
  return gap;
}

export function supplyFor(
  plan: Plan,
  evaluation: Evaluation,
  stops: (RoadStop & { km: number })[],
  mode: ModeId,
): Supply {
  const journey = plan.journeys[evaluation.journeyIndex]!;
  const timed = stops.map((s): TimedStop => {
    const etaMs = evaluation.departMs + elapsedAtKm(journey, s.km) * 1000;
    const local = etaMs + offsetAt(plan, evaluation.journeyIndex, s.km) * 1000;
    return { ...s, etaMs, open: isOpenAt(parseOpeningHours(s.hours), local) };
  });
  const key = supplyKey(mode);
  const keyStops = timed.filter((s) => isKey(s, key));
  return {
    stops: timed,
    key,
    closed: keyStops.filter((s) => s.open === false).length,
    confirmedOpen: keyStops.filter((s) => s.open === true).length,
    // Unknown hours count as usable: most Indian stations don't map hours, and most are open late.
    gap: longestGap(keyStops.filter((s) => s.open !== false), journey.distanceKm),
  };
}

/** Gaps at least this long make the story ("last open fuel for 84 km"), by key supply, km. */
export const NOTABLE_GAP_KM: Record<Supply['key'], number> = { fuel: 60, food: 12 };
