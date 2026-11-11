import { config } from '../config/env';
import { getJson, isAbort } from '../lib/http';

/**
 * Ground elevation along the route. Read from free terrain tiles (Terrarium-encoded PNGs from AWS
 * Open Data's Terrain Tiles: SRTM, GMTED and others), decoded in the browser, so elevation costs
 * no metered forecast calls. Open-Meteo's elevation API is only the fallback.
 */

/** Ground doesn't move: remember every elevation for the session. */
const known = new Map<string, number>();
const keyOf = (p: { lat: number; lng: number }) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;

const TILE = 256;

/** Terrarium encoding: metres = R × 256 + G + B / 256 − 32768. */
export function terrariumMetres(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/** The web-mercator tile holding a point, and the pixel inside it. */
export function tileFor(lat: number, lng: number, z: number): { x: number; y: number; px: number; py: number } {
  const n = 2 ** z;
  const fx = ((lng + 180) / 360) * n;
  const r = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180;
  const fy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  return { x, y, px: Math.min(TILE - 1, Math.floor((fx - x) * TILE)), py: Math.min(TILE - 1, Math.floor((fy - y) * TILE)) };
}

/**
 * Pick a zoom whose pixels are much finer than the gap between checkpoints: a grade measured over
 * 16 km needs ~300 m pixels (z9, few tiles for a long trip); a walk with 500 m spacing needs ~40 m (z12).
 */
export function zoomForSpacing(spacingKm: number): number {
  if (spacingKm >= 8) return 9;
  if (spacingKm >= 2) return 11;
  return 12;
}

const tiles = new Map<string, Promise<ImageData>>();

function decodeTile(z: number, x: number, y: number, signal?: AbortSignal): Promise<ImageData> {
  const id = `${z}/${x}/${y}`;
  let hit = tiles.get(id);
  if (!hit) {
    hit = (async () => {
      const url = config.terrainTilesUrl.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
      const res = await fetch(url, { signal, mode: 'cors' });
      if (!res.ok) throw new Error(`terrain tile ${id}: HTTP ${res.status}`);
      const bitmap = await createImageBitmap(await res.blob());
      const canvas = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width: TILE, height: TILE }) : new OffscreenCanvas(TILE, TILE);
      const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return ctx.getImageData(0, 0, TILE, TILE);
    })();
    hit.catch(() => tiles.delete(id));
    tiles.set(id, hit);
  }
  return hit;
}

/** Median gap between consecutive points, km: the checkpoint spacing. */
function typicalSpacingKm(points: { lat: number; lng: number }[]): number {
  const gaps: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const x = (b.lng - a.lng) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
    const d = Math.hypot(x, b.lat - a.lat) * 111.195;
    if (d > 0.05 && d < 200) gaps.push(d);
  }
  gaps.sort((p, q) => p - q);
  return gaps[Math.floor(gaps.length / 2)] ?? 1;
}

async function fromTiles(points: { lat: number; lng: number }[], signal?: AbortSignal): Promise<number[]> {
  const z = zoomForSpacing(typicalSpacingKm(points));
  const where = points.map((p) => tileFor(p.lat, p.lng, z));
  const images = new Map<string, ImageData>();
  const ids = [...new Set(where.map((w) => `${w.x}/${w.y}`))];
  // A handful at a time: polite to the bucket, and plenty fast over HTTP/2.
  for (let i = 0; i < ids.length; i += 6) {
    await Promise.all(
      ids.slice(i, i + 6).map(async (id) => {
        const [x, y] = id.split('/').map(Number) as [number, number];
        images.set(id, await decodeTile(z, x, y, signal));
      }),
    );
  }
  return where.map((w) => {
    const img = images.get(`${w.x}/${w.y}`)!;
    const o = (w.py * TILE + w.px) * 4;
    return terrariumMetres(img.data[o]!, img.data[o + 1]!, img.data[o + 2]!);
  });
}

async function fromApi(points: { lat: number; lng: number }[], signal?: AbortSignal): Promise<number[]> {
  const out: number[] = [];
  for (let i = 0; i < points.length; i += 100) {
    const batch = points.slice(i, i + 100);
    const params = new URLSearchParams({
      latitude: batch.map((p) => p.lat.toFixed(4)).join(','),
      longitude: batch.map((p) => p.lng.toFixed(4)).join(','),
    });
    const data = await getJson<{ elevation: number[] }>(`${config.forecastBaseUrl}/elevation?${params}`, {
      service: 'Elevation',
      signal,
      timeoutMs: 15_000,
    });
    out.push(...batch.map((_, j) => data.elevation[j] ?? 0));
  }
  return out;
}

/** Ground elevation (m) for each point: terrain tiles first, the metered API only if tiles fail. */
export async function fetchElevations(points: { lat: number; lng: number }[], signal?: AbortSignal): Promise<number[]> {
  const missing = [...new Map(points.filter((p) => !known.has(keyOf(p))).map((p) => [keyOf(p), p])).values()];
  if (missing.length) {
    let values: number[];
    try {
      values = await fromTiles(missing, signal);
    } catch (err) {
      if (isAbort(err) || signal?.aborted) throw err;
      values = await fromApi(missing, signal);
    }
    missing.forEach((p, i) => known.set(keyOf(p), values[i] ?? 0));
  }
  return points.map((p) => known.get(keyOf(p)) ?? 0);
}
