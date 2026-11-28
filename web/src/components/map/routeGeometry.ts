/** Pure geometry for the map: where a km falls on a path, which km a pointer is over, which way the auto faces. */
import type { MapPadding } from './camera';

export interface XY {
  x: number;
  y: number;
}

/** Index of the last path vertex at or before `km` (0 before the start, the last segment's start after the end). */
function segmentAt(pathKm: readonly number[], km: number): number {
  let lo = 0;
  let hi = pathKm.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pathKm[mid]! <= km) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** The point at `km` along a path, interpolated between vertices and clamped to the ends. */
export function pointAlong(path: readonly (readonly [number, number])[], pathKm: readonly number[], km: number): [number, number] {
  if (path.length === 0) return [0, 0];
  if (path.length === 1 || km <= pathKm[0]!) return [path[0]![0], path[0]![1]];
  const last = path.length - 1;
  if (km >= pathKm[last]!) return [path[last]![0], path[last]![1]];
  const i = segmentAt(pathKm, km);
  const span = pathKm[i + 1]! - pathKm[i]! || 1;
  const u = (km - pathKm[i]!) / span;
  const a = path[i]!;
  const b = path[i + 1]!;
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
}

/**
 * The km on a projected path nearest to `p`, and how far `p` is from the path in the same units.
 * `pts` are the path's vertices already projected to screen (or layer) pixels.
 */
export function nearestKm(pts: readonly XY[], pathKm: readonly number[], p: XY): { km: number; dist: number } {
  if (pts.length === 0) return { km: 0, dist: Infinity };
  if (pts.length === 1) return { km: pathKm[0] ?? 0, dist: Math.hypot(p.x - pts[0]!.x, p.y - pts[0]!.y) };
  let best = { km: 0, dist: Infinity };
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const u = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    const d = Math.hypot(p.x - (a.x + dx * u), p.y - (a.y + dy * u));
    if (d < best.dist) best = { km: pathKm[i]! + (pathKm[i + 1]! - pathKm[i]!) * u, dist: d };
  }
  return best;
}

/** The steepest the side-on auto tilts to follow the road, degrees. Beyond this it would look like it's falling. */
export const MAX_TILT = 32;

/**
 * How the side-on auto sits on a road heading (dx, dy) on screen (y down): mirrored when the road runs
 * left, and tilted to follow the climb or fall of the line, within ±MAX_TILT.
 */
export function autoPose(dx: number, dy: number, wasFlipped = false): { flip: boolean; tilt: number } {
  // Nearly vertical roads keep whichever way it was facing, so it doesn't flicker on a zigzag.
  const flip = Math.abs(dx) < 0.25 * Math.abs(dy) ? wasFlipped : dx < 0;
  const deg = (Math.atan2(flip ? -dy : dy, flip ? -dx : dx) * 180) / Math.PI;
  const tilt = Math.max(-MAX_TILT, Math.min(MAX_TILT, deg));
  return { flip, tilt: Object.is(tilt, -0) ? 0 : tilt };
}

/** Critically damped step toward a target: frame-rate independent, never overshoots. */
export function approach(current: number, target: number, dtMs: number, halfLifeMs = 120): number {
  if (halfLifeMs <= 0) return target;
  const k = 1 - Math.pow(0.5, dtMs / halfLifeMs);
  const next = current + (target - current) * k;
  return Math.abs(target - next) < 1e-3 ? target : next;
}

/**
 * Home padding: the hero may take more than half the screen, and fitting India into what's left
 * shrinks it to a corner with Türkiye and Mongolia in view. Keep the padding's direction (India sits
 * beside the hero) but give India at least `share` of each side; the hero's scrim covers the overlap.
 */
export function homePadding(size: { x: number; y: number }, padding: MapPadding, share = 0.55): MapPadding {
  const fit = (total: number, a: number, b: number): [number, number] => {
    const room = total * (1 - share);
    if (a + b <= room) return [a, b];
    const k = room / (a + b);
    return [Math.round(a * k), Math.round(b * k)];
  };
  const [l, r] = fit(size.x, padding.topLeft[0], padding.bottomRight[0]);
  const [t, b] = fit(size.y, padding.topLeft[1], padding.bottomRight[1]);
  return { topLeft: [l, t], bottomRight: [r, b] };
}
