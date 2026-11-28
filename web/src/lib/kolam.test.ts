import { describe, expect, it } from 'vitest';
import type { RoadTraits } from '../domain/fingerprint';
import { gridSize, kolamGeometry, openCorners, quadLength } from './kolam';

const traits = (t: Partial<RoadTraits>): RoadTraits => ({
  km: 285,
  climbM: 610,
  ghats: 0,
  rivers: 0,
  borders: 0,
  passes: 0,
  nightShare: 0.25,
  supplyGapKm: null,
  bestMonths: null,
  ...t,
});

const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;
const ofKind = (g: ReturnType<typeof kolamGeometry>, kind: string) => g.accents.filter((a) => a.kind === kind);

describe('the road kolam', () => {
  it('draws the same kolam for the same road, and another for another seed', () => {
    const t = traits({ ghats: 2, rivers: 3, borders: 1, supplyGapKm: 70 });
    expect(kolamGeometry(t, 'mumbai-pune')).toEqual(kolamGeometry(t, 'mumbai-pune'));
    expect(kolamGeometry(t, 'mumbai-pune').path).not.toBe(kolamGeometry(t, 'chennai-madurai').path);
  });

  it('is one unbroken line that passes every dot on all four sides', () => {
    for (const km of [20, 90, 300, 700, 2500]) {
      for (const seed of ['a', 'b', 'c']) {
        const g = kolamGeometry(traits({ km, ghats: 3, rivers: 4, borders: 2, supplyGapKm: 150 }), seed);
        // One closed subpath...
        expect(count(g.path, /M/g)).toBe(1);
        expect(g.path.endsWith('Z')).toBe(true);
        // ...made of all the board's segments: four corner cuts round each dot.
        expect(count(g.path, /Q/g)).toBe(4 * g.dots.length);
        expect(g.length).toBeGreaterThan(0);
        for (const d of g.dots) {
          expect(d.x).toBeGreaterThan(0);
          expect(d.x).toBeLessThan(100);
        }
      }
    }
  });

  it('grows the dot grid with the distance', () => {
    expect(gridSize(20)).toBe(3);
    expect(gridSize(100)).toBe(4);
    expect(gridSize(285)).toBe(6);
    expect(gridSize(5000)).toBe(9);
    for (let km = 10; km < 4000; km *= 1.3) expect(gridSize(km * 1.3)).toBeGreaterThanOrEqual(gridSize(km));
    const g = kolamGeometry(traits({ km: 285 }), 's');
    expect([g.cols, g.rows, g.dots.length]).toEqual([6, 6, 36]);
  });

  it('makes a loop per ghat, a marked crossing per river and a frame break per border', () => {
    const g = kolamGeometry(traits({ ghats: 3, rivers: 2, borders: 2 }), 'traits');
    expect(ofKind(g, 'ghat')).toHaveLength(3);
    expect(ofKind(g, 'river')).toHaveLength(2);
    expect(ofKind(g, 'border')).toHaveLength(2);
    expect(count(g.frame, /M/g)).toBe(2);
    expect(g.warmth).toBe(0.25);
  });

  it('leaves corners open for a long supply gap', () => {
    expect(openCorners(null, 6)).toBe(0);
    expect(openCorners(59, 6)).toBe(0);
    expect(openCorners(130, 6)).toBe(2);
    expect(openCorners(900, 6)).toBe(4);
    expect(openCorners(900, 3)).toBe(1);
    const g = kolamGeometry(traits({ supplyGapKm: 130 }), 'gap');
    expect(ofKind(g, 'gap')).toHaveLength(2);
    expect(g.dots).toHaveLength(34);
  });

  it('draws nothing for traits that have not loaded', () => {
    const g = kolamGeometry(traits({ ghats: null, rivers: null, borders: null, nightShare: null }), 'loading');
    expect(g.accents).toEqual([]);
    expect(g.frame).toBe('M2 2H98V98H2Z');
    expect(g.warmth).toBeNull();
  });

  it('keeps the kolam it had when a late trait arrives, adding to it', () => {
    const before = kolamGeometry(traits({ ghats: 1, rivers: null }), 'late');
    const after = kolamGeometry(traits({ ghats: 1, rivers: 2 }), 'late');
    expect(after.dots).toEqual(before.dots);
    expect(ofKind(after, 'ghat')).toEqual(ofKind(before, 'ghat'));
  });

  it('measures a quadratic curve for the draw-in', () => {
    expect(quadLength({ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(10, 6);
  });
});
