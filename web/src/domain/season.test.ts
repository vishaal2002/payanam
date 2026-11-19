import { describe, expect, it } from 'vitest';
import { parsePower, type Monthly, type PointClimate } from '../api/climate';
import type { Checkpoint } from './journey';
import { MODES } from './modes';
import { monthRuns, seasonOutlook, seasonSamples, seasonSummary, type SeasonSample } from './season';

const flat = (v: number | null): Monthly => Array.from({ length: 12 }, () => v);

function climate(over: Partial<PointClimate> = {}): PointClimate {
  return {
    lat: 0,
    lng: 0,
    cellElevationM: 500,
    rainMmDay: flat(0.5),
    hottestC: flat(32),
    coldestC: flat(14),
    frostDays: flat(0),
    snowMmDay: flat(0),
    windiestMs: flat(7),
    ...over,
  };
}

const sample = (km: number, c: PointClimate | null, extra: Partial<SeasonSample> = {}): SeasonSample => ({
  km,
  lat: 19,
  lng: 73,
  road: 'NH48',
  climate: c,
  ...extra,
});

// Real NASA POWER means (mm a day) for the Western Ghats cell near Lonavala, 2001 to 2025.
const GHATS_RAIN: Monthly = [0.0, 0.1, 0.2, 0.1, 0.6, 11.4, 16.7, 13.0, 9.3, 3.1, 0.7, 0.1];
const GHATS_HOT: Monthly = [32.2, 36.4, 39.9, 41.7, 41.5, 36.3, 29.3, 28.3, 29.8, 30.1, 29.8, 29.7];

