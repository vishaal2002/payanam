import { describe, expect, it } from 'vitest';
import { buildField, contains, gridPoints, sampleField } from './windField';

const b = { south: 0, north: 10, west: 0, east: 10 };

describe('wind field', () => {
  it('turns a wind FROM the west into an eastward vector', () => {
    const f = buildField(b, 2, 2, Array(4).fill({ speed: 20, direction: 270 }));
    const [u, v] = sampleField(f, 5, 5)!;
    expect(u).toBeCloseTo(20);
    expect(v).toBeCloseTo(0);
  });

  it('interpolates between nodes and refuses points outside', () => {
    const pts = gridPoints(b, 2, 2);
    expect(pts[1]).toEqual({ lat: 0, lng: 10 });
    // north wind (from 0°) of 0 in the west column, 10 in the east column
    const f = buildField(b, 2, 2, pts.map((p) => ({ speed: p.lng, direction: 0 })));
    expect(sampleField(f, 5, 5)![1]).toBeCloseTo(-5);
    expect(sampleField(f, 11, 5)).toBeNull();
  });

  it('checks containment', () => {
    expect(contains(b, { south: 1, north: 9, west: 1, east: 9 })).toBe(true);
    expect(contains(b, { south: -1, north: 9, west: 1, east: 9 })).toBe(false);
  });
});
