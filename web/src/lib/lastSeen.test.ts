import { beforeEach, describe, expect, it } from 'vitest';
import type { Snapshot } from '../domain/since';
import { loadSnapshot, MAX_SNAPSHOTS, saveSnapshot, tripKey } from './lastSeen';
import type { TripRequest } from './trip';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  globalThis.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: () => null,
    length: 0,
  } as Storage;
});

const place = (name: string, lat: number, lng: number) => ({ id: name, name, detail: '', lat, lng });
const trip: TripRequest = { from: place('Mumbai', 19.076, 72.8777), to: place('Pune', 18.5204, 73.8567), mode: 'car', loadLbs: 38_000 };

const snap = (savedMs: number): Snapshot => ({
  v: 1,
  savedMs,
  bestDepartMs: savedMs + 3_600_000,
  bestOffset: 1,
  arriveMs: savedMs + 3 * 3_600_000,
  tone: 'care',
  worst: 1,
  worstFactor: 'heavy rain',
  worstKm: 40,
});

describe('tripKey', () => {
  it('is the same trip however it was opened: the load, deadline and range do not matter', () => {
    const k = tripKey(trip);
    expect(tripKey({ ...trip, loadLbs: 10_000, arriveBy: 123, evRangeKm: 250 } as TripRequest)).toBe(k);
    // About 100 m: a pin dropped a few metres away is still the same place.
    expect(tripKey({ ...trip, from: place('Mumbai', 19.0761, 72.8778) })).toBe(k);
  });

  it('tells apart modes, ends and stops on the way', () => {
    const k = tripKey(trip);
    expect(tripKey({ ...trip, mode: 'motorcycle' })).not.toBe(k);
    expect(tripKey({ ...trip, to: place('Nashik', 19.9975, 73.7898) })).not.toBe(k);
    expect(tripKey({ ...trip, via: [place('Lonavala', 18.7546, 73.4062)] })).not.toBe(k);
  });
});

describe('last-seen snapshots', () => {
  it('round-trips a snapshot per trip', () => {
    expect(loadSnapshot(tripKey(trip))).toBeNull();
    saveSnapshot(tripKey(trip), snap(1000));
    expect(loadSnapshot(tripKey(trip))).toEqual(snap(1000));
    expect(loadSnapshot(tripKey({ ...trip, mode: 'truck' }))).toBeNull();
  });

  it('replaces the older snapshot of the same trip', () => {
    saveSnapshot('a', snap(1000));
    saveSnapshot('a', snap(2000));
    expect(loadSnapshot('a')?.savedMs).toBe(2000);
  });

  it('keeps the newest trips once past its cap', () => {
    for (let i = 0; i <= MAX_SNAPSHOTS; i++) saveSnapshot(`t${i}`, snap(1000 + i));
    expect(loadSnapshot('t0')).toBeNull();
    expect(loadSnapshot(`t${MAX_SNAPSHOTS}`)?.savedMs).toBe(1000 + MAX_SNAPSHOTS);
    expect(Object.keys(JSON.parse(store.get('payanam.lastSeen.v1')!))).toHaveLength(MAX_SNAPSHOTS);
  });

  it('drops entries that are not snapshots, and survives junk in storage', () => {
    store.set('payanam.lastSeen.v1', JSON.stringify({ good: snap(5), bad: { v: 1, savedMs: 'yesterday' } }));
    expect(loadSnapshot('good')?.savedMs).toBe(5);
    expect(loadSnapshot('bad')).toBeNull();
    store.set('payanam.lastSeen.v1', '{not json');
    expect(loadSnapshot('good')).toBeNull();
  });

  it('carries on when storage is blocked', () => {
    globalThis.localStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    } as unknown as Storage;
    expect(() => saveSnapshot('a', snap(1))).not.toThrow();
    expect(loadSnapshot('a')).toBeNull();
  });
});
