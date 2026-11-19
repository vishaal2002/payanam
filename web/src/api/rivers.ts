/**
 * Rivers on the road (OpenStreetMap, through Overpass) and the flow GloFAS forecasts in them
 * (Open-Meteo's flood API). Both enrich a plan after it's shown; neither ever blocks it.
 */
import { config } from '../config/env';
import type { Crossing, LatLng, RiverFlow, RiverWay } from '../domain/rivers';
import { ApiError, getJson, isAbort } from '../lib/http';
import { viaOpenMeteo } from '../weather';

/* ---------- Rivers: one Overpass query along the road ---------- */

interface OverpassWay {
  type: 'way';
  id: number;
  tags?: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
}

/** [south, west, north, east] */
type Box = [number, number, number, number];

function kmBetween(a: LatLng, b: LatLng): number {
  const x = (b.lng - a.lng) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  return Math.hypot(x, b.lat - a.lat) * 111.195;
}

/**
 * Boxes hugging the road: a vertex every ~2 km, eight to a box, padded about a kilometre. Overpass's
 * `around` a long polyline is far slower than a union of small boxes, and the crossings are found
 * exactly afterwards from the full route line.
 */
function corridorBoxes(path: LatLng[]): Box[] {
  const keep: LatLng[] = [];
  for (const p of path) if (!keep.length || kmBetween(keep[keep.length - 1]!, p) >= 2) keep.push(p);
  const last = path[path.length - 1];
  if (last && keep[keep.length - 1] !== last) keep.push(last);
  const pad = 0.01;
  const boxes: Box[] = [];
  for (let i = 0; i < Math.max(1, keep.length - 1); i += 7) {
    const part = keep.slice(i, i + 8);
    const lats = part.map((p) => p.lat);
    const lngs = part.map((p) => p.lng);
    boxes.push([Math.min(...lats) - pad, Math.min(...lngs) - pad, Math.max(...lats) + pad, Math.max(...lngs) + pad]);
  }
  return boxes;
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const id = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(id);
      reject(signal.reason);
    });
  });

/**
 * A full Overpass server answers "at capacity" (502/504) at once, and asks clients to back off
 * exponentially. Rivers load behind the plan, so each round tries every configured server, then waits
 * longer before the next round, rather than giving up after a second.
 */
const BACKOFF_MS = [0, 10_000, 25_000];

type Answer = { elements: OverpassWay[] };

/**
 * One round over the servers still worth asking: the answer, or the last error. A server that timed
 * out took the query and couldn't finish, so waiting won't help it; it's dropped for this call.
 */
async function oneRound(query: string, servers: string[], dropped: Set<string>, signal?: AbortSignal): Promise<{ ok: Answer } | { err: unknown }> {
  let err: unknown = new ApiError('Rivers', 'network', 'No Overpass server configured.');
  for (const url of servers.filter((s) => !dropped.has(s))) {
    try {
      // Longer than the query's own server-side limit, so a slow answer isn't cut off.
      return { ok: await getJson<Answer>(url, { service: 'Rivers', signal, timeoutMs: 55_000, retries: 0, form: new URLSearchParams({ data: query }) }) };
    } catch (e) {
      if (isAbort(e) || signal?.aborted || (e instanceof ApiError && !e.retryable)) throw e;
      err = e;
      if (e instanceof ApiError && e.kind === 'timeout') dropped.add(url);
    }
  }
  return { err };
}

async function queryOverpass(query: string, signal?: AbortSignal): Promise<Answer> {
  const servers = config.overpassUrls;
  const dropped = new Set<string>();
  let last: unknown;
  for (const delay of BACKOFF_MS) {
    if (dropped.size >= servers.length) break;
    if (delay) await wait(delay, signal);
    const round = await oneRound(query, servers, dropped, signal);
    if ('ok' in round) return round.ok;
    last = round.err;
  }
  throw last;
}

