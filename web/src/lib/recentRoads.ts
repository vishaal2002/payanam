/**
 * "Your roads": the last few trips planned in this browser, each with the traits its kolam is drawn
 * from, so the home screen can draw them without planning again. A per-browser convenience, safe to
 * lose.
 */
import type { RoadTraits } from '../domain/fingerprint';
import { tripKey } from './lastSeen';
import { tripFromSearch, tripToSearch, type TripRequest } from './trip';

export interface RecentRoad {
  trip: TripRequest;
  traits: RoadTraits;
  /** When it was last planned, epoch ms. */
  savedMs: number;
}

interface Stored {
  /** The trip as its link (`tripToSearch`), so it's read back through the same checks. */
  search: string;
  traits: RoadTraits;
  savedMs: number;
}

const KEY = 'payanam.roads.v1';
export const MAX_ROADS = 6;

const isTraits = (t: unknown): t is RoadTraits =>
  !!t && typeof t === 'object' && typeof (t as RoadTraits).km === 'number' && typeof (t as RoadTraits).passes === 'number';

function readStored(): Stored[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(raw)
      ? raw.filter((s): s is Stored => !!s && typeof s.search === 'string' && typeof s.savedMs === 'number' && isTraits(s.traits))
      : [];
  } catch {
    return [];
  }
}

/** Newest first. Entries that no longer read as a trip are dropped. */
export function loadRoads(): RecentRoad[] {
  return readStored()
    .map((s) => {
      const trip = tripFromSearch(s.search);
      return trip && { trip, traits: s.traits, savedMs: s.savedMs };
    })
    .filter((r): r is RecentRoad => r !== null)
    .sort((a, b) => b.savedMs - a.savedMs);
}

/**
 * Remember a road (replacing the same trip's older entry) and return the list, newest first. An
 * "arrive by" is dropped: it's in the past by the time the road is opened again.
 */
export function rememberRoad(trip: TripRequest, traits: RoadTraits, nowMs = Date.now()): RecentRoad[] {
  const key = tripKey(trip);
  const kept = { ...trip, arriveBy: null };
  const next: RecentRoad[] = [{ trip: kept, traits, savedMs: nowMs }, ...loadRoads().filter((r) => tripKey(r.trip) !== key)].slice(0, MAX_ROADS);
  try {
    localStorage.setItem(KEY, JSON.stringify(next.map((r): Stored => ({ search: tripToSearch(r.trip), traits: r.traits, savedMs: r.savedMs }))));
  } catch {
    /* storage unavailable: the road just isn't remembered */
  }
  return next;
}
