/**
 * GDACS feeds (Global Disaster Alert and Coordination System, UN and European Commission). Keyless
 * and open to browsers. One event list serves every plan for half an hour, and a cyclone's zones are
 * fetched only when its centre is near the route, so a plan costs one or two requests at most.
 */
import { parseCycloneGeometry, parseEvents, type CycloneGeometry, type GdacsEvent } from '../domain/hazards';
import { getJson } from '../lib/http';

const GDACS_API = 'https://www.gdacs.org/gdacsapi/api';
const TTL_MS = 30 * 60_000;

interface Cached<T> {
  at: number;
  value: Promise<T>;
}

let events: Cached<GdacsEvent[]> | null = null;
const geometries = new Map<string, Cached<CycloneGeometry>>();

/** Resolves with `p` unless `signal` aborts first. The shared request itself is never cancelled by one caller. */
function race<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return p;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    p.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

function cached<T>(entry: Cached<T> | null | undefined, load: () => Promise<T>, keep: (c: Cached<T> | null) => void): Promise<T> {
  if (entry && Date.now() - entry.at < TTL_MS) return entry.value;
  const value = load();
  const next = { at: Date.now(), value };
  keep(next);
  // A failed fetch isn't kept, so the next plan asks again.
  value.catch(() => keep(null));
  return value;
}

/** Current GDACS events worldwide (about 100, 140 kB). */
export function fetchHazardEvents(signal?: AbortSignal): Promise<GdacsEvent[]> {
  const p = cached(
    events,
    () => getJson<unknown>(`${GDACS_API}/events/geteventlist/EVENTS4APP`, { service: 'GDACS', timeoutMs: 25_000, retries: 1 }).then(parseEvents),
    (c) => {
      events = c;
    },
  );
  return race(p, signal);
}

/** A cyclone's wind zones, track and cone for its latest episode. */
export function fetchCycloneGeometry(e: GdacsEvent, signal?: AbortSignal): Promise<CycloneGeometry> {
  const key = `${e.eventId}:${e.episodeId}`;
  const params = new URLSearchParams({ eventtype: 'TC', eventid: String(e.eventId), episodeid: String(e.episodeId) });
  const p = cached(
    geometries.get(key),
    () => getJson<unknown>(`${GDACS_API}/polygons/getgeometry?${params}`, { service: 'GDACS', timeoutMs: 25_000, retries: 1 }).then(parseCycloneGeometry),
    (c) => {
      if (c) geometries.set(key, c);
      else geometries.delete(key);
    },
  );
  return race(p, signal);
}
