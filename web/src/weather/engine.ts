import { ApiError } from '../lib/http';
import type { WeatherMonitor } from './monitor';
import type { LatLng, PointForecast, ProviderId, WeatherProvider } from './types';

/**
 * The weather engine: one call for a set of route points, any number of providers behind it.
 *
 *  - Geographic cache: route checkpoints are already snapped to a forecast grid upstream
 *    (domain/window.ts), so a cell is fetched once for every route, mode and re-plan that crosses it.
 *  - Dedup: a cell already being fetched is awaited, never requested twice.
 *  - Fallback: providers are tried in configured order. One that is resting, over its budget, or
 *    fails is skipped, and the next takes only the points still missing.
 *  - Honest failure: if a point can't be had from anyone, the call fails with every reason. Nothing
 *    is invented to fill the gap.
 */

export interface EngineOptions {
  providers: WeatherProvider[];
  monitor: WeatherMonitor;
  /** How long a fetched forecast stays fresh enough to reuse. */
  ttlMs?: number;
  now?: () => number;
}

interface Entry {
  value: PointForecast;
  days: number;
  expiresMs: number;
}

export const cellKey = (p: LatLng) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;

export function createWeatherEngine({ providers, monitor, ttlMs = 30 * 60_000, now = Date.now }: EngineOptions) {
  const cache = new Map<string, Entry>();
  const inflight = new Map<string, Promise<PointForecast | null>>();

  async function forecasts(points: LatLng[], days: number, signal?: AbortSignal): Promise<PointForecast[]> {
    const t = now();
    const found = new Map<string, PointForecast>();
    const waiting: [string, Promise<PointForecast | null>][] = [];
    const missing: LatLng[] = [];
    const seen = new Set<string>();

    for (const p of points) {
      const k = cellKey(p);
      if (seen.has(k)) continue;
      seen.add(k);
      const hit = cache.get(k);
      if (hit && hit.expiresMs > t && hit.days >= days) found.set(k, hit.value);
      else if (inflight.has(k)) waiting.push([k, inflight.get(k)!]);
      else missing.push(p);
    }

    // Claim the missing cells so a concurrent call waits for this one instead of refetching.
    const settle = new Map<string, (f: PointForecast | null) => void>();
    for (const p of missing) {
      const k = cellKey(p);
      inflight.set(k, new Promise((resolve) => settle.set(k, resolve)));
    }
    const fill = (p: LatLng, f: PointForecast) => {
      const k = cellKey(p);
      cache.set(k, { value: f, days, expiresMs: now() + ttlMs });
      found.set(k, f);
      settle.get(k)?.(f);
      settle.delete(k);
      inflight.delete(k);
    };

    const reasons: string[] = [];
    try {
      for (const provider of providers) {
        const remaining = missing.filter((p) => !found.has(cellKey(p)));
        if (!remaining.length) break;
        const cost = provider.cost(remaining, days);
        const blocked = monitor.blocked(provider.id, cost);
        if (blocked) {
          reasons.push(`${provider.name}: ${blocked}`);
          continue;
        }
        monitor.spend(provider.id, cost);
        try {
          await provider.fetch(remaining, { days, signal, onPoint: fill });
          monitor.ok(provider.id);
        } catch (err) {
          if (signal?.aborted) throw err;
          const e = err instanceof ApiError ? err : new ApiError(provider.name, 'parse', `${provider.name} returned data Payanam couldn't read.`);
          monitor.fail(provider.id, e.kind, e.message);
          reasons.push(e.message);
        }
      }
    } finally {
      // Anything not filled is released, so the next call can try again.
      for (const [k, resolve] of settle) {
        resolve(null);
        inflight.delete(k);
      }
    }

    for (const [k, pending] of waiting) {
      const f = await pending;
      if (f) found.set(k, f);
    }

    const lost = points.filter((p) => !found.has(cellKey(p)));
    if (lost.length) {
      const tried = reasons.length ? ` ${reasons.join(' ')}` : '';
      throw new ApiError(
        'Forecast',
        'server',
        `No forecast service could answer for ${lost.length === points.length ? 'this route' : `${lost.length} points on this route`} right now.${tried}`,
      );
    }
    return points.map((p) => found.get(cellKey(p))!);
  }

  return {
    forecasts,
    /** Providers in the order they're tried. */
    order: (): ProviderId[] => providers.map((p) => p.id),
    clear: () => cache.clear(),
  };
}