describe('season outlook', () => {
  it('finds the monsoon on a ghat road, harder on a motorcycle than in a car', () => {
    const samples = [
      sample(0, climate()),
      sample(90, climate({ rainMmDay: GHATS_RAIN, hottestC: GHATS_HOT })),
      sample(150, climate()),
    ];
    const car = seasonOutlook(samples, MODES.car);
    expect(car.hardest).toBe(6); // July
    expect(car.months[6]!.level).toBe(2);
    expect(car.months[6]!.worst?.km).toBe(90);
    expect(car.months[6]!.worst?.reasons[0]?.factor).toBe('rain');
    expect(car.best).not.toContain(6);
    expect(car.best).toContain(0);

    const moto = seasonOutlook(samples, MODES.motorcycle);
    expect(moto.months[6]!.level).toBe(3);
    // April heat (41.7 °C hottest days) matters on a motorcycle, not in a car.
    expect(moto.months[3]!.level).toBeGreaterThan(car.months[3]!.level!);

    const line = seasonSummary(car, 150, 'metric');
    expect(line).toMatch(/^Best /);
    expect(line).toContain('July is the hardest: about 17 mm of rain a day near the 90 km mark on NH48.');
    expect(line).not.toMatch(/[–—]/);
  });

  it('marks a snowbound pass No-go in winter and finds the summer window', () => {
    const high = climate({
      coldestC: [-30.4, -30.4, -27.6, -20.8, -12.3, -7.3, -4.6, -4.5, -9.2, -16.1, -22.3, -27.8],
      hottestC: [-8, -6.8, -2.2, 1.6, 5.3, 9.8, 12, 12.1, 8.6, 3.9, -1.4, -4.9],
      snowMmDay: [1.0, 1.3, 1.2, 0.8, 0.6, 0.8, 0.6, 0.7, 1.1, 0.2, 0.4, 0.4],
      frostDays: [31, 28, 31, 30, 31, 28, 14.5, 13.9, 28.9, 31, 30, 31],
    });
    const samples = [sample(0, climate()), sample(220, high, { passId: 'baralacha', road: '' }), sample(470, climate())];
    const o = seasonOutlook(samples, MODES.car);
    expect(o.months[0]!.level).toBe(4);
    expect(o.months[0]!.worst?.reasons[0]).toMatchObject({ factor: 'pass', passId: 'baralacha', passStatus: 'closed' });
    expect(o.months[5]!.level).toBe(3); // June: uncertain
    expect(o.best).toEqual(expect.arrayContaining([6, 7]));
    expect(o.best).not.toContain(0);
    const line = seasonSummary(o, 470, 'metric');
    expect(line).toContain('Best in July and August.');
    expect(line).toContain('January is the hardest: Baralacha La is usually shut by snow.');
  });

  it('keeps missing values missing and says when nothing could be read', () => {
    const gap = climate({ rainMmDay: flat(null), hottestC: flat(null), coldestC: flat(null), snowMmDay: flat(null), windiestMs: flat(null), frostDays: flat(null) });
    const none = seasonOutlook([sample(0, null), sample(50, gap)], MODES.car);
    expect(none.months.every((m) => m.level === null)).toBe(true);
    expect(none.missing).toBe(1);
    expect(seasonSummary(none, 50, 'metric')).toBe('No climate averages could be read for this road.');

    // One reading place is enough to speak, and a missing month elsewhere isn't treated as calm.
    const rainOnlyJuly = flat(null);
    rainOnlyJuly[6] = 20;
    const partial = seasonOutlook([sample(0, null), sample(40, climate({ rainMmDay: rainOnlyJuly }))], MODES.car);
    expect(partial.months[6]!.level).toBe(3);
    expect(partial.months[6]!.meanLevel).toBe(3);
  });

  it('moves temperatures from the grid cell to the road height', () => {
    // Manali: the cell averages to about 3,985 m; the town is at 2,050 m.
    const cell = climate({ cellElevationM: 3985, coldestC: flat(-24) });
    const atTown = seasonOutlook([sample(0, cell, { elevationM: 2050 })], MODES.car);
    const unknown = seasonOutlook([sample(0, cell)], MODES.car);
    const townCold = atTown.months[0]!.worst!.reasons.find((r) => r.factor === 'cold')!;
    expect(townCold.value).toBeCloseTo(-24 + 1935 * 0.0065, 5);
    expect(atTown.months[0]!.level).toBe(2);
    expect(unknown.months[0]!.level).toBe(3);
  });

  it('reads POWER fill values as missing', () => {
    const c = parsePower(
      {
        geometry: { coordinates: [77.5, 28.5, 206] },
        header: { fill_value: -999 },
        properties: { parameter: { PRECTOTCORR: { JAN: 0.5, FEB: -999 }, T2M_MAX_AVG: { JAN: 26.8 } } },
      },
      { lat: 28.5, lng: 77.5 },
    );
    expect(c.rainMmDay.slice(0, 3)).toEqual([0.5, null, null]);
    expect(c.hottestC[0]).toBe(26.8);
    expect(c.snowMmDay.every((v) => v === null)).toBe(true);
  });
});

describe('season samples', () => {
  const cp = (index: number, km: number, lat: number, lng: number, passId?: string): Checkpoint => ({
    index,
    km,
    spanKm: 10,
    lat,
    lng,
    elapsedS: km * 60,
    road: '',
    gradePct: 0,
    headingDeg: 0,
    ...(passId ? { passId } : {}),
  });

  it('keeps the ends and passes, one place per grid cell, at most eight', () => {
    const cps = Array.from({ length: 48 }, (_, i) => cp(i, i * 10, 28 + i * 0.1, 77 + i * 0.02, i === 30 ? 'rohtang' : undefined));
    const picked = seasonSamples({ checkpoints: cps });
    expect(picked.length).toBe(8);
    expect(picked[0]!.index).toBe(0);
    expect(picked.at(-1)!.index).toBe(47);
    expect(picked.some((c) => c.passId === 'rohtang')).toBe(true);
    const sorted = [...picked].sort((a, b) => a.km - b.km);
    expect(picked).toEqual(sorted);
  });

  it('does not ask twice for one cell on a short trip', () => {
    const cps = Array.from({ length: 10 }, (_, i) => cp(i, i, 12.97 + i * 0.01, 77.59));
    expect(seasonSamples({ checkpoints: cps }).length).toBe(2);
  });
});

describe('month runs', () => {
  it('wraps past December', () => {
    expect(monthRuns([0, 1, 9, 10, 11])).toEqual([[9, 10, 11, 0, 1]]);
    expect(monthRuns([2, 6, 7])).toEqual([[2], [6, 7]]);
  });
});
