import { config } from '../config/env';
import { ApiError, getJson, isAbort } from '../lib/http';
import {
  AMENITY_KIND,
  chargerKind,
  decodeStop,
  LAYER_OF,
  tileKey,
  type EncodedStop,
  type Layer,
  type StopKind,
  type StopsManifest,
} from '../lib/stopsIndex';

export type { StopKind } from '../lib/stopsIndex';

export interface RoadStop {
  id: number;
  kind: StopKind;
  name: string;
  lat: number;
  lng: number;
  /** OSM `opening_hours`, when mapped. */
  hours: string | null;
}

/** [south, west, north, east] */
type Box = [number, number, number, number];

/* ---------- Primary: the static index served with the site ---------- */

let manifest: Promise<StopsManifest | null> | null = null;
const tiles = new Map<string, Promise<EncodedStop[]>>();

function loadManifest(): Promise<StopsManifest | null> {
  // A missing or broken index is not an error: it just means "ask Overpass".
  manifest ??= getJson<StopsManifest>(`${config.stopsIndexUrl}/index.json`, { service: 'Stops index', timeoutMs: 8000, retries: 0 })
    .then((m) => (m?.version === 1 ? m : null))
    .catch(() => null);
  return manifest;
}

function loadTile(layer: Layer, key: string, signal?: AbortSignal): Promise<EncodedStop[]> {
  const id = `${layer}/${key}`;
  let hit = tiles.get(id);
  if (!hit) {
    hit = getJson<EncodedStop[]>(`${config.stopsIndexUrl}/${id}.json`, { service: 'Stops index', signal, timeoutMs: 15_000, retries: 1 });
    // Failed or cancelled tiles must be fetchable again next time.
    hit.catch(() => tiles.delete(id));
    tiles.set(id, hit);
  }
  return hit;
}

const inBox = (b: Box, lat: number, lng: number) => lat >= b[0] && lat <= b[2] && lng >= b[1] && lng <= b[3];

/** Stops in `boxes` from the index, or null when the index is absent or doesn't cover the whole route. */
async function fromIndex(boxes: Box[], kinds: Set<StopKind>, signal?: AbortSignal): Promise<RoadStop[] | null> {
  const m = await loadManifest();
  if (!m) return null;
  const [s, w, n, e] = m.bbox;
  if (!boxes.every((b) => b[0] >= s - 0.5 && b[2] <= n + 0.5 && b[1] >= w - 0.5 && b[3] <= e + 0.5)) return null;

  const layers = new Set([...kinds].map((k) => LAYER_OF[k]));
  const present = { core: new Set(m.tiles.core), food: new Set(m.tiles.food) };
  const wanted = new Set<string>();
  for (const b of boxes) {
    for (let lat = Math.floor(b[0]); lat <= Math.floor(b[2]); lat++) {
      for (let lng = Math.floor(b[1]); lng <= Math.floor(b[3]); lng++) {
        const key = tileKey(lat + 0.5, lng + 0.5);
        for (const layer of layers) if (present[layer].has(key)) wanted.add(`${layer}/${key}`);
      }
    }
  }
  const lists = await Promise.all([...wanted].map((id) => {
    const [layer, key] = id.split('/') as [Layer, string];
    return loadTile(layer, key, signal);
  }));
  const out: RoadStop[] = [];
  for (const list of lists) {
    for (const enc of list) {
      const st = decodeStop(enc);
      if (st && kinds.has(st.kind) && boxes.some((b) => inBox(b, st.lat, st.lng))) out.push(st);
    }
  }
  return out;
}

/* ---------- Fallback: live Overpass ---------- */

interface OverpassElement {
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}

/**
 * Ask each configured Overpass server in turn. "At capacity" (502/504), rate limits and timeouts
 * move on to the next; the mirrors are slower, so they get longer.
 */
async function queryOverpass(query: string, signal?: AbortSignal): Promise<{ elements: OverpassElement[] }> {
  let last: unknown = new ApiError('Stops', 'network', 'No Overpass server configured.');
  for (const [i, url] of config.overpassUrls.entries()) {
    try {
      return await getJson<{ elements: OverpassElement[] }>(url, {
        service: 'Stops',
        signal,
        timeoutMs: i === 0 ? 20_000 : 45_000,
        retries: i === 0 ? 1 : 0,
        form: new URLSearchParams({ data: query }),
      });
    } catch (err) {
      if (isAbort(err) || signal?.aborted) throw err;
      if (err instanceof ApiError && !err.retryable) throw err;
      last = err;
    }
  }
  throw last;
}

async function fromOverpass(boxes: Box[], kinds: Set<StopKind>, signal?: AbortSignal): Promise<RoadStop[]> {
  const amenities = Object.entries(AMENITY_KIND).filter(([, k]) => kinds.has(k)).map(([a]) => a).join('|');
  const bbox = (b: Box) => b.map((v) => v.toFixed(4)).join(',');
  const query = `[out:json][timeout:25];(${boxes.map((b) => `node["amenity"~"^(${amenities})$"](${bbox(b)});`).join('')});out body 2000;`;
  const data = await queryOverpass(query, signal);
  return data.elements.flatMap((e): RoadStop[] => {
    let kind = AMENITY_KIND[e.tags?.amenity ?? ''];
    if (!kind) return [];
    if (kind === 'ev') kind = chargerKind(e.tags ?? {});
    if (!kinds.has(kind)) return [];
    const name = e.tags?.name ?? e.tags?.brand ?? e.tags?.operator ?? '';
    return [{ id: e.id, kind, name, lat: e.lat, lng: e.lon, hours: e.tags?.opening_hours ?? null }];
  });
}

/* ---------- The corridor ---------- */

/** Rough metres between two nearby points (equirectangular is plenty at this scale). */
function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const x = (b.lng - a.lng) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  const y = b.lat - a.lat;
  return Math.hypot(x, y) * 111_195;
}

/**
 * Stops within `radiusM` of a path. The path is cut into chunks, each chunk becomes a bounding box,
 * and stops in those boxes come from the static index (or live Overpass where there's no index),
 * then are trimmed to the corridor here. Engine trips get fuel, charging and hospitals; foot and
 * cycle trips also get food and toilets.
 */
export async function fetchStopsAlong(
  path: { lat: number; lng: number }[],
  radiusM: number,
  withFood: boolean,
  signal?: AbortSignal,
): Promise<RoadStop[]> {
  const kinds = new Set<StopKind>(withFood ? ['fuel', 'ev', 'ev2w', 'hospital', 'food', 'toilets'] : ['fuel', 'ev', 'ev2w', 'hospital']);
  const pad = radiusM / 111_195 + 0.002;
  const boxes: Box[] = [];
  const CHUNK = 12;
  for (let i = 0; i < path.length; i += CHUNK - 1) {
    const part = path.slice(i, i + CHUNK);
    const lats = part.map((p) => p.lat);
    const lngs = part.map((p) => p.lng);
    boxes.push([Math.min(...lats) - pad, Math.min(...lngs) - pad, Math.max(...lats) + pad, Math.max(...lngs) + pad]);
  }

  const candidates = (await fromIndex(boxes, kinds, signal)) ?? (await fromOverpass(boxes, kinds, signal));
  const seen = new Set<number>();
  return candidates.filter((s) => {
    if (seen.has(s.id)) return false;
    seen.add(s.id);
    return path.some((p) => metres(p, s) <= radiusM + 1500);
  });
}
