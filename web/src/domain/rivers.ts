/**
 * Rivers the road crosses, and how much water GloFAS forecasts in each on the day you cross it.
 *
 * This is forecast river discharge from a global 5 km model, compared with the same model's flow for
 * today. It is not a flood level or a warning: a river "running twice today's flow" may still be well
 * inside its banks. The UI says so. Pure: no fetch, no React.
 */
import { dayLabel } from '../lib/format';
import type { Journey } from './journey';
import type { Evaluation } from './window';

export interface LatLng {
  lat: number;
  lng: number;
}

/** A mapped river line (an OSM `waterway=river` way). */
export interface RiverWay {
  id: number;
  /** '' when the river isn't named in the map. */
  name: string;
  geometry: LatLng[];
}

export interface Crossing {
  /** Stable within a route: way id and the km it's crossed at. */
  id: string;
  wayId: number;
  name: string;
  /** Distance from the start, km. */
  km: number;
  lat: number;
  lng: number;
  /**
   * Where to read the flow: the crossing itself and a point about 5 km along the river either way.
   * The model's 5 km cells don't always fall on the river; the cell carrying the most water does.
   */
  samples: LatLng[];
}

/** Daily forecast flow at a crossing, m³/s. Days start at local midnight. */
export interface RiverFlow {
  dayStartMs: number[];
  /** The forecast's central run. Null on days the model has nothing. */
  flow: (number | null)[];
  /** The wettest ensemble member, for "could reach". */
  max: (number | null)[];
}

export interface RiverCrossing extends Crossing {
  /** Null when no sample cell returned a flow. */
  flow: RiverFlow | null;
}

export type RiverStatus = 'rising' | 'falling' | 'steady' | 'beyond' | 'unknown';

export interface CrossingReading {
  crossing: RiverCrossing;
  /** When you reach the crossing at the selected departure. */
  etaMs: number;
  status: RiverStatus;
  /** Flow on the day you cross, m³/s (null when beyond the forecast or unknown). */
  flowAt: number | null;
  /** Flow today, m³/s. */
  flowToday: number | null;
  /** flowAt / flowToday, when both are known and today's isn't zero. */
  ratio: number | null;
  /** Index of the crossing day in `flow.dayStartMs`, or -1. */
  dayIndex: number;
}

/** A river must forecast at least this much water to be called rising, so a ditch doubling isn't news. */
export const MIN_RISING_M3S = 20;
export const RISING_RATIO = 1.5;
export const FALLING_RATIO = 1 / RISING_RATIO;
export const MAX_CROSSINGS = 10;

const KM_PER_DEG = 111.195;

/** Rough km between nearby points (equirectangular is plenty at this scale). */
function km(a: LatLng, b: LatLng): number {
  const x = (b.lng - a.lng) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  return Math.hypot(x, b.lat - a.lat) * KM_PER_DEG;
}

