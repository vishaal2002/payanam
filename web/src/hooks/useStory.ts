import { useEffect, useState } from 'react';
import { fetchRegion, type Region } from '../api/regions';
import { fetchWikiNear, type WikiPlace } from '../api/wiki';
import type { Journey } from '../domain/journey';
import { bordersFrom, pickPlaces, pointAtKm, type Border, type PlaceOnRoute } from '../domain/story';
import { isAbort } from '../lib/http';

export type StoryState =
  | { status: 'idle' | 'loading' | 'error' }
  | { status: 'ready'; places: PlaceOnRoute[]; borders: Border[]; partial: boolean };

const cache = new Map<string, Extract<StoryState, { status: 'ready' }>>();

/** Run `fn` over `items` with at most `limit` in flight (Wikimedia asks for 3 or fewer). */
async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** `n` evenly spaced marks along a journey, ends included. */
function marks(j: Journey, n: number): number[] {
  return Array.from({ length: n }, (_, i) => (j.distanceKm * i) / Math.max(1, n - 1));
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

async function regionAt(j: Journey, km: number, signal: AbortSignal): Promise<Region | null> {
  const p = pointAtKm(j, km);
  return fetchRegion(p.lat, p.lng, signal).catch((err) => {
    if (isAbort(err)) throw err;
    return null;
  });
}

const sameRegion = (a: Region | null, b: Region | null) => a?.state === b?.state && a?.country === b?.country;

/** Bisect between samples whose region differs until the gap is under ~6 km (at most 3 steps each). */
async function refineBorders(j: Journey, samples: { km: number; region: Region | null }[], signal: AbortSignal) {
  const known = samples.filter((s) => s.region !== null);
  const pairs = known.slice(1).map((b, i) => [known[i]!, b] as const).filter(([a, b]) => !sameRegion(a.region, b.region));
  const extra = await mapLimit(pairs, 1, async ([a0, b0]) => {
    let a = a0;
    let b = b0;
    const found: { km: number; region: Region | null }[] = [];
    for (let step = 0; step < 3 && b.km - a.km > 6; step++) {
      let km = (a.km + b.km) / 2;
      let region = await regionAt(j, km, signal);
      // Open water, or a throttled reply: look a kilometre on before giving up on this border.
      if (!region) region = await regionAt(j, (km = Math.min(b.km - 0.5, km + 1)), signal);
      if (!region) break;
      const mid = { km, region };
      found.push(mid);
      if (sameRegion(region, a.region)) a = mid;
      else b = mid;
    }
    return found;
  });
  return [...samples, ...extra.flat()].sort((x, y) => x.km - y.km);
}

async function loadStory(j: Journey, signal: AbortSignal) {
  // Wikipedia searches a 10 km circle; spacing samples ~18 km apart covers short trips fully
  // and gives long ones a highlight every stretch without more than 14 calls.
  const wikiKm = marks(j, clamp(Math.ceil(j.distanceKm / 18) + 1, 2, 14));
  const regionKm = marks(j, clamp(Math.ceil(j.distanceKm / 30) + 1, 2, 16));

  const [wiki, regions] = await Promise.all([
    mapLimit(wikiKm, 3, (km) => {
      const p = pointAtKm(j, km);
      return fetchWikiNear(p.lat, p.lng, signal).catch((err): WikiPlace[] | null => {
        if (isAbort(err)) throw err;
        return null;
      });
    }),
    // One at a time: Photon is a community server and throttles bursts.
    mapLimit(regionKm, 1, (km) => {
      const p = pointAtKm(j, km);
      return fetchRegion(p.lat, p.lng, signal).catch((err): Region | null | undefined => {
        if (isAbort(err)) throw err;
        return undefined;
      });
    }),
  ]);

  // Narrow each change of region by bisection, so "Enter Karnataka" lands within a few km.
  const samples = regionKm.map((km, i) => ({ km, region: regions[i] ?? null }));
  const refined = await refineBorders(j, samples, signal);

  const wikiOk = wiki.filter((w) => w !== null);
  const regionOk = regions.filter((r) => r !== undefined);
  if (!wikiOk.length && !regionOk.length) throw new Error('story unavailable');
  return {
    status: 'ready' as const,
    places: pickPlaces(wikiOk.flat(), j),
    borders: bordersFrom(refined),
    partial: wikiOk.length < wiki.length || regionOk.length < regions.length,
  };
}

/** Places, borders and landmarks along one route. Loads after the plan; never blocks it. */
export function useStory(journey: Journey | null, planKey: number): StoryState {
  const [settled, setSettled] = useState<{ key: string; value: StoryState }>({ key: '', value: { status: 'idle' } });
  const cacheKey = journey ? `${planKey}:${journey.id}` : '';

  useEffect(() => {
    if (!journey || cache.has(cacheKey)) return;
    const ctrl = new AbortController();
    loadStory(journey, ctrl.signal)
      .then((value) => {
        cache.set(cacheKey, value);
        setSettled({ key: cacheKey, value });
      })
      .catch((err) => {
        if (!isAbort(err) && !ctrl.signal.aborted) setSettled({ key: cacheKey, value: { status: 'error' } });
      });
    return () => ctrl.abort();
  }, [journey, cacheKey]);

  if (!journey) return { status: 'idle' };
  return cache.get(cacheKey) ?? (settled.key === cacheKey ? settled.value : { status: 'loading' });
}
