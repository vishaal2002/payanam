/**
 * Official hazards on the route, from GDACS (the Global Disaster Alert and Coordination System, a
 * UN and European Commission framework). Pure: the feeds are parsed and tested against a journey
 * here, and fetched in `api/hazards.ts`.
 *
 * What counts as "on the route":
 *  - Cyclone: the road passes through one of GDACS's wind zones (60, 90 or 120 km/h). Zones are
 *    published for the storm's whole path and for each forecast time, so the timed zones can be read
 *    at the hour you'd pass (`cycloneTiming`). A storm whose track or cone comes near the road but
 *    whose zones miss it is reported at a lower level.
 *  - Flood (Orange or Red) within 50 km, wildfire (any level) within 25 km, earthquake (Orange or
 *    Red, last 3 days) within 100 km, volcano within 30 km. Droughts don't close roads; they're skipped.
 * Nothing is inferred beyond what GDACS publishes: if a storm's zones can't be read, the alert says
 * so and falls back to the distance from the storm's centre.
 */
import type { Journey } from './journey';
import type { RiskLevel } from './modes';

export type GdacsAlert = 'Green' | 'Orange' | 'Red';
export type HazardKind = 'cyclone' | 'flood' | 'wildfire' | 'earthquake' | 'volcano' | 'drought';

type Lnglat = [lng: number, lat: number];

export interface GdacsEvent {
  /** `${type}${eventid}`, unique across types. */
  id: string;
  kind: HazardKind;
  eventId: number;
  episodeId: number;
  name: string;
  alert: GdacsAlert;
  lat: number;
  lng: number;
  fromMs: number;
  toMs: number;
  /** GDACS's own severity line, e.g. "Tropical Storm (maximum wind speed of 83 km/h)". */
  severityText: string;
  reportUrl: string;
}

/** A wind zone: winds of at least `band`'s speed inside `rings` (outer ring first). */
export interface WindZone {
  band: GdacsAlert;
  /** "60 km/h", from GDACS's label where it gives one. */
  label: string;
  rings: Lnglat[][];
  /** The forecast time this zone stands for; null for the zone over the storm's whole path. */
  atMs: number | null;
}

export interface CycloneGeometry {
  /** Zones over the storm's whole path (past and forecast). */
  swath: WindZone[];
  /** Zones at each forecast time, ascending. `rings` is empty when winds don't reach the band then. */
  timed: WindZone[];
  /** The forecast track's segments. */
  track: Lnglat[][];
  /** The track's uncertainty cone, outer rings. */
  cone: Lnglat[][][];
}

export interface RouteHazard {
  id: string;
  kind: HazardKind;
  name: string;
  alert: GdacsAlert;
  /** On Payanam's scale, for colour and ordering. */
  level: RiskLevel;
  /** The road passes through the hazard's area (a wind zone, or within the distance that matters). */
  onRoute: boolean;
  /** Stretch of road affected, km from the start. */
  fromKm: number;
  toKm: number;
  /** Closest distance from the road to the hazard, km (0 inside a wind zone). */
  distanceKm: number;
  /** Where on the road it's closest, or where the zone starts. */
  at: { lat: number; lng: number };
  severityText: string;
  reportUrl: string;
  fromMs: number;
  /** Cyclones: the strongest swath zone the road crosses. */
  band?: { alert: GdacsAlert; label: string };
  /** Cyclones: the storm's zones couldn't be read; distance is from its centre. */
  zonesUnread?: boolean;
  /** Cyclones: zones by forecast time, for reading at the hour you'd pass. */
  timed?: WindZone[];
}

const BAND_KMH: Record<GdacsAlert, string> = { Green: '60 km/h', Orange: '90 km/h', Red: '120 km/h' };
const RANK: Record<GdacsAlert, number> = { Green: 0, Orange: 1, Red: 2 };
const KINDS: Record<string, HazardKind> = { TC: 'cyclone', FL: 'flood', WF: 'wildfire', EQ: 'earthquake', VO: 'volcano', DR: 'drought' };
const DAY = 86_400_000;

