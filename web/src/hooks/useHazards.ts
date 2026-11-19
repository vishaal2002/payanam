import { useEffect, useState } from 'react';
import { fetchCycloneGeometry, fetchHazardEvents } from '../api/hazards';
import { cyclonesNear, hazardsOnRoute, type CycloneGeometry, type RouteHazard } from '../domain/hazards';
import type { Journey } from '../domain/journey';
import type { Plan } from '../domain/window';
import { isAbort } from '../lib/http';

export type HazardsState =
  | { status: 'idle' | 'loading' | 'error' }
  | { status: 'ready'; hazards: RouteHazard[]; journey: Journey; readMs: number };

type Ready = Extract<HazardsState, { status: 'ready' }>;

const cache = new Map<string, Ready>();

async function loadHazards(journey: Journey, signal: AbortSignal): Promise<Ready> {
  const events = await fetchHazardEvents(signal);
  const geometries = new Map<string, CycloneGeometry | null>();
  // One at a time, and only storms near the road: GDACS asks for a low request rate.
  for (const e of cyclonesNear(journey, events)) {
    try {
      geometries.set(e.id, await fetchCycloneGeometry(e, signal));
    } catch (err) {
      if (isAbort(err) || signal.aborted) throw err;
      geometries.set(e.id, null);
    }
  }
  const readMs = Date.now();
  return { status: 'ready', hazards: hazardsOnRoute(journey, events, geometries, readMs), journey, readMs };
}

/** GDACS alerts touching the selected route. Loads after the plan; never blocks it. */
export function useHazards(plan: Plan | null, journeyIndex: number): HazardsState {
  const journey = plan?.journeys[journeyIndex] ?? null;
  const key = plan && journey ? `${plan.createdMs}:${journey.id}` : '';
  const [settled, setSettled] = useState<{ key: string; value: HazardsState }>({ key: '', value: { status: 'idle' } });

  useEffect(() => {
    if (!journey || !key || cache.has(key)) return;
    const ctrl = new AbortController();
    loadHazards(journey, ctrl.signal)
      .then((value) => {
        cache.set(key, value);
        setSettled({ key, value });
      })
      .catch((err) => {
        if (!isAbort(err) && !ctrl.signal.aborted) setSettled({ key, value: { status: 'error' } });
      });
    return () => ctrl.abort();
  }, [journey, key]);

  if (!journey) return { status: 'idle' };
  return cache.get(key) ?? (settled.key === key ? settled.value : { status: 'loading' });
}