/** Where segments p1p2 and q1q2 cross: t along p, u along q, or null. Plain lat/lng is fine: crossing is affine-invariant. */
function intersect(p1: LatLng, p2: LatLng, q1: LatLng, q2: LatLng): { t: number; u: number } | null {
  const rx = p2.lng - p1.lng;
  const ry = p2.lat - p1.lat;
  const sx = q2.lng - q1.lng;
  const sy = q2.lat - q1.lat;
  const den = rx * sy - ry * sx;
  if (den === 0) return null;
  const qpx = q1.lng - p1.lng;
  const qpy = q1.lat - p1.lat;
  const t = (qpx * sy - qpy * sx) / den;
  const u = (qpx * ry - qpy * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
}

/** The point `distKm` along `line` from segment `seg` at fraction `u`, walking forward (dir 1) or back (-1). */
function alongLine(line: LatLng[], seg: number, u: number, distKm: number, dir: 1 | -1): LatLng {
  const a = line[seg]!;
  const b = line[seg + 1]!;
  let here: LatLng = { lat: a.lat + (b.lat - a.lat) * u, lng: a.lng + (b.lng - a.lng) * u };
  let left = distKm;
  let i = dir === 1 ? seg + 1 : seg;
  while (i >= 0 && i < line.length) {
    const next = line[i]!;
    const step = km(here, next);
    if (step >= left) {
      const f = step === 0 ? 0 : left / step;
      return { lat: here.lat + (next.lat - here.lat) * f, lng: here.lng + (next.lng - here.lng) * f };
    }
    left -= step;
    here = next;
    i += dir;
  }
  return here;
}

/** Cells for a bucket index over route segments. */
const CELL = 0.05;
const cellOf = (v: number) => Math.floor(v / CELL);

/**
 * Every place the road crosses a mapped river, deduplicated: braided channels and a river the road
 * crosses more than once within a few km count once. Named rivers are kept ahead of unnamed ones
 * when there are more than `max`; the result is in road order.
 */
export function findCrossings(journey: Pick<Journey, 'path' | 'pathKm'>, ways: RiverWay[], max = MAX_CROSSINGS): Crossing[] {
  const path = journey.path.map(([lat, lng]) => ({ lat, lng }));
  if (path.length < 2) return [];

  // Bucket road segments by the grid cells their bounding boxes touch.
  const buckets = new Map<string, number[]>();
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]!;
    const b = path[i + 1]!;
    for (let x = cellOf(Math.min(a.lng, b.lng)); x <= cellOf(Math.max(a.lng, b.lng)); x++) {
      for (let y = cellOf(Math.min(a.lat, b.lat)); y <= cellOf(Math.max(a.lat, b.lat)); y++) {
        const k = `${x}:${y}`;
        const list = buckets.get(k);
        if (list) list.push(i);
        else buckets.set(k, [i]);
      }
    }
  }

  const raw: Crossing[] = [];
  for (const way of ways) {
    const line = way.geometry;
    for (let s = 0; s < line.length - 1; s++) {
      const q1 = line[s]!;
      const q2 = line[s + 1]!;
      const tried = new Set<number>();
      for (let x = cellOf(Math.min(q1.lng, q2.lng)); x <= cellOf(Math.max(q1.lng, q2.lng)); x++) {
        for (let y = cellOf(Math.min(q1.lat, q2.lat)); y <= cellOf(Math.max(q1.lat, q2.lat)); y++) {
          for (const i of buckets.get(`${x}:${y}`) ?? []) {
            if (tried.has(i)) continue;
            tried.add(i);
            const hit = intersect(path[i]!, path[i + 1]!, q1, q2);
            if (!hit) continue;
            const at = journey.pathKm[i]! + hit.t * (journey.pathKm[i + 1]! - journey.pathKm[i]!);
            const lat = q1.lat + (q2.lat - q1.lat) * hit.u;
            const lng = q1.lng + (q2.lng - q1.lng) * hit.u;
            // About one model cell (0.05°) along the river either way.
            const reach = 0.05 * KM_PER_DEG;
            raw.push({
              id: `${way.id}@${at.toFixed(1)}`,
              wayId: way.id,
              name: way.name,
              km: at,
              lat,
              lng,
              samples: [{ lat, lng }, alongLine(line, s, hit.u, reach, 1), alongLine(line, s, hit.u, reach, -1)],
            });
          }
        }
      }
    }
  }
  raw.sort((a, b) => a.km - b.km);

  // One river crossed again within a few km (a meander, a braided bed, or the map splitting the river
  // into several ways) is one crossing; any two crossings closer than half a km are one bridge.
  const kept: Crossing[] = [];
  for (const c of raw) {
    const dup = kept.find(
      (k) =>
        Math.abs(k.km - c.km) < 0.5
        || (Math.abs(k.km - c.km) < 5 && (k.wayId === c.wayId || (c.name !== '' && k.name === c.name))),
    );
    if (!dup) kept.push(c);
    else if (!dup.name && c.name) kept[kept.indexOf(dup)] = { ...c, km: dup.km, id: dup.id };
  }

  if (kept.length <= max) return kept;
  const named = kept.filter((c) => c.name);
  const unnamed = kept.filter((c) => !c.name);
  return [...named, ...unnamed].slice(0, max).sort((a, b) => a.km - b.km);
}

/** When you reach `atKm`, from the evaluation's checkpoint times (linear between checkpoints). */
export function etaAtKm(evaluation: Pick<Evaluation, 'readings' | 'departMs' | 'arriveMs'>, atKm: number): number {
  const r = evaluation.readings;
  if (!r.length) return evaluation.departMs;
  if (atKm <= r[0]!.checkpoint.km) return r[0]!.etaMs;
  for (let i = 1; i < r.length; i++) {
    const a = r[i - 1]!;
    const b = r[i]!;
    if (atKm <= b.checkpoint.km) {
      const span = b.checkpoint.km - a.checkpoint.km;
      const f = span > 0 ? (atKm - a.checkpoint.km) / span : 0;
      return a.etaMs + f * (b.etaMs - a.etaMs);
    }
  }
  return r[r.length - 1]!.etaMs;
}