/** GDACS dates carry no zone; they're UTC. */
function utcMs(s: unknown): number {
  if (typeof s !== 'string' || !s) return Number.NaN;
  return Date.parse(/(?:[zZ]|[+-]\d\d:?\d\d)$/.test(s) ? s : `${s}Z`);
}

const str = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');

const asAlert = (s: unknown): GdacsAlert | null => (s === 'Green' || s === 'Orange' || s === 'Red' ? s : null);

interface Feature {
  geometry?: { type?: string; coordinates?: unknown } | null;
  properties?: Record<string, unknown> | null;
}

/** Current events from GDACS's event list. Malformed entries are dropped, not patched. */
export function parseEvents(json: unknown): GdacsEvent[] {
  const features = (json as { features?: Feature[] } | null)?.features;
  if (!Array.isArray(features)) return [];
  const out: GdacsEvent[] = [];
  for (const f of features) {
    const p = f.properties ?? {};
    const kind = KINDS[str(p.eventtype)];
    const alert = asAlert(p.alertlevel);
    const c = f.geometry?.type === 'Point' ? (f.geometry.coordinates as number[]) : null;
    if (!kind || !alert || !c || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue;
    if (str(p.iscurrent) !== 'true' && p.iscurrent !== true) continue;
    const url = (p.url ?? {}) as { report?: string };
    const eventId = Number(p.eventid);
    out.push({
      id: `${str(p.eventtype)}${eventId}`,
      kind,
      eventId,
      episodeId: Number(p.episodeid),
      name: str(p.name) || str(p.eventname),
      alert,
      lng: c[0]!,
      lat: c[1]!,
      fromMs: utcMs(p.fromdate),
      toMs: utcMs(p.todate),
      severityText: String((p.severitydata as { severitytext?: string } | undefined)?.severitytext ?? '').trim(),
      reportUrl: typeof url.report === 'string' ? url.report : 'https://www.gdacs.org/',
    });
  }
  return out;
}

function polygonsOf(g: Feature['geometry']): Lnglat[][][] {
  if (g?.type === 'Polygon') return [g.coordinates as Lnglat[][]];
  if (g?.type === 'MultiPolygon') return g.coordinates as Lnglat[][][];
  return [];
}

/** A ring with no real area (GDACS publishes zero-radius zones when winds don't reach a band). */
function hasArea(ring: Lnglat[]): boolean {
  let lo = [Infinity, Infinity];
  let hi = [-Infinity, -Infinity];
  for (const [x, y] of ring) {
    lo = [Math.min(lo[0]!, x), Math.min(lo[1]!, y)];
    hi = [Math.max(hi[0]!, x), Math.max(hi[1]!, y)];
  }
  return hi[0]! - lo[0]! > 0.01 || hi[1]! - lo[1]! > 0.01;
}

/** A cyclone's wind zones, track and cone from GDACS's geometry feed. */
export function parseCycloneGeometry(json: unknown): CycloneGeometry {
  const features = (json as { features?: Feature[] } | null)?.features ?? [];
  const geo: CycloneGeometry = { swath: [], timed: [], track: [], cone: [] };
  for (const f of features) {
    const p = f.properties ?? {};
    const cls = str(p.Class);
    const label = str(p.polygonlabel);
    if (f.geometry?.type === 'LineString' && p.forecast === true) {
      geo.track.push(f.geometry.coordinates as Lnglat[]);
      continue;
    }
    if (cls === 'Poly_Cones') {
      geo.cone.push(...polygonsOf(f.geometry).map((rings) => rings.slice(0, 1)));
      continue;
    }
    const band = /^Poly_(Green|Orange|Red)$/.exec(cls)?.[1] as GdacsAlert | undefined;
    if (!band) continue;
    const isSwath = /km\/h/i.test(label);
    const atMs = isSwath ? null : utcMs(p.polygondate);
    if (!isSwath && !Number.isFinite(atMs)) continue;
    for (const rings of polygonsOf(f.geometry)) {
      if (!rings[0]) continue;
      const real = hasArea(rings[0]);
      // A timed zone with no area is still news: no winds of that band at that hour.
      if (isSwath && !real) continue;
      const zone: WindZone = { band, label: isSwath ? label : BAND_KMH[band], rings: real ? rings : [], atMs };
      (isSwath ? geo.swath : geo.timed).push(zone);
    }
  }
  geo.timed.sort((a, b) => a.atMs! - b.atMs!);
  return geo;
}

// --- geometry ---------------------------------------------------------------------------------

function inRing([x, y]: Lnglat, ring: Lnglat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function inZone(p: Lnglat, rings: Lnglat[][]): boolean {
  if (!rings[0]) return false;
  return inRing(p, rings[0]) && !rings.slice(1).some((hole) => inRing(p, hole));
}

function km(a: Lnglat, b: Lnglat): number {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLng = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Distance from p to segment ab, km (flat projection at p's latitude: fine at these scales). */
function kmToSegment(p: Lnglat, a: Lnglat, b: Lnglat): number {
  const kx = 111.32 * Math.cos((p[1] * Math.PI) / 180);
  const ky = 110.57;
  const ax = (a[0] - p[0]) * kx;
  const ay = (a[1] - p[1]) * ky;
  const bx = (b[0] - p[0]) * kx;
  const by = (b[1] - p[1]) * ky;
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}

export interface RouteSample {
  km: number;
  p: Lnglat;
}

/** The road every `stepKm` or so, ends included. */
export function sampleRoute(j: Pick<Journey, 'path' | 'pathKm' | 'distanceKm'>, stepKm = 2): RouteSample[] {
  const out: RouteSample[] = [];
  let next = 0;
  j.path.forEach(([lat, lng], i) => {
    const at = j.pathKm[i] ?? 0;
    if (at >= next || i === j.path.length - 1) {
      out.push({ km: at, p: [lng, lat] });
      next = at + stepKm;
    }
  });
  return out;
}

function bbox(samples: RouteSample[]): [number, number, number, number] {
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { p } of samples) {
    w = Math.min(w, p[0]);
    e = Math.max(e, p[0]);
    s = Math.min(s, p[1]);
    n = Math.max(n, p[1]);
  }
  return [w, s, e, n];
}

/** Rough distance from a point to a box, km (0 inside). Used only to skip what's clearly far. */
function kmToBox(p: Lnglat, [w, s, e, n]: [number, number, number, number]): number {
  return km(p, [Math.max(w, Math.min(e, p[0])), Math.max(s, Math.min(n, p[1]))]);
}

/** Cyclones worth fetching zones for: their centre within `withinKm` of the route's box. */
export function cyclonesNear(j: Pick<Journey, 'path' | 'pathKm' | 'distanceKm'>, events: GdacsEvent[], withinKm = 400): GdacsEvent[] {
  const box = bbox(sampleRoute(j, 10));
  return events.filter((e) => e.kind === 'cyclone' && kmToBox([e.lng, e.lat], box) <= withinKm);
}

/** Closest approach of the road to a point: distance, the km it happens at, and the stretch within `radiusKm`. */
function nearest(samples: RouteSample[], p: Lnglat, radiusKm: number) {
  let best = { d: Infinity, s: samples[0]! };
  let from = Infinity;
  let to = -Infinity;
  for (const s of samples) {
    const d = km(s.p, p);
    if (d < best.d) best = { d, s };
    if (d <= radiusKm) {
      from = Math.min(from, s.km);
      to = Math.max(to, s.km);
    }
  }
  return { distanceKm: best.d, sample: best.s, fromKm: Number.isFinite(from) ? from : best.s.km, toKm: Number.isFinite(to) ? to : best.s.km };
}

const at = (s: RouteSample) => ({ lat: s.p[1], lng: s.p[0] });

// --- the rules --------------------------------------------------------------------------------

/** How close each kind must come to matter, and which alert levels count. */
const PROXIMITY: Partial<Record<HazardKind, { km: number; alerts: GdacsAlert[]; maxAgeMs?: number }>> = {
  flood: { km: 50, alerts: ['Orange', 'Red'] },
  wildfire: { km: 25, alerts: ['Green', 'Orange', 'Red'] },
  earthquake: { km: 100, alerts: ['Orange', 'Red'], maxAgeMs: 3 * DAY },
  volcano: { km: 30, alerts: ['Green', 'Orange', 'Red'] },
};

const LEVEL_BY_ALERT: Record<GdacsAlert, RiskLevel> = { Green: 1, Orange: 2, Red: 3 };
/** Winds inside a swath zone: 60 km/h is High for most, 90 is Severe, 120 is No-go. */
const LEVEL_BY_BAND: Record<GdacsAlert, RiskLevel> = { Green: 2, Orange: 3, Red: 4 };

/** The strongest zone the road enters, and the stretch inside any of them. */
function crossZones(samples: RouteSample[], zones: WindZone[]) {
  let band: WindZone | null = null;
  let first: RouteSample | null = null;
  let toKm = -Infinity;
  for (const zone of zones) {
    const inside = samples.filter((s) => inZone(s.p, zone.rings));
    if (!inside.length) continue;
    if (!band || RANK[zone.band] > RANK[band.band]) band = zone;
    if (!first || inside[0]!.km < first.km) first = inside[0]!;
    toKm = Math.max(toKm, inside.at(-1)!.km);
  }
  return band && first ? { band, first, fromKm: first.km, toKm } : null;
}

function cycloneOnRoute(e: GdacsEvent, samples: RouteSample[], geo: CycloneGeometry | null): RouteHazard | null {
  const base = {
    id: e.id,
    kind: e.kind,
    name: e.name,
    alert: e.alert,
    severityText: e.severityText,
    reportUrl: e.reportUrl,
    fromMs: e.fromMs,
  };
  if (!geo || (!geo.swath.length && !geo.timed.length && !geo.track.length)) {
    // Zones unread: say how far the storm's centre is, at the storm's own alert level, and no more.
    const n = nearest(samples, [e.lng, e.lat], 0);
    if (n.distanceKm > 300) return null;
    return {
      ...base,
      level: LEVEL_BY_ALERT[e.alert],
      onRoute: false,
      fromKm: n.sample.km,
      toKm: n.sample.km,
      distanceKm: n.distanceKm,
      at: at(n.sample),
      zonesUnread: true,
    };
  }

  // Timed zones can poke past the published swath at the edges, so they count when the swath misses.
  const crossing = crossZones(samples, geo.swath) ?? crossZones(samples, geo.timed);
  if (crossing) {
    return {
      ...base,
      level: LEVEL_BY_BAND[crossing.band.band],
      onRoute: true,
      fromKm: crossing.fromKm,
      toKm: crossing.toKm,
      distanceKm: 0,
      at: at(crossing.first),
      band: { alert: crossing.band.band, label: crossing.band.label },
      timed: geo.timed,
    };
  }

  // Zones miss the road: still worth a line if the forecast track or its cone comes close.
  let best = { d: Infinity, s: samples[0]! };
  for (const s of samples) {
    const inCone = geo.cone.some((rings) => inZone(s.p, rings));
    const d = inCone ? 0 : Math.min(Infinity, ...geo.track.flatMap((line) => line.slice(1).map((b, i) => kmToSegment(s.p, line[i]!, b))));
    if (d < best.d) best = { d, s };
  }
  if (best.d > 150) return null;
  return {
    ...base,
    level: 1,
    onRoute: false,
    fromKm: best.s.km,
    toKm: best.s.km,
    distanceKm: best.d,
    at: at(best.s),
    timed: geo.timed,
  };
}

/**
 * GDACS events that touch this journey, most serious first.
 * `geometries` holds each nearby cyclone's zones by event id; null where they couldn't be read.
 */
export function hazardsOnRoute(
  j: Pick<Journey, 'path' | 'pathKm' | 'distanceKm'>,
  events: GdacsEvent[],
  geometries: ReadonlyMap<string, CycloneGeometry | null>,
  nowMs: number,
): RouteHazard[] {
  if (j.path.length < 2) return [];
  const samples = sampleRoute(j);
  const box = bbox(samples);
  const out: RouteHazard[] = [];
  for (const e of events) {
    if (e.kind === 'cyclone') {
      if (!geometries.has(e.id)) continue;
      const h = cycloneOnRoute(e, samples, geometries.get(e.id) ?? null);
      if (h) out.push(h);
      continue;
    }
    const rule = PROXIMITY[e.kind];
    if (!rule || !rule.alerts.includes(e.alert)) continue;
    if (rule.maxAgeMs && (Number.isNaN(e.fromMs) || nowMs - e.fromMs > rule.maxAgeMs)) continue;
    if (kmToBox([e.lng, e.lat], box) > rule.km) continue;
    const n = nearest(samples, [e.lng, e.lat], rule.km);
    if (n.distanceKm > rule.km) continue;
    out.push({
      id: e.id,
      kind: e.kind,
      name: e.name,
      alert: e.alert,
      level: LEVEL_BY_ALERT[e.alert],
      onRoute: true,
      fromKm: n.fromKm,
      toKm: n.toKm,
      distanceKm: n.distanceKm,
      at: at(n.sample),
      severityText: e.severityText,
      reportUrl: e.reportUrl,
      fromMs: e.fromMs,
    });
  }
  return out.sort((a, b) => b.level - a.level || Number(b.onRoute) - Number(a.onRoute) || a.fromKm - b.fromKm);
}

// --- timing -----------------------------------------------------------------------------------

export type CycloneTiming =
  /** The road is inside a timed zone at the hour you'd pass: the first such point. */
  | { kind: 'in-zone'; km: number; etaMs: number; band: GdacsAlert; label: string; at: { lat: number; lng: number } }
  /** You'd pass within the forecast's times and miss every zone. */
  | { kind: 'clear' }
  /** The forecast's timed zones don't cover the hours you'd be on that stretch. */
  | { kind: 'unknown' };

/** Half the usual spacing of GDACS's timed zones: a zone stands for the hours either side of it. */
const ZONE_REACH_MS = 6 * 3_600_000;

/**
 * Reads a cyclone's timed zones at the hour you'd reach each point on the road. A point counts as in
 * a zone if a forecast time within six hours of your arrival, on either side, puts it inside: the
 * storm moves between them and Payanam doesn't interpolate a track it wasn't given. Arrivals with no
 * forecast time that close can't be read, and make the answer unknown rather than clear.
 */
export function cycloneTiming(
  hazard: Pick<RouteHazard, 'timed'>,
  j: Pick<Journey, 'path' | 'pathKm' | 'distanceKm'>,
  etaAtKm: (km: number) => number | null,
): CycloneTiming {
  const zones = hazard.timed ?? [];
  if (!zones.length) return { kind: 'unknown' };
  // Only the stretches some current or forecast zone ever reaches can be in one when you pass.
  const exposed = sampleRoute(j).filter((s) => zones.some((z) => inZone(s.p, z.rings)));
  let unread = false;
  for (const s of exposed) {
    const eta = etaAtKm(s.km);
    const near = eta === null ? [] : zones.filter((z) => Math.abs(z.atMs! - eta) <= ZONE_REACH_MS);
    if (eta === null || !near.length) {
      unread = true;
      continue;
    }
    const hit = near.filter((z) => inZone(s.p, z.rings)).sort((a, b) => RANK[b.band] - RANK[a.band])[0];
    if (hit) return { kind: 'in-zone', km: s.km, etaMs: eta, band: hit.band, label: hit.label, at: at(s) };
  }
  // Clear only when every exposed point was read against a nearby forecast time.
  return unread ? { kind: 'unknown' } : { kind: 'clear' };
}

/** ETA at any km from a departure's checkpoint readings, interpolated between checkpoints. */
export function etaFromReadings(readings: { checkpoint: { km: number }; etaMs: number }[]): (km: number) => number | null {
  return (km) => {
    if (!readings.length) return null;
    const i = readings.findIndex((r) => r.checkpoint.km >= km);
    if (i === 0) return readings[0]!.etaMs;
    if (i === -1) return readings.at(-1)!.etaMs;
    const a = readings[i - 1]!;
    const b = readings[i]!;
    const t = (km - a.checkpoint.km) / Math.max(1e-6, b.checkpoint.km - a.checkpoint.km);
    return a.etaMs + t * (b.etaMs - a.etaMs);
  };
}
