/**
 * Trips saved for offline use: the whole plan (routes, the forecast read for every checkpoint, every
 * departure's evaluation) and the stops along the chosen route, kept in IndexedDB on this device.
 * Ghats and passes lose signal; a saved trip still opens there, as it was when you saved it.
 *
 * Nothing leaves the device. Storage can be unavailable (private windows, blocked site data), so
 * every call fails soft: saving reports false, loading returns null.
 */
import type { PlacedStop } from '../hooks/useStops';
import type { Plan } from '../domain/window';
import { tripToSearch, type TripRequest } from './trip';

export interface SavedTrip {
  /** The trip's link, which is also its key. */
  id: string;
  trip: TripRequest;
  plan: Plan;
  /** Stops along the route that was selected when it was saved. */
  stops: { journeyId: string; list: PlacedStop[] } | null;
  savedMs: number;
}

const DB = 'payanam';
const STORE = 'trips';
/** Plans are a few hundred kB each; a handful covers the trips people actually have coming up. */
const MAX_SAVED = 5;

/** The key ignores the deadline: the same road saved for 18:00 opens for a 19:00 deadline too. */
export const savedKey = (t: TripRequest) => tripToSearch({ ...t, arriveBy: null });

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB request failed'));
        };
      }),
  );
}

export async function listSaved(): Promise<SavedTrip[]> {
  try {
    const all = await run<SavedTrip[]>('readonly', (s) => s.getAll() as IDBRequest<SavedTrip[]>);
    return all.sort((a, b) => b.savedMs - a.savedMs);
  } catch {
    return [];
  }
}

export async function loadSaved(trip: TripRequest): Promise<SavedTrip | null> {
  try {
    return (await run<SavedTrip | undefined>('readonly', (s) => s.get(savedKey(trip)) as IDBRequest<SavedTrip | undefined>)) ?? null;
  } catch {
    return null;
  }
}

export async function saveTrip(entry: Omit<SavedTrip, 'id' | 'savedMs'>): Promise<boolean> {
  try {
    const id = savedKey(entry.trip);
    await run('readwrite', (s) => s.put({ ...entry, id, savedMs: Date.now() } satisfies SavedTrip));
    // Keep the newest few.
    const all = await listSaved();
    for (const old of all.slice(MAX_SAVED)) await run('readwrite', (s) => s.delete(old.id));
    // Ask the browser not to clear it under storage pressure (best effort; it may say no).
    void navigator.storage?.persist?.().catch(() => false);
    return true;
  } catch {
    return false;
  }
}

export async function removeSaved(trip: TripRequest): Promise<void> {
  try {
    await run('readwrite', (s) => s.delete(savedKey(trip)));
  } catch {
    /* nothing to remove */
  }
}

/** The app and its map work offline once a service worker has cached them (production builds only). */
export function registerOfflineShell() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
  });
}
