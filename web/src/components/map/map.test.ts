import { describe, expect, it } from 'vitest';
import type { TimedStop } from '../../domain/supply';
import { longestGap } from '../../domain/supply';
import { selectStops, worstStretchKm } from './decisiveStops';
import { approach, autoPose, homePadding, MAX_TILT, nearestKm, pointAlong } from './routeGeometry';

const path: [number, number][] = [
  [0, 0],
  [0, 1],
  [1, 1],
];
const pathKm = [0, 100, 200];

describe('route geometry', () => {
  it('interpolates a point along the path and clamps at the ends', () => {
    expect(pointAlong(path, pathKm, 50)).toEqual([0, 0.5]);
    expect(pointAlong(path, pathKm, 150)).toEqual([0.5, 1]);
    expect(pointAlong(path, pathKm, -5)).toEqual([0, 0]);
    expect(pointAlong(path, pathKm, 999)).toEqual([1, 1]);
    expect(pointAlong([[3, 4]], [0], 10)).toEqual([3, 4]);
  });

  it('finds the km under a pointer and how far off the line it is', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    const a = nearestKm(pts, pathKm, { x: 25, y: 6 });
    expect(a.km).toBeCloseTo(25);
    expect(a.dist).toBeCloseTo(6);
    const b = nearestKm(pts, pathKm, { x: 110, y: 160 });
    expect(b.km).toBeCloseTo(200);
    expect(nearestKm([], [], { x: 0, y: 0 }).dist).toBe(Infinity);
  });

  it('faces the auto along the road and keeps its tilt sane', () => {
    expect(autoPose(10, 0)).toEqual({ flip: false, tilt: 0 });
    expect(autoPose(-10, 0)).toEqual({ flip: true, tilt: 0 });
    // Up and to the right: nose up (a negative, anticlockwise turn on screen).
    expect(autoPose(10, -10).tilt).toBeCloseTo(-MAX_TILT);
    expect(autoPose(10, -2).tilt).toBeCloseTo(-11.31, 1);
    // Up and to the left, mirrored: still nose up.
    const left = autoPose(-10, -2);
    expect(left.flip).toBe(true);
    expect(left.tilt).toBeCloseTo(11.31, 1);
    // Straight down the screen keeps whichever way it faced.
    expect(autoPose(0.1, 10, true).flip).toBe(true);
    expect(autoPose(0.1, 10, false).flip).toBe(false);
  });

  it('gives India most of the screen on home, leaning away from the hero', () => {
    const p = homePadding({ x: 1440, y: 900 }, { topLeft: [880, 60], bottomRight: [70, 60] });
    expect(p.topLeft[0] + p.bottomRight[0]).toBeCloseTo(1440 * 0.45, -1);
    expect(p.topLeft[0]).toBeGreaterThan(p.bottomRight[0] * 8);
    expect(p.topLeft[1]).toBe(60);
    const roomy = { topLeft: [40, 40] as [number, number], bottomRight: [40, 40] as [number, number] };
    expect(homePadding({ x: 1440, y: 900 }, roomy)).toEqual(roomy);
  });

  it('eases toward a target without overshooting', () => {
    const half = approach(0, 10, 120, 120);
    expect(half).toBeCloseTo(5);
    expect(approach(9.9999, 10, 16)).toBe(10);
    expect(approach(0, 10, 16, 0)).toBe(10);
  });
});

const stop = (id: number, kind: TimedStop['kind'], km: number, open: boolean | null = null): TimedStop => ({
  id,
  kind,
  km,
  open,
  name: `${kind} ${id}`,
  lat: 0,
  lng: km / 100,
  hours: null,
  etaMs: km * 60_000,
});

describe('decisive stops', () => {
  it('finds the middle of the longest run at the highest level', () => {
    const pts = [
      { km: 0, level: 0 as const },
      { km: 10, level: 2 as const },
      { km: 20, level: 1 as const },
      { km: 30, level: 2 as const },
      { km: 40, level: 2 as const },
      { km: 50, level: 2 as const },
      { km: 60, level: null },
    ];
    expect(worstStretchKm(pts)).toBe(40);
    expect(worstStretchKm([{ km: 0, level: 0 }, { km: 5, level: null }])).toBeNull();
  });

  it('pins the stops either side of a notable fuel gap, the hospital by the worst stretch, and ticks the rest', () => {
    const stops = [
      stop(1, 'fuel', 5),
      stop(2, 'fuel', 12),
      stop(3, 'fuel', 30, false),
      stop(4, 'fuel', 95),
      stop(5, 'hospital', 8),
      stop(6, 'hospital', 70),
      stop(7, 'hospital', 72, false),
      stop(8, 'food', 40),
    ];
    const keyStops = stops.filter((s) => s.kind === 'fuel');
    const gap = longestGap(keyStops.filter((s) => s.open !== false), 120);
    const sel = selectStops({ stops, key: 'fuel', keyStops, gap, worstKm: 73 });
    expect(sel.gap).toEqual({ fromKm: 12, toKm: 95 });
    expect(sel.decisive.map((d) => [d.stop.id, d.role])).toEqual([
      [2, 'before-gap'],
      [4, 'after-gap'],
      [6, 'hospital'],
    ]);
    expect(sel.ticks.map((s) => s.id)).toEqual([1, 3, 5, 7, 8]);
  });

  it('pins nothing on a short, calm trip and leaves the break stop to the break marker', () => {
    const stops = [stop(1, 'fuel', 5), stop(2, 'fuel', 30), stop(3, 'hospital', 20)];
    const keyStops = stops.slice(0, 2);
    const sel = selectStops({ stops, key: 'fuel', keyStops, gap: longestGap(keyStops, 50), worstKm: null, breakStopId: 2 });
    expect(sel.decisive).toEqual([]);
    expect(sel.gap).toBeNull();
    expect(sel.ticks.map((s) => s.id)).toEqual([1, 3]);
  });

  it("doesn't pin a hospital in the city at either end", () => {
    const stops = [stop(1, 'hospital', 1.5), stop(2, 'hospital', 48)];
    const atEnd = selectStops({ stops, key: 'fuel', keyStops: [], gap: null, worstKm: 0, distanceKm: 50 });
    expect(atEnd.decisive).toEqual([]);
    const mid = selectStops({ stops, key: 'fuel', keyStops: [], gap: null, worstKm: 30, distanceKm: 60 });
    expect(mid.decisive.map((d) => d.stop.id)).toEqual([2]);
  });

  it('brackets a gap that runs to the destination with only the stop before it', () => {
    const stops = [stop(1, 'ev', 10)];
    const sel = selectStops({ stops, key: 'ev', keyStops: stops, gap: longestGap(stops, 200), worstKm: null });
    expect(sel.decisive.map((d) => d.role)).toEqual(['before-gap']);
    expect(sel.gap).toEqual({ fromKm: 10, toKm: 200 });
  });
});
