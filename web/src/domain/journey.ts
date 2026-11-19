import type { LngLat, RawRoute } from '../api/routing';
import type { ClosureNote } from './closure';
import type { TravelMode } from './modes';
import { passesOnPath } from './passes';
import { bearingDeg } from './sun';

export interface Checkpoint {
  index: number;
  /** Distance from the start, km. */
  km: number;
  /** Road length this checkpoint stands for (half-way to each neighbour), km. Sums to the route length. */
  spanKm: number;
  lat: number;
  lng: number;
  /** Seconds after departure the traveller reaches this point, stops included. */
  elapsedS: number;
  /** Road reference here (e.g. "NH48"), or '' if unnamed. */
  road: string;
  /** Steepest average gradient of the stretches either side, percent. Filled in once elevations load. */
  gradePct: number;
  /** Direction of travel here, degrees clockwise from north. */
  headingDeg: number;
  /** Ground elevation, m. Filled in once elevations load. */
  elevationM?: number;
  /** A seasonal mountain pass this checkpoint stands for (see `passes.ts`). */
  passId?: string;
}

export interface Stop {
  kind: 'break' | 'rest';
  km: number;
  /** Seconds after departure the stop begins. */
  startS: number;
  durationS: number;
}

export interface Journey {
  id: string;
  /** Routing engine order: 0 is its preferred route. */
  engineRank: number;
  summary: string;
  distanceKm: number;
  /** Moving time, s. */
  movingS: number;
  /** Door-to-door time including stops, s. */
  totalS: number;
  path: [lat: number, lng: number][];
  /** km from the start at each `path` vertex. */
  pathKm: number[];
  checkpoints: Checkpoint[];
  stops: Stop[];
  /** Seasonal mountain passes crossed, in order. */
  passes: { id: string; km: number }[];
  /** Shut passes this route was sent around, or that were dropped in favour of it. */
  closures?: ClosureNote[];
}

const EARTH_KM = 6371.0088;