/** Index of the day containing `ms`, or -1 when it falls before the first day or after the last. */
export function dayIndexOf(flow: RiverFlow, ms: number): number {
  const days = flow.dayStartMs;
  if (!days.length || ms < days[0]!) return -1;
  for (let i = days.length - 1; i >= 0; i--) {
    if (ms >= days[i]!) {
      // The last day only covers 24 h.
      return i === days.length - 1 && ms >= days[i]! + 86_400_000 ? -1 : i;
    }
  }
  return -1;
}

/** Flow on the day you cross against today's flow, for one crossing at one departure. */
export function readCrossing(crossing: RiverCrossing, etaMs: number, nowMs: number): CrossingReading {
  const base = { crossing, etaMs, flowAt: null, flowToday: null, ratio: null, dayIndex: -1 };
  const f = crossing.flow;
  if (!f) return { ...base, status: 'unknown' };
  const today = dayIndexOf(f, nowMs);
  const dayIndex = dayIndexOf(f, etaMs);
  const flowToday = today >= 0 ? f.flow[today] ?? null : null;
  if (dayIndex < 0) return { ...base, flowToday, status: etaMs > nowMs ? 'beyond' : 'unknown' };
  const flowAt = f.flow[dayIndex] ?? null;
  if (flowAt === null || flowToday === null) return { ...base, flowToday, flowAt, dayIndex, status: 'unknown' };
  const ratio = flowToday > 0 ? flowAt / flowToday : null;
  let status: RiverStatus = 'steady';
  if (flowAt >= MIN_RISING_M3S && (ratio === null || ratio >= RISING_RATIO)) status = 'rising';
  else if (flowToday >= MIN_RISING_M3S && ratio !== null && ratio <= FALLING_RATIO) status = 'falling';
  return { crossing, etaMs, flowAt, flowToday, ratio, dayIndex, status };
}

/** Every crossing read at the selected departure, in road order. */
export function readCrossings(
  crossings: RiverCrossing[],
  evaluation: Pick<Evaluation, 'readings' | 'departMs' | 'arriveMs'>,
  nowMs: number,
): CrossingReading[] {
  return crossings.map((c) => readCrossing(c, etaAtKm(evaluation, c.km), nowMs));
}

/** "Godavari" from "Godavari River"; the map's name otherwise. */
export function riverName(name: string): string {
  const short = name.replace(/\s+(river|nadi|nala|nallah)$/i, '').trim();
  return short || name;
}

/** "The Godavari", or "A river at km 212" when the map doesn't name it. */
function subject(c: Crossing): string {
  if (!c.name) return `A river at km ${Math.round(c.km)}`;
  const short = riverName(c.name);
  // "The" reads naturally only before a Latin-script name.
  return /^[A-Za-z]/.test(short) ? `The ${short}` : short;
}

/** "today", "tomorrow", "on Fri". */
function onDay(ms: number, nowMs: number): string {
  const d = dayLabel(ms, nowMs);
  return d === 'Today' ? 'today' : d === 'Tomorrow' ? 'tomorrow' : `on ${d}`;
}

const times = (r: number) => (r >= 10 ? Math.round(r).toString() : r.toFixed(1).replace(/\.0$/, ''));

/** One plain line for the whole road. */
export function summarizeRivers(readings: CrossingReading[], nowMs: number): string {
  const n = readings.length;
  if (!n) return 'No mapped rivers on this road.';
  const head = `${n} ${n === 1 ? 'river' : 'rivers'} crossed`;
  const rising = readings
    .filter((r) => r.status === 'rising')
    .sort((a, b) => (b.ratio ?? Infinity) - (a.ratio ?? Infinity) || (b.flowAt ?? 0) - (a.flowAt ?? 0));
  if (!rising.length) {
    if (readings.every((r) => r.status === 'unknown')) return `${head}. No flow forecast for ${n === 1 ? 'it' : 'them'} right now.`;
    if (readings.some((r) => r.status === 'beyond') && !readings.some((r) => r.status === 'steady' || r.status === 'falling')) {
      return `${head}, beyond the river forecast for this departure.`;
    }
    return readings.some((r) => r.status === 'falling') ? `${head}, flows steady or falling.` : `${head}, flows steady.`;
  }
  const top = rising[0]!;
  const how = top.ratio === null ? 'is forecast to start running' : `is forecast to run ${times(top.ratio)} times today’s flow`;
  let line = `${head}. ${subject(top.crossing)} ${how} when you cross ${onDay(top.etaMs, nowMs)}.`;
  if (rising.length === 2) line += ` ${subject(rising[1]!.crossing)} is rising too.`;
  else if (rising.length > 2) line += ` ${rising.length - 1} more are rising too.`;
  return line;
}
