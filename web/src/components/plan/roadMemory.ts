/**
 * What the plan remembers and shares between its parts:
 *  - the road's traits, worked out by the plan panels as rivers, borders and the season load, and
 *    read by the journey header for its kolam (the two are siblings, so a tiny store joins them);
 *  - the "since you last looked" comparison, read once per plan before the new snapshot is saved.
 */
import { useSyncExternalStore } from 'react';
import type { RoadTraits } from '../../domain/fingerprint';
import { snapshotOf, type Snapshot } from '../../domain/since';
import type { VerdictTone } from '../../domain/verdict';
import type { Plan } from '../../domain/window';
import { loadSnapshot, saveSnapshot, tripKey } from '../../lib/lastSeen';
import type { TripRequest } from '../../lib/trip';

/* ---------- Road traits, by trip key ---------- */

let traits: { key: string; traits: RoadTraits } | null = null;
const listeners = new Set<() => void>();

export function publishTraits(key: string, next: RoadTraits): void {
  if (traits?.key === key && JSON.stringify(traits.traits) === JSON.stringify(next)) return;
  traits = { key, traits: next };
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The latest traits published for this trip, or null before the plan panels have worked them out. */
export function useRoadTraits(key: string | null): RoadTraits | null {
  const snap = useSyncExternalStore(subscribe, () => traits, () => null);
  return key && snap?.key === key ? snap.traits : null;
}

/* ---------- Since you last looked ---------- */

export interface SinceRead {
  prev: Snapshot | null;
  now: Snapshot;
}

/** One read per plan: StrictMode's double effects and remounts must not compare a plan with itself. */
const reads = new Map<number, SinceRead>();

/**
 * The snapshot stored for this trip before this plan, and this plan's own (which replaces it on
 * the device). Idempotent per plan.
 */
export function readSince(plan: Plan, trip: TripRequest, tone: VerdictTone, nowMs = Date.now()): SinceRead {
  const hit = reads.get(plan.createdMs);
  if (hit) return hit;
  const key = tripKey(trip);
  const prev = loadSnapshot(key);
  const now = snapshotOf(plan, null, tone, nowMs);
  saveSnapshot(key, now);
  const read = { prev, now };
  reads.set(plan.createdMs, read);
  return read;
}