export function haversineKm(a: LngLat, b: LngLat): number {
  const toRad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toRad;
  const dLng = (b[0] - a[0]) * toRad;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(a[1] * toRad) * Math.cos(b[1] * toRad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** At most this many checkpoints per route, so forecasts stay within the free tier. */
const MAX_CHECKPOINTS = 48;
const NICE_SPACINGS = [0.5, 1, 2, 5, 8, 10, 16, 20, 25, 40, 50, 80, 100, 160];

export function checkpointSpacingKm(distanceKm: number, minSpacingKm: number): number {
  const wanted = Math.max(minSpacingKm, distanceKm / MAX_CHECKPOINTS);
  return NICE_SPACINGS.find((s) => s >= wanted) ?? Math.ceil(wanted);
}

/** FMCSA single-driver rules: 30-min break after 8 h driving, 10-h rest after 11 h. */
const BREAK_AFTER_S = 8 * 3600;
const BREAK_S = 30 * 60;
const REST_AFTER_S = 11 * 3600;
const REST_S = 10 * 3600;

/** Driving-time marks at which stops fall, for a trip of `movingS`. */
export function hoursOfServiceStops(movingS: number): { atMovingS: number; kind: Stop['kind']; durationS: number }[] {
  const stops: { atMovingS: number; kind: Stop['kind']; durationS: number }[] = [];
  for (let shiftStart = 0; shiftStart < movingS; shiftStart += REST_AFTER_S) {
    const breakAt = shiftStart + BREAK_AFTER_S;
    const restAt = shiftStart + REST_AFTER_S;
    if (breakAt < movingS) stops.push({ atMovingS: breakAt, kind: 'break', durationS: BREAK_S });
    if (restAt < movingS) stops.push({ atMovingS: restAt, kind: 'rest', durationS: REST_S });
  }
  return stops;
}

/** Gradient at each checkpoint from elevations (m) at every checkpoint: steepest neighbouring stretch. */
export function withGrades(j: Journey, elevations: number[]): Journey {
  const cps = j.checkpoints;
  const grade = (a: number, b: number) => {
    const run = (cps[b]!.km - cps[a]!.km) * 1000;
    return run > 0 ? ((elevations[b]! - elevations[a]!) / run) * 100 : 0;
  };
  return {
    ...j,
    checkpoints: cps.map((cp, i) => {
      const before = i > 0 ? Math.abs(grade(i - 1, i)) : 0;
      const after = i < cps.length - 1 ? Math.abs(grade(i, i + 1)) : 0;
      return { ...cp, gradePct: Math.max(before, after), elevationM: elevations[i] };
    }),
  };
}

export function buildJourney(raw: RawRoute, mode: TravelMode, engineRank: number): Journey {
  const coords = raw.coordinates;
  const n = coords.length;

  // Cumulative distance and moving time at each vertex.
  const cumKm = new Float64Array(n);
  const cumS = new Float64Array(n);
  for (let i = 1; i < n; i++) cumKm[i] = cumKm[i - 1]! + haversineKm(coords[i - 1]!, coords[i]!);
  const geomKm = cumKm[n - 1] || 1;
  const movingS = raw.durationSeconds * mode.paceFactor;
  const segS = raw.segmentDurations;
  const segTotal = segS?.reduce((a, b) => a + b, 0) || 0;
  for (let i = 1; i < n; i++) {
    cumS[i] = segS && segTotal > 0
      ? cumS[i - 1]! + (segS[i - 1]! / segTotal) * movingS
      : (cumKm[i]! / geomKm) * movingS;
  }

  const stopsAt = mode.hoursOfService ? hoursOfServiceStops(movingS) : [];
  const elapsedAt = (moving: number) =>
    moving + stopsAt.reduce((sum, s) => (s.atMovingS < moving ? sum + s.durationS : sum), 0);

  // Interpolate a position along the path by distance.
  let cursor = 1;
  const at = (km: number) => {
    while (cursor < n - 1 && cumKm[cursor]! < km) cursor++;
    const k0 = cumKm[cursor - 1]!;
    const k1 = cumKm[cursor]!;
    const f = k1 > k0 ? Math.min(1, Math.max(0, (km - k0) / (k1 - k0))) : 0;
    const a = coords[cursor - 1]!;
    const b = coords[cursor]!;
    return {
      lng: a[0] + (b[0] - a[0]) * f,
      lat: a[1] + (b[1] - a[1]) * f,
      movingS: cumS[cursor - 1]! + (cumS[cursor]! - cumS[cursor - 1]!) * f,
    };
  };

  const spacing = checkpointSpacingKm(geomKm, mode.minSpacingKm);
  const marks: number[] = [];
  for (let km = 0; km < geomKm - spacing * 0.35; km += spacing) marks.push(km);
  marks.push(geomKm);

  const scale = raw.distanceMeters / 1000 / geomKm; // report the engine's distance, not ours
  const roadAt = (km: number) => {
    let ref = '';
    for (const r of raw.roads) {
      if (r.startKm > km) break;
      ref = r.ref;
    }
    return ref;
  };
  // Heading from a short stretch either side, so a bend at the mark doesn't swing it.
  const vertexAt = (km: number) => {
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cumKm[mid]! < km) lo = mid + 1;
      else hi = mid;
    }
    const [lng, lat] = coords[lo]!;
    return { lat, lng };
  };
  const reach = Math.min(1, spacing / 3);
  const headingAt = (km: number) =>
    bearingDeg(vertexAt(Math.max(0, km - reach)), vertexAt(Math.min(geomKm, km + reach)));

  const checkpoints: Checkpoint[] = marks.map((km, index) => {
    const prev = marks[index - 1] ?? km;
    const next = marks[index + 1] ?? km;
    const p = at(km);
    return {
      index,
      km: km * scale,
      spanKm: ((next - prev) / 2) * scale,
      lat: p.lat,
      lng: p.lng,
      elapsedS: elapsedAt(p.movingS),
      road: roadAt(km * scale),
      gradePct: 0,
      headingDeg: headingAt(km),
    };
  });

  const kmAtMoving = (moving: number) => {
    let i = 1;
    while (i < n - 1 && cumS[i]! < moving) i++;
    const s0 = cumS[i - 1]!;
    const s1 = cumS[i]!;
    const f = s1 > s0 ? (moving - s0) / (s1 - s0) : 0;
    return (cumKm[i - 1]! + (cumKm[i]! - cumKm[i - 1]!) * f) * scale;
  };
  const stops: Stop[] = stopsAt.map((s) => ({
    kind: s.kind,
    km: kmAtMoving(s.atMovingS),
    startS: elapsedAt(s.atMovingS),
    durationS: s.durationS,
  }));

  // Mark the checkpoint nearest each seasonal pass, so its closure is read at the hour you get there.
  const path: [number, number][] = coords.map(([lng, lat]) => [lat, lng]);
  const pathKm = Array.from(cumKm, (k) => k * scale);
  const passes = passesOnPath(path, pathKm).map(({ pass, km }) => {
    const nearest = checkpoints.reduce((b, cp) => (Math.abs(cp.km - km) < Math.abs(b.km - km) ? cp : b));
    nearest.passId = pass.id;
    return { id: pass.id, km };
  });

  return {
    id: `r${engineRank}`,
    engineRank,
    summary: raw.summary,
    distanceKm: raw.distanceMeters / 1000,
    movingS,
    totalS: elapsedAt(movingS),
    path,
    pathKm,
    checkpoints,
    stops,
    passes,
  };
}
