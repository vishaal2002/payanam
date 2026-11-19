import { useEffect, useState } from 'react';
import { fetchClimates } from '../api/climate';
import { seasonOutlook, seasonSamples, type SeasonOutlook, type SeasonSample } from '../domain/season';
import type { Plan } from '../domain/window';
import { isAbort } from '../lib/http';

export type SeasonState =
  | { status: 'idle' | 'loading' | 'error' }
  /** `journeyId`: the route this outlook was read for. */
  | { status: 'ready'; outlook: SeasonOutlook; samples: SeasonSample[]; journeyId: string };

type Ready = Extract<SeasonState, { status: 'ready' }>;

const cache = new Map<string, Ready>();

/**
 * Month-by-month climate for the selected route, from NASA POWER (one request per place, cached on
 * the device for months). Loads after the plan; never blocks it.
 */
export function useSeason(plan: Plan | null, journeyIndex: number): SeasonState {
  const journey = plan?.journeys[journeyIndex] ?? null;
  const mode = plan?.mode ?? null;
  const key = journey && mode ? `${journey.id}:${mode.id}:${plan!.createdMs}` : '';
  const [settled, setSettled] = useState<{ key: string; value: SeasonState }>({ key: '', value: { status: 'idle' } });

  useEffect(() => {
    if (!journey || !mode || cache.has(key)) return;
    const ctrl = new AbortController();
    const points = seasonSamples(journey);
    fetchClimates(points, ctrl.signal)
      .then((climates) => {
        if (ctrl.signal.aborted) return;
        if (!climates.some(Boolean)) {
          setSettled({ key, value: { status: 'error' } });
          return;
        }
        const samples: SeasonSample[] = points.map((cp, i) => ({
          km: cp.km,
          lat: cp.lat,
          lng: cp.lng,
          road: cp.road,
          elevationM: cp.elevationM ?? null,
          ...(cp.passId ? { passId: cp.passId } : {}),
          climate: climates[i] ?? null,
        }));
        const value: Ready = { status: 'ready', outlook: seasonOutlook(samples, mode), samples, journeyId: journey.id };
        cache.set(key, value);
        setSettled({ key, value });
      })
      .catch((err) => {
        if (!isAbort(err) && !ctrl.signal.aborted) setSettled({ key, value: { status: 'error' } });
      });
    return () => ctrl.abort();
  }, [journey, mode, key]);

  if (!journey) return { status: 'idle' };
  return cache.get(key) ?? (settled.key === key ? settled.value : { status: 'loading' });
}
