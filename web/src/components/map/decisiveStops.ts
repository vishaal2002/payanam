/**
 * Which stops earn a full pin on the map. Only the ones that decide something:
 * - the last open fuel (or charger, or food on foot) before a notable gap, and the first one after it;
 * - the hospital nearest the worst stretch of the departure you're looking at;
 * - the place a suggested break is taken (drawn as the break marker, so it's left out of the rest).
 * Everything else is a tick on the route that opens into a pin up close or on hover.
 */
import type { RiskLevel } from '../../domain/modes';
import { NOTABLE_GAP_KM, type Gap, type Supply, type TimedStop } from '../../domain/supply';

export type StopRole = 'before-gap' | 'after-gap' | 'hospital';

export interface DecisiveStop {
  stop: TimedStop;
  role: StopRole;
}

export interface StopSelection {
  decisive: DecisiveStop[];
  /** The rest, drawn as ticks on the route. */
  ticks: TimedStop[];
  /** The notable gap the pins bracket, km; null when there's no gap worth a pin. */
  gap: { fromKm: number; toKm: number } | null;
}

/** A hospital this close to either end is in the city you leave or reach: it doesn't need a pin. */
const END_KM = 3;

/** Only from Moderate up is the stretch worth pointing a hospital at. */
const HOSPITAL_FROM_LEVEL: RiskLevel = 1;

/**
 * The middle of the longest run of checkpoints at the trip's highest level, km. Null when the whole
 * way is Low or unread.
 */
export function worstStretchKm(points: readonly { km: number; level: RiskLevel | null }[]): number | null {
  let top = -1;
  for (const p of points) if (p.level !== null && p.level > top) top = p.level;
  if (top < HOSPITAL_FROM_LEVEL) return null;
  let best: { from: number; to: number } | null = null;
  let run: { from: number; to: number } | null = null;
  for (const p of points) {
    if (p.level === top) {
      run = run ? { from: run.from, to: p.km } : { from: p.km, to: p.km };
      if (!best || run.to - run.from > best.to - best.from) best = run;
    } else {
      run = null;
    }
  }
  return best ? (best.from + best.to) / 2 : null;
}

export interface StopSelectionInput {
  stops: readonly TimedStop[];
  /** The supply that matters for this way of travelling. */
  key: Supply['key'];
  /** The stops that supply it (a motorcycle on charge can use scooter chargers too). */
  keyStops: readonly TimedStop[];
  gap: Gap | null;
  /** Where the worst stretch is, km (see `worstStretchKm`). */
  worstKm: number | null;
  /** A stop hosting the suggested break: it gets the break marker instead. */
  breakStopId?: number | null;
  /** The route's length, km: hospitals at either end are left as ticks. */
  distanceKm?: number;
}

export function selectStops({ stops, key, keyStops, gap, worstKm, breakStopId = null, distanceKm = Infinity }: StopSelectionInput): StopSelection {
  const decisive: DecisiveStop[] = [];
  const notable = gap && gap.toKm - gap.fromKm >= NOTABLE_GAP_KM[key] ? gap : null;
  if (notable) {
    if (notable.before) decisive.push({ stop: notable.before, role: 'before-gap' });
    const after = keyStops
      .filter((s) => s.open !== false && s.km >= notable.toKm - 1e-6 && s.id !== notable.before?.id)
      .sort((a, b) => a.km - b.km)[0];
    if (after) decisive.push({ stop: after, role: 'after-gap' });
  }
  if (worstKm !== null) {
    let hospital: TimedStop | null = null;
    for (const s of stops) {
      if (s.kind !== 'hospital' || s.open === false) continue;
      if (!hospital || Math.abs(s.km - worstKm) < Math.abs(hospital.km - worstKm)) hospital = s;
    }
    if (hospital && hospital.km > END_KM && hospital.km < distanceKm - END_KM) decisive.push({ stop: hospital, role: 'hospital' });
  }
  const taken = new Set(decisive.map((d) => d.stop.id));
  if (breakStopId !== null) taken.add(breakStopId);
  return {
    decisive,
    ticks: stops.filter((s) => !taken.has(s.id)),
    gap: notable ? { fromKm: notable.fromKm, toKm: notable.toKm } : null,
  };
}
