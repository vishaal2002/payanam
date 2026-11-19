/**
 * Tiles along a route, for the offline corridor. Zooms stay coarse on purpose: one planned trip,
 * not a download of the map. The template comes from the basemap (`{z}`, `{x}`, `{y}`).
 */
const DEFAULT_ZOOMS = [6, 8, 10, 12] as const;

export function tilesAlong(
  path: readonly (readonly [number, number])[],
  template: string,
  opts?: { zooms?: readonly number[]; max?: number },
): string[] {
  const zooms = opts?.zooms ?? DEFAULT_ZOOMS;
  const max = opts?.max ?? 480;
  const urls: string[] = [];
  const seen = new Set<string>();
  const add = (z: number, x: number, y: number) => {
    if (urls.length >= max) return;
    const n = 2 ** z;
    if (x < 0 || y < 0 || x >= n || y >= n) return;
    const key = `${z}/${x}/${y}`;
    if (seen.has(key)) return;
    seen.add(key);
    urls.push(template.replaceAll('{z}', String(z)).replaceAll('{x}', String(x)).replaceAll('{y}', String(y)));
  };
  for (const z of zooms) {
    let prev: [number, number] | null = null;
    for (const [lat, lng] of path) {
      const tile = xyz(lat, lng, z);
      if (prev) for (const [x, y] of between(prev, tile)) add(z, x, y);
      else add(z, tile[0], tile[1]);
      prev = tile;
      if (urls.length >= max) return urls;
    }
  }
  return urls;
}

function xyz(lat: number, lng: number, z: number): [number, number] {
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const rad = (clamped * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  return [x, y];
}

/** Tile coordinates crossed by the straight line from `a` to `b`, inclusive. */
function between(a: [number, number], b: [number, number]): [number, number][] {
  const tiles: [number, number][] = [];
  let [x0, y0] = a;
  const [x1, y1] = b;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  for (;;) {
    tiles.push([x0, y0]);
    if (x0 === x1 && y0 === y1) return tiles;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
  }
}
