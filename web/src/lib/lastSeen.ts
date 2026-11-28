/**
 * What each trip's answer was when you last looked, kept in this browser only, for the "since you
 * last looked" line. Safe to lose: storage can be blocked, full or cleared, and then there's simply
 * no line.
 */
import { isSnapshot, type Snapshot } from '../domain/since';
import type { TripRequest } from './trip';

const KEY = 'payanam.lastSeen.v1';
/** Trips remembered; past this, the one looked at longest ago goes. */
export const MAX_SNAPSHOTS = 30;

const at = (p: { lat: number; lng: number }) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;

/**
 * The same trip, however it was opened: mode, ends and stops, to about 100 m. The load, the
 * deadline and the range don't make it another road.
 */
export function tripKey(trip: Pick<TripRequest, 'from' | 'to' | 'mode' | 'via'>): string {
  return [trip.mode, at(trip.from), ...(trip.via ?? []).map(at), at(trip.to)].join('|');
}

function readAll(): Record<string, Snapshot> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    if (!raw || typeof raw !== 'object') return {};
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => isSnapshot(v))) as Record<string, Snapshot>;
  } catch {
    return {};
  }
}

export function loadSnapshot(key: string): Snapshot | null {
  return readAll()[key] ?? null;
}

export function saveSnapshot(key: string, snap: Snapshot): void {
  const all = { ...readAll(), [key]: snap };
  const keys = Object.keys(all);
  if (keys.length > MAX_SNAPSHOTS) {
    keys.sort((a, b) => all[a]!.savedMs - all[b]!.savedMs);
    for (const k of keys.slice(0, keys.length - MAX_SNAPSHOTS)) delete all[k];
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage blocked or full: no line next time, nothing else lost */
  }
}
