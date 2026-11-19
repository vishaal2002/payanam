/**
 * Routes kept on the device for a few hours. The same trip planned again doesn't ask the public
 * routing server a second time. A different stop on the way is a different route, so it still asks.
 */
import type { RawRoute } from '../api/routing';
import { idbDelete, idbGetMany, idbPutMany } from './idb';

const STORE = 'routes';
const TTL_MS = 6 * 3_600_000;

interface Row {
  routes: RawRoute[];
  savedAt: number;
}

const memory = new Map<string, Row>();
const flight = new Map<string, Promise<RawRoute[]>>();

export function routeKey(profile: string, points: readonly { lat: number; lng: number }[]): string {
  return `${profile}|${points.map((p) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`).join(';')}`;
}

async function read(key: string): Promise<Row | null> {
  const hit = memory.get(key);
  if (hit) return fresh(key, hit);
  try {
    const rows = await idbGetMany<Row>(STORE, [key]);
    const row = rows.get(key);
    if (!row) return null;
    return fresh(key, row);
  } catch {
    return null;
  }
}

function fresh(key: string, row: Row): Row | null {
  if (Date.now() - row.savedAt > TTL_MS) {
    memory.delete(key);
    void idbDelete(STORE, key).catch(() => undefined);
    return null;
  }
  memory.set(key, row);
  return row;
}

/** Return a stored route, or run `load` once and store what it returns. */
export function rememberRoute(key: string, load: () => Promise<RawRoute[]>): Promise<RawRoute[]> {
  const mem = memory.get(key);
  if (mem) {
    const row = fresh(key, mem);
    if (row) return Promise.resolve(row.routes);
  }
  const pending = flight.get(key);
  if (pending) return pending;
  const job = resolve(key, load).finally(() => flight.delete(key));
  flight.set(key, job);
  return job;
}

async function resolve(key: string, load: () => Promise<RawRoute[]>): Promise<RawRoute[]> {
  const stored = await read(key);
  if (stored) return stored.routes;
  const routes = await load();
  const row = { routes, savedAt: Date.now() };
  memory.set(key, row);
  void idbPutMany(STORE, [[key, row]]).catch(() => undefined);
  return routes;
}
