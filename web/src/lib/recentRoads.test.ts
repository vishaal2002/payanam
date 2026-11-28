import { beforeEach, describe, expect, it } from 'vitest';
import type { RoadTraits } from '../domain/fingerprint';
import { loadRoads, MAX_ROADS, rememberRoad } from './recentRoads';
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

const place = (name: string, lat: number, lng: number) => ({ id: `${lat},${lng}`, name, detail: '', lat, lng });
const mumbai = place('Mumbai', 19.076, 72.8777);
const pune = place('Pune', 18.5204, 73.8567);
const trip: TripRequest = { from: mumbai, to: pune, mode: 'car', loadLbs: 38_000, via: [], arriveBy: null, evRangeKm: null };

const traits = (km: number, extra: Partial<RoadTraits> = {}): RoadTraits => ({
  km,
  climbM: 610,
  ghats: 2,
  rivers: null,
  borders: null,
  passes: 0,
  nightShare: 0.1,
  supplyGapKm: null,
  bestMonths: null,
  ...extra,
});

describe('your roads', () => {
  it('remembers a road with its traits, newest first', () => {
    rememberRoad(trip, traits(150), 1000);
    const next = rememberRoad({ ...trip, to: place('Nashik', 19.9975, 73.7898) }, traits(170), 2000);
    expect(next.map((r) => r.trip.to.name)).toEqual(['Nashik', 'Pune']);
    const loaded = loadRoads();
    expect(loaded.map((r) => r.savedMs)).toEqual([2000, 1000]);
    expect(loaded[1]!.traits).toEqual(traits(150));
    expect(loaded[1]!.trip.from.name).toBe('Mumbai');
  });

  it('updates the same trip in place as more of its traits load', () => {
    rememberRoad(trip, traits(150), 1000);
    rememberRoad(trip, traits(150, { rivers: 3, bestMonths: 'Nov to Feb' }), 1500);
    const roads = loadRoads();
    expect(roads).toHaveLength(1);
    expect(roads[0]!.traits.rivers).toBe(3);
    expect(roads[0]!.traits.bestMonths).toBe('Nov to Feb');
  });

  it('drops the "arrive by", which is in the past by the time the road is opened again', () => {
    rememberRoad({ ...trip, arriveBy: Date.UTC(2026, 10, 12, 10) }, traits(150), 1000);
    expect(loadRoads()[0]!.trip.arriveBy).toBeNull();
  });

  it(`keeps the newest ${MAX_ROADS}`, () => {
    for (let i = 0; i < MAX_ROADS + 2; i++) rememberRoad({ ...trip, to: place(`Town ${i}`, 18 + i / 10, 74) }, traits(100 + i), 1000 + i);
    const roads = loadRoads();
    expect(roads).toHaveLength(MAX_ROADS);
    expect(roads[0]!.trip.to.name).toBe(`Town ${MAX_ROADS + 1}`);
  });

  it('skips stored entries that no longer read as a trip or as traits', () => {
    store.set(
      'payanam.roads.v1',
      JSON.stringify([
        { search: '?from=nonsense', traits: traits(1), savedMs: 3 },
        { search: '?from=19.07600~72.87770~Mumbai~&to=18.52040~73.85670~Pune~&mode=car', traits: { km: 'far' }, savedMs: 2 },
        { search: '?from=19.07600~72.87770~Mumbai~&to=18.52040~73.85670~Pune~&mode=car', traits: traits(150), savedMs: 1 },
      ]),
    );
    const roads = loadRoads();
    expect(roads).toHaveLength(1);
    expect(roads[0]!.trip.to.name).toBe('Pune');
    store.set('payanam.roads.v1', 'not json');
    expect(loadRoads()).toEqual([]);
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
    expect(rememberRoad(trip, traits(150), 1)).toHaveLength(1);
    expect(loadRoads()).toEqual([]);
  });
});
