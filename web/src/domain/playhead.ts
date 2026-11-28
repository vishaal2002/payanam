/**
 * Where you are on the road at a moment, and when you reach a point: the playhead the map, the strip
 * and the preview share. Read from the evaluation's own checkpoint times, so a break taken on the way
 * holds the playhead still for its length instead of smearing it across the next stretch.
 */
import type { Journey } from './journey';
import { bearingDeg } from './sun';
import type { Evaluation } from './window';

export interface RoadPosition {
  lat: number;
  lng: number;
  /** Direction of travel, degrees clockwise from north. */
  headingDeg: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Index of the first path vertex at or beyond `km`. */
function vertexAtOrAfter(pathKm: readonly number[], km: number): number {
  let lo = 0;
  let hi = pathKm.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pathKm[mid]! < km) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function pointAt(j: Pick<Journey, 'path' | 'pathKm'>, km: number): { lat: number; lng: number } {
  const i = vertexAtOrAfter(j.pathKm, km);
  if (i === 0) return { lat: j.path[0]![0], lng: j.path[0]![1] };
  const k0 = j.pathKm[i - 1]!;
  const k1 = j.pathKm[i]!;
  const f = k1 > k0 ? clamp((km - k0) / (k1 - k0), 0, 1) : 0;
  const [aLat, aLng] = j.path[i - 1]!;
  const [bLat, bLng] = j.path[i]!;
  return { lat: aLat + (bLat - aLat) * f, lng: aLng + (bLng - aLng) * f };
}

/** Heading is read across this much road either side, so a kink at one vertex doesn't spin the auto. */
const HEADING_REACH_KM = 0.4;

/** The point `km` along the road (interpolated between path vertices), and which way the road runs there. */
export function positionAtKm(j: Pick<Journey, 'path' | 'pathKm'>, km: number): RoadPosition {
  const total = j.pathKm[j.pathKm.length - 1] ?? 0;
  const at = clamp(km, 0, total);
  const p = pointAt(j, at);
  const a = pointAt(j, Math.max(0, at - HEADING_REACH_KM));
  const b = pointAt(j, Math.min(total, at + HEADING_REACH_KM));
  const headingDeg = a.lat === b.lat && a.lng === b.lng ? 0 : bearingDeg(a, b);
  return { ...p, headingDeg };
}

type Timed = Pick<Evaluation, 'readings' | 'departMs' | 'arriveMs' | 'pause'>;

/** When you set off again from checkpoint `i`: its arrival, plus the break if it's taken there. */
const leaveMs = (e: Timed, i: number) => e.readings[i]!.etaMs + (e.pause?.atIndex === i ? e.pause.durationS * 1000 : 0);

/** When you reach `km` at this evaluation's departure (linear between checkpoints, the break honoured). */
export function timeAtKm(e: Timed, km: number): number {
  const r = e.readings;
  if (!r.length) return e.departMs;
  if (km <= r[0]!.checkpoint.km) return r[0]!.etaMs;
  for (let i = 1; i < r.length; i++) {
    const a = r[i - 1]!;
    const b = r[i]!;
    if (km <= b.checkpoint.km) {
      const span = b.checkpoint.km - a.checkpoint.km;
      const f = span > 0 ? (km - a.checkpoint.km) / span : 1;
      const from = leaveMs(e, i - 1);
      return from + f * (b.etaMs - from);
    }
  }
  return r[r.length - 1]!.etaMs;
}

/**
 * How far along the road you are at `ms`, clamped to the trip: 0 before you leave, the full length
 * after you arrive, and the break's checkpoint for as long as the break lasts.
 */
export function kmAtTime(e: Timed, ms: number): number {
  const r = e.readings;
  if (!r.length) return 0;
  if (ms <= r[0]!.etaMs) return r[0]!.checkpoint.km;
  for (let i = 1; i < r.length; i++) {
    const a = r[i - 1]!;
    const b = r[i]!;
    const from = leaveMs(e, i - 1);
    if (ms <= from) return a.checkpoint.km;
    if (ms <= b.etaMs) {
      const f = b.etaMs > from ? (ms - from) / (b.etaMs - from) : 1;
      return a.checkpoint.km + f * (b.checkpoint.km - a.checkpoint.km);
    }
  }
  return r[r.length - 1]!.checkpoint.km;
}

/**
 * The stretch of road each reading stands for, km: half-way to each neighbouring checkpoint (the same
 * split as `Checkpoint.spanKm`), from the start of the road to its end.
 */
export function readingBounds(readings: readonly { checkpoint: { km: number } }[]): { fromKm: number; toKm: number }[] {
  return readings.map((r, i) => {
    const km = r.checkpoint.km;
    const prev = readings[i - 1]?.checkpoint.km;
    const next = readings[i + 1]?.checkpoint.km;
    return { fromKm: prev === undefined ? km : (prev + km) / 2, toKm: next === undefined ? km : (km + next) / 2 };
  });
}
