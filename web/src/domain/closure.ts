/**
 * Routing engines don't know a pass is snowbound, so a November plan can come back over Baralacha La.
 * This picks the routes that cross the fewest shut passes, and when every remaining route still
 * crosses one that has an open road beside it, asks for that road instead.
 *
 * Seasons are the usual pattern (see `passes.ts`), not a live BRO notice. A pass with no open
 * alternative stays on the route and is marked No-go, rather than inventing a way around it.
 */
import type { LngLat } from '../api/routing';
import { haversineKm } from './journey';
import { passesOnPath, passStatus, type MountainPass } from './passes';

/** How far ahead to look: a trip can run into next month's closure before it ends. */
const LOOKAHEAD_MS = 6 * 24 * 3_600_000;

export interface ClosureNote {
  passId: string;
  /** The open road the route was sent through. Absent when a shut alternative was left out. */
  viaName?: string;
}

export interface Detour {
  passId: string;
  /** A point on the road that stays open, far enough from the summit not to count as crossing it. */
  via: { lat: number; lng: number };
  viaName: string;
}

/**
 * North portal of the Atal Tunnel (about 32.441 N, 77.206 E). It sits roughly 9 km from the Rohtang
 * summit, so a route through it does not count as crossing the pass. The old road over the top is
 * the one that closes.
 */
export const DETOURS: readonly Detour[] = [
  { passId: 'rohtang', via: { lat: 32.4411, lng: 77.2056 }, viaName: 'Atal Tunnel' },
];

export interface HasPath {
  coordinates: readonly (readonly [number, number])[];
}

export interface RouteChoice<T> {
  /** The routes to keep: those crossing the fewest shut passes. */
  routes: T[];
  /** Shut passes that were on a route we dropped. */
  avoided: ClosureNote[];
  /** Open roads to route through once, when every kept route still crosses that pass. */
  retryVia: Detour[];
}

function toPath(coordinates: readonly (readonly [number, number])[]): { path: [number, number][]; pathKm: number[] } {
  const path: [number, number][] = [];
  const pathKm: number[] = [];
  let km = 0;
  coordinates.forEach((c, i) => {
    if (i > 0) km += haversineKm(coordinates[i - 1] as LngLat, c as LngLat);
    path.push([c[1]!, c[0]!]);
    pathKm.push(km);
  });
  return { path, pathKm };
}

function shut(pass: MountainPass, atMs: number): boolean {
  return passStatus(pass, atMs) === 'closed' || passStatus(pass, atMs + LOOKAHEAD_MS) === 'closed';
}

/** Ids of passes this path crosses that are shut for the trip, in the order they're met. */
export function closedPassIds(coordinates: readonly (readonly [number, number])[], atMs: number): string[] {
  const { path, pathKm } = toPath(coordinates);
  return passesOnPath(path, pathKm)
    .filter(({ pass }) => shut(pass, atMs))
    .map(({ pass }) => pass.id);
}

function comesNear(coordinates: readonly (readonly [number, number])[], via: { lat: number; lng: number }, withinKm: number): boolean {
  const point: LngLat = [via.lng, via.lat];
  return coordinates.some((c) => haversineKm(c as LngLat, point) <= withinKm);
}

export function chooseRoutes<T extends HasPath>(routes: readonly T[], atMs: number): RouteChoice<T> {
  if (!routes.length) return { routes: [], avoided: [], retryVia: [] };
  const tagged = routes.map((r) => ({ r, closed: closedPassIds(r.coordinates, atMs) }));
  const min = Math.min(...tagged.map((t) => t.closed.length));
  const kept = tagged.filter((t) => t.closed.length === min);
  const dropped = tagged.filter((t) => t.closed.length > min);
  const avoided: ClosureNote[] = [];
  if (min === 0) {
    const seen = new Set<string>();
    for (const t of dropped) {
      for (const id of t.closed) {
        if (seen.has(id)) continue;
        seen.add(id);
        avoided.push({ passId: id });
      }
    }
    return { routes: kept.map((t) => t.r), avoided, retryVia: [] };
  }
  const shared = kept[0]!.closed.filter((id) => kept.every((t) => t.closed.includes(id)));
  const retryVia = DETOURS.filter(
    (d) => shared.includes(d.passId) && kept.every((t) => !comesNear(t.r.coordinates, d.via, 5)),
  );
  return { routes: kept.map((t) => t.r), avoided, retryVia };
}

/** Start, stops on the way, destination, ordered along the trip so a detour sits where it belongs. */
export function orderAlong<T extends { lat: number; lng: number }>(from: T, to: T, stops: readonly T[]): T[] {
  const dx = to.lng - from.lng;
  const dy = to.lat - from.lat;
  const score = (p: T) => (p.lng - from.lng) * dx + (p.lat - from.lat) * dy;
  const seq = [from, ...[...stops].sort((a, b) => score(a) - score(b)), to];
  return seq.filter((p, i) => i === 0 || Math.abs(p.lat - seq[i - 1]!.lat) > 1e-4 || Math.abs(p.lng - seq[i - 1]!.lng) > 1e-4);
}
