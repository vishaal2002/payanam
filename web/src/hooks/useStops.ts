import { useEffect, useState } from 'react';
import { fetchStopsAlong, type RoadStop } from '../api/stops';
import type { Journey } from '../domain/journey';
import type { ModeId } from '../domain/modes';
import { isAbort } from '../lib/http';

export interface PlacedStop extends RoadStop {
  /** Distance along the route, km. */
  km: number;
}

export type StopsState =
  | { status: 'idle' | 'loading' | 'error' }
  | { status: 'ready'; stops: PlacedStop[] };

const cache = new Map<string, { stops: PlacedStop[] }>();

/** Thin a path to at most `n` points, keeping its distance marks. */
function thin(j: Journey, n: number) {
  const step = Math.max(1, Math.ceil(j.path.length / n));
  const idx: number[] = [];
  for (let i = 0; i < j.path.length; i += step) idx.push(i);
  if (idx[idx.length - 1] !== j.path.length - 1) idx.push(j.path.length - 1);
  return idx.map((i) => ({ lat: j.path[i]![0], lng: j.path[i]![1], km: j.pathKm[i]! }));
}

/** A saved trip brings its own stops: put them where the hook will find them. */
export function seedStops(planKey: number, journeyId: string, stops: PlacedStop[]) {
  cache.set(`${planKey}:${journeyId}`, { stops });
}

/** Fuel, charging, hospitals, food and toilets along one route, from OpenStreetMap. Loads after the plan. */
export function useStops(journey: Journey | null, mode: ModeId, planKey: number): StopsState {
  // Only finished requests are stored; cached and in-flight states are derived during render.
  const [settled, setSettled] = useState<{ key: string; value: StopsState }>({ key: '', value: { status: 'idle' } });
  const cacheKey = journey ? `${planKey}:${journey.id}` : '';

  useEffect(() => {
    if (!journey || cache.has(cacheKey)) return;
    const ctrl = new AbortController();
    const pts = thin(journey, Math.min(220, Math.max(40, Math.round(journey.distanceKm / 3))));
    const onFoot = mode === 'bike' || mode === 'walk';
    fetchStopsAlong(pts, 700, onFoot, ctrl.signal)
      .then((raw) => {
        const placed = raw.map((s) => {
          let best = pts[0]!;
          let bestD = Infinity;
          for (const p of pts) {
            const d = (p.lat - s.lat) ** 2 + (p.lng - s.lng) ** 2;
            if (d < bestD) {
              bestD = d;
              best = p;
            }
          }
          return { ...s, km: best.km };
        });
        placed.sort((a, b) => a.km - b.km);
        const value = { stops: placed };
        cache.set(cacheKey, value);
        setSettled({ key: cacheKey, value: { status: 'ready', ...value } });
      })
      .catch((err) => {
        if (!isAbort(err)) setSettled({ key: cacheKey, value: { status: 'error' } });
      });
    return () => ctrl.abort();
  }, [journey, mode, cacheKey]);

  if (!journey) return { status: 'idle' };
  const hit = cache.get(cacheKey);
  if (hit) return { status: 'ready', ...hit };
  return settled.key === cacheKey ? settled.value : { status: 'loading' };
}
