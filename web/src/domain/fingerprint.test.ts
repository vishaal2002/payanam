import { describe, expect, it } from 'vitest';
import type { Checkpoint } from './journey';
import { bestMonthsText, climbOf, ghatsOf, nightShareOf, roadTraits, traitsLegend, type RoadTraits } from './fingerprint';
import type { MonthOutlook } from './season';

/** Checkpoints every `step` km with these elevations. */
function profile(step: number, heights: (number | undefined)[]): Checkpoint[] {
  return heights.map((h, index) => ({
    index,
    km: index * step,
    spanKm: step,
    lat: 0,
    lng: (index * step) / 111.195,
    elapsedS: index * step * 45,
    road: '',
    gradePct: 0,
    headingDeg: 90,
    ...(h !== undefined && { elevationM: h }),
  }));
}

describe('ghats', () => {
  it('counts a steep climb and a steep descent, not the gentle plateau between', () => {
    // Coast at 50 m; up the ghat to 600 m in 14 km; a plateau rising 100 m over 80 km; down 600 m in 10 km.
    const heights = [50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 150, 300, 450, 600];
    for (let k = 1; k <= 40; k++) heights.push(600 + (100 * k) / 40);
    heights.push(550, 400, 250, 100, 100);
    const cps = profile(2, heights);
    const ghats = ghatsOf(cps)!;
    expect(ghats).toHaveLength(2);
    expect(ghats[0]!.riseM).toBeGreaterThan(500);
    expect(ghats[1]!.riseM).toBeLessThan(-500);
    expect(climbOf(cps)).toBeCloseTo(650, 6);
  });

  it('carries a climb through small dips', () => {
    expect(ghatsOf(profile(2, [100, 180, 260, 240, 330, 420, 500]))).toHaveLength(1);
  });

  it('does not call a long gentle rise a ghat', () => {
    // 400 m over 60 km: under 300 m in any 15 km.
    expect(ghatsOf(profile(5, Array.from({ length: 13 }, (_, i) => 100 + (400 * i) / 12)))).toHaveLength(0);
  });

  it('reads a ghat between checkpoints 25 km apart on a long trip', () => {
    expect(ghatsOf(profile(25, [60, 60, 560, 580, 600]))).toHaveLength(1);
  });

  it('is unknown until elevations load', () => {
    expect(ghatsOf(profile(2, [100, undefined, 300]))).toBeNull();
    expect(climbOf(profile(2, [100, undefined, 300]))).toBeNull();
  });
});

describe('road traits', () => {
  it('reads what has loaded and leaves the rest unknown', () => {
    const cps = profile(10, [0, 0, 400, 400]);
    const t = roadTraits({ distanceKm: 30, checkpoints: cps, passes: [{ id: 'x', km: 20 }] }, { rivers: 2 });
    expect(t).toEqual({ km: 30, climbM: 400, ghats: 1, rivers: 2, borders: null, passes: 1, nightShare: null, supplyGapKm: null, bestMonths: null });
  });

  it('measures the share of the road driven after dark', () => {
    const cps = profile(10, [0, 0, 0, 0]);
    // On the equator at the equinox, the sun sets near 18:00 UTC at 0° east.
    const at = (h: number) => Date.UTC(2026, 2, 20, h);
    const readings = cps.map((checkpoint, i) => ({ checkpoint, etaMs: at(i < 2 ? 12 : 21) }));
    expect(nightShareOf(readings)).toBeCloseTo(0.5, 6);
  });
});

describe('the legend', () => {
  const t: RoadTraits = { km: 285, climbM: 612, ghats: 2, rivers: 1, borders: null, passes: 0, nightShare: 0.1, supplyGapKm: 30, bestMonths: 'Nov to Feb' };

  it('reads like a sentence of facts, leaving out what is unknown or nothing', () => {
    expect(traitsLegend(t, 'metric')).toBe('285 km · 2 ghats · 610 m climb · 1 river · best Nov to Feb');
    expect(traitsLegend({ ...t, ghats: null, climbM: null, rivers: 0, bestMonths: null, supplyGapKm: 84, borders: 1, passes: 2 }, 'metric')).toBe('285 km · 2 passes · 1 border · 84 km without a stop');
  });

  it('speaks imperial too', () => {
    expect(traitsLegend(t, 'imperial')).toBe('177 mi · 2 ghats · 2,010 ft climb · 1 river · best Nov to Feb');
  });

  it('names the calmest run of months, across the new year', () => {
    const months = Array.from({ length: 12 }, (_, month): MonthOutlook => ({ month, level: [10, 11, 0, 1].includes(month) ? 0 : 2, meanLevel: 0, worst: null }));
    expect(bestMonthsText({ months, best: [11, 0, 10, 1] })).toBe('Nov to Feb');
    expect(bestMonthsText({ months, best: [3] })).toBe('Apr');
    expect(bestMonthsText({ months, best: [3, 4] })).toBe('Apr and May');
    expect(bestMonthsText({ months, best: Array.from({ length: 12 }, (_, i) => i) })).toBeNull();
  });
});
