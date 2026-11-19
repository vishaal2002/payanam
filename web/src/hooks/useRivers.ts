import { useEffect, useState } from 'react';
import { fetchRiverFlows, fetchRiverWays } from '../api/rivers';
import type { Journey } from '../domain/journey';
import { findCrossings, type RiverCrossing } from '../domain/rivers';
import type { Plan } from '../domain/window';
import { isAbort } from '../lib/http';

export type RiversState =
  | { status: 'idle' | 'loading' }
  /** `reason`: which half failed, for the line under the heading. */
  | { status: 'error'; reason: 'rivers' | 'flow' }
  | { status: 'ready'; crossings: RiverCrossing[] };

type Ready = Extract<RiversState, { status: 'ready' }>;

const cache = new Map<string, Ready>();

async function loadRivers(j: Journey, signal: AbortSignal): Promise<Ready> {
  const ways = await fetchRiverWays(j.path.map(([lat, lng]) => ({ lat, lng })), signal).catch((err) => {
    if (isAbort(err)) throw err;
    throw new RiversError('rivers');
  });
  const crossings = findCrossings(j, ways);
  if (!crossings.length) return { status: 'ready', crossings: [] };
  const flows = await fetchRiverFlows(crossings, signal).catch((err) => {
    if (isAbort(err)) throw err;
    throw new RiversError('flow');
  });
  return { status: 'ready', crossings: crossings.map((c, i) => ({ ...c, flow: flows[i] ?? null })) };
}

class RiversError extends Error {
  readonly reason: 'rivers' | 'flow';
  constructor(reason: 'rivers' | 'flow') {
    super(reason);
    this.reason = reason;
  }
}

/**
 * Rivers the selected route crosses, with their forecast flow. Loads after the plan and never blocks
 * it. Depends on the route only: how each river reads at a departure is worked out from the
 * evaluation, so dragging the departure costs nothing.
 */
export function useRivers(plan: Plan | null, journeyIndex: number): RiversState {
  const journey = plan?.journeys[journeyIndex] ?? null;
  const key = plan && journey ? `${plan.createdMs}:${journey.id}` : '';
  const [settled, setSettled] = useState<{ key: string; value: RiversState }>({ key: '', value: { status: 'idle' } });

  useEffect(() => {
    if (!journey || cache.has(key)) return;
    const ctrl = new AbortController();
    loadRivers(journey, ctrl.signal)
      .then((value) => {
        cache.set(key, value);
        setSettled({ key, value });
      })
      .catch((err) => {
        if (isAbort(err) || ctrl.signal.aborted) return;
        setSettled({ key, value: { status: 'error', reason: err instanceof RiversError ? err.reason : 'rivers' } });
      });
    return () => ctrl.abort();
  }, [journey, key]);

  if (!journey) return { status: 'idle' };
  return cache.get(key) ?? (settled.key === key ? settled.value : { status: 'loading' });
}
