import { config } from '../config/env';
import { ApiError, getJson, isAbort } from '../lib/http';

export type StopKind = 'fuel' | 'ev' | 'hospital' | 'food' | 'toilets';

export interface RoadStop {
  id: number;
  kind: StopKind;
  name: string;
  lat: number;
  lng: number;
  /** OSM `opening_hours`, when mapped. */
  hours: string | null;
}

interface OverpassElement {
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}

const KIND: Record<string, StopKind> = {
  fuel: 'fuel',
  charging_station: 'ev',
  hospital: 'hospital',
  restaurant: 'food',
  fast_food: 'food',
  toilets: 'toilets',
};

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

/** Rough metres between two nearby points (equirectangular is plenty at this scale). */
function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const x = (b.lng - a.lng) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  const y = b.lat - a.lat;
  return Math.hypot(x, y) * 111_195;
}

/**
 * Stops within `radiusM` of a path. The path is cut into chunks and each chunk is asked for by
 * bounding box (fast on Overpass's spatial index), then results are trimmed to the corridor here.
 * Engine trips ask for fuel, charging and hospitals; foot and cycle trips also ask for food and toilets.
 */
export async function fetchStopsAlong(
  path: { lat: number; lng: number }[],
  radiusM: number,
  withFood: boolean,
  signal?: AbortSignal,
): Promise<RoadStop[]> {
  const kinds = withFood ? 'fuel|charging_station|hospital|restaurant|fast_food|toilets' : 'fuel|charging_station|hospital';
  const pad = radiusM / 111_195 + 0.002;
  const boxes: string[] = [];
  const CHUNK = 12;
  for (let i = 0; i < path.length; i += CHUNK - 1) {
    const part = path.slice(i, i + CHUNK);
    const lats = part.map((p) => p.lat);
    const lngs = part.map((p) => p.lng);
    boxes.push(
      [Math.min(...lats) - pad, Math.min(...lngs) - pad, Math.max(...lats) + pad, Math.max(...lngs) + pad].map((v) => v.toFixed(4)).join(','),
    );
  }
  const query = `[out:json][timeout:25];(${boxes.map((b) => `node["amenity"~"^(${kinds})$"](${b});`).join('')});out body 2000;`;
  const data = await queryOverpass(query, signal);
  const seen = new Set<number>();
  return data.elements
    .map((e): RoadStop | null => {
      const kind = KIND[e.tags?.amenity ?? ''];
      if (!kind || seen.has(e.id)) return null;
      seen.add(e.id);
      const here = { lat: e.lat, lng: e.lon };
      if (!path.some((p) => metres(p, here) <= radiusM + 1500)) return null;
      const brand = e.tags?.brand ?? e.tags?.operator;
      return { id: e.id, kind, name: e.tags?.name ?? brand ?? '', lat: e.lat, lng: e.lon, hours: e.tags?.opening_hours ?? null };
    })
    .filter((s): s is RoadStop => s !== null);
}
