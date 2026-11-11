import { describe, expect, it } from 'vitest';
import { terrariumMetres, tileFor, zoomForSpacing } from './elevation';

describe('terrain tiles', () => {
  it('decodes Terrarium pixels to metres', () => {
    expect(terrariumMetres(128, 0, 0)).toBe(0);
    expect(terrariumMetres(131, 232, 0)).toBe(1000);
    expect(terrariumMetres(127, 0, 128)).toBe(-255.5);
  });

  it('finds the tile and pixel for a point', () => {
    // Greenwich on the equator sits on the corner of four tiles.
    expect(tileFor(0, 0, 1)).toEqual({ x: 1, y: 1, px: 0, py: 0 });
    const t = tileFor(32.8992, 77.1953, 9);
    expect(t).toMatchObject({ x: 365, y: 206 });
    expect(t.px).toBeGreaterThanOrEqual(0);
    expect(t.py).toBeLessThan(256);
  });

  it('uses finer tiles for closely spaced checkpoints', () => {
    expect(zoomForSpacing(16)).toBe(9);
    expect(zoomForSpacing(5)).toBe(11);
    expect(zoomForSpacing(0.5)).toBe(12);
  });
});