/** Mapped rivers (`waterway=river`) near the road, with their lines. */
export async function fetchRiverWays(path: LatLng[], signal?: AbortSignal): Promise<RiverWay[]> {
  if (path.length < 2) return [];
  const bbox = (b: Box) => b.map((v) => v.toFixed(4)).join(',');
  const query = `[out:json][timeout:45];(${corridorBoxes(path).map((b) => `way["waterway"="river"](${bbox(b)});`).join('')});out tags geom;`;
  const data = await queryOverpass(query, signal);
  return data.elements.flatMap((e): RiverWay[] => {
    if (e.type !== 'way' || !e.geometry || e.geometry.length < 2) return [];
    const name = e.tags?.['name:en'] ?? e.tags?.name ?? '';
    return [{ id: e.id, name, geometry: e.geometry.map((g) => ({ lat: g.lat, lng: g.lon })) }];
  });
}

/* ---------- Flow: GloFAS through Open-Meteo's flood API ---------- */

const FLOOD_URL = 'https://flood-api.open-meteo.com/v1/flood';
/**
 * Two days back (so "today" is always inside the series) and ten ahead: twelve days, under the two
 * weeks past which Open-Meteo bills a location as more than one call.
 */
const PAST_DAYS = 2;
const FORECAST_DAYS = 10;
/** A GloFAS forecast is issued daily; three hours keeps a session from asking twice for no change. */
const TTL_MS = 3 * 3_600_000;

interface FloodLocation {
  utc_offset_seconds?: number;
  daily: { time: number[]; river_discharge: (number | null)[]; river_discharge_max: (number | null)[] };
}

/** Flow per model cell, kept for the session. */
const cellCache = new Map<string, { at: number; flow: RiverFlow | null }>();
const cellKey = (p: LatLng) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;

function total(f: RiverFlow | null): number {
  return f ? f.flow.reduce<number>((s, v) => s + (v ?? 0), 0) : -1;
}

/**
 * Forecast flow at each crossing: every sample point in one request, and for each crossing the cell
 * carrying the most water (the river itself, not the bank beside it). Null where no cell answers.
 */
export async function fetchRiverFlows(crossings: Crossing[], signal?: AbortSignal): Promise<(RiverFlow | null)[]> {
  const now = Date.now();
  const wanted = new Map<string, LatLng>();
  for (const c of crossings) {
    for (const p of c.samples) {
      const k = cellKey(p);
      const hit = cellCache.get(k);
      if (!(hit && now - hit.at < TTL_MS)) wanted.set(k, p);
    }
  }

  const points = [...wanted.entries()];
  // Open-Meteo bills each location; keep one request to a modest size.
  for (let i = 0; i < points.length; i += 60) {
    const batch = points.slice(i, i + 60);
    const params = new URLSearchParams({
      latitude: batch.map(([, p]) => p.lat.toFixed(4)).join(','),
      longitude: batch.map(([, p]) => p.lng.toFixed(4)).join(','),
      daily: 'river_discharge,river_discharge_max',
      past_days: String(PAST_DAYS),
      forecast_days: String(FORECAST_DAYS),
      // Days start at each river's local midnight; times stay unix seconds.
      timezone: 'auto',
      timeformat: 'unixtime',
    });
    const data = await viaOpenMeteo(batch.length, () =>
      getJson<FloodLocation | FloodLocation[]>(`${FLOOD_URL}?${params}`, { service: 'River flow', signal, timeoutMs: 25_000, retries: 1 }),
    );
    const locations = Array.isArray(data) ? data : [data];
    batch.forEach(([k], j) => {
      const d = locations[j]?.daily;
      const flow: RiverFlow | null =
        d && d.river_discharge.some((v) => v !== null)
          ? { dayStartMs: d.time.map((t) => t * 1000), flow: d.river_discharge, max: d.river_discharge_max }
          : null;
      cellCache.set(k, { at: Date.now(), flow });
    });
  }

  return crossings.map((c) => {
    let best: RiverFlow | null = null;
    for (const p of c.samples) {
      const f = cellCache.get(cellKey(p))?.flow ?? null;
      if (total(f) > total(best)) best = f;
    }
    return best;
  });
}
