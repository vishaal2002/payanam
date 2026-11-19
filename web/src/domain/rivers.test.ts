import { describe, expect, it } from 'vitest';
import {
  dayIndexOf,
  etaAtKm,
  findCrossings,
  readCrossing,
  readCrossings,
  riverName,
  summarizeRivers,
  type RiverCrossing,
  type RiverFlow,
  type RiverWay,
} from './rivers';

/** A straight road due east along 17°N from 80.0°E to 81.0°E (about 106 km). */
function road() {
  const path: [number, number][] = [];
  const pathKm: number[] = [];
  for (let i = 0; i <= 100; i++) {
    const lng = 80 + i * 0.01;
    path.push([17, lng]);
    pathKm.push(i * 0.01 * 111.195 * Math.cos((17 * Math.PI) / 180));
  }
  return { path, pathKm };
}

/** A river running north to south across the road at `lng`. */
const river = (id: number, name: string, lng: number): RiverWay => ({
  id,
  name,
  geometry: [
    { lat: 17.2, lng },
    { lat: 17.0001, lng: lng + 0.0001 },
    { lat: 16.8, lng },
  ],
});

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 6, 1) - 19_800_000; // local midnight in India, 1 July

function flow(values: (number | null)[]): RiverFlow {
  return { dayStartMs: values.map((_, i) => T0 + i * DAY), flow: values, max: values };
}

function crossing(name: string, km: number, values: (number | null)[] | null): RiverCrossing {
  return { id: `${name}@${km}`, wayId: km, name, km, lat: 17, lng: 80, samples: [], flow: values && flow(values) };
}

describe('findCrossings', () => {
  it('finds where the road crosses each river, in road order', () => {
    const c = findCrossings(road(), [river(2, 'Krishna River', 80.7), river(1, 'Bhima River', 80.2)]);
    expect(c.map((x) => x.name)).toEqual(['Bhima River', 'Krishna River']);
    expect(c[0]!.km).toBeCloseTo(0.2 * 111.195 * Math.cos((17 * Math.PI) / 180), 0);
    expect(c[0]!.lat).toBeCloseTo(17, 3);
    expect(c[0]!.lng).toBeCloseTo(80.2, 3);
  });

  it('samples the river about 5 km either side of the bridge', () => {
    const [c] = findCrossings(road(), [river(1, 'Bhima River', 80.2)]);
    expect(c!.samples).toHaveLength(3);
    const north = c!.samples[1]!;
    const south = c!.samples[2]!;
    expect(Math.abs(north.lat - 17)).toBeCloseTo(0.05, 2);
    expect(Math.abs(south.lat - 17)).toBeCloseTo(0.05, 2);
  });

  it('counts a braided or re-crossed river once', () => {
    const ways = [river(1, 'Godavari River', 80.5), river(2, 'Godavari River', 80.52), river(3, '', 80.503)];
    const c = findCrossings(road(), ways);
    expect(c).toHaveLength(1);
    expect(c[0]!.name).toBe('Godavari River');
  });

  it('keeps named rivers first when there are too many', () => {
    const ways = Array.from({ length: 6 }, (_, i) => river(i + 1, i % 2 ? `River ${i}` : '', 80.05 + i * 0.15));
    const c = findCrossings(road(), ways, 3);
    expect(c).toHaveLength(3);
    expect(c.every((x) => x.name !== '')).toBe(true);
    expect(c.map((x) => x.km)).toEqual([...c.map((x) => x.km)].sort((a, b) => a - b));
  });

  it('ignores rivers that run beside the road without crossing it', () => {
    const beside: RiverWay = { id: 9, name: 'Parallel', geometry: [{ lat: 17.01, lng: 80.1 }, { lat: 17.01, lng: 80.9 }] };
    expect(findCrossings(road(), [beside])).toEqual([]);
  });
});

describe('timing', () => {
  const evaluation = {
    departMs: T0 + 8 * 3_600_000,
    arriveMs: T0 + 10 * 3_600_000,
    readings: [
      { checkpoint: { km: 0 }, etaMs: T0 + 8 * 3_600_000 },
      { checkpoint: { km: 100 }, etaMs: T0 + 10 * 3_600_000 },
    ],
  } as unknown as Parameters<typeof etaAtKm>[0];

  it('interpolates the ETA between checkpoints', () => {
    expect(etaAtKm(evaluation, 50)).toBe(T0 + 9 * 3_600_000);
    expect(etaAtKm(evaluation, 500)).toBe(T0 + 10 * 3_600_000);
  });

  it('finds the forecast day for a moment', () => {
    const f = flow([1, 2, 3]);
    expect(dayIndexOf(f, T0 + 1)).toBe(0);
    expect(dayIndexOf(f, T0 + DAY + 5)).toBe(1);
    expect(dayIndexOf(f, T0 + 3 * DAY + 1)).toBe(-1);
    expect(dayIndexOf(f, T0 - 1)).toBe(-1);
  });
});

describe('readCrossing', () => {
  const now = T0 + 10 * 3_600_000;

  it('calls a river rising when it carries 1.5 times today’s flow and real water', () => {
    const r = readCrossing(crossing('Godavari River', 10, [400, 600, 1000]), T0 + 2 * DAY + 3_600_000, now);
    expect(r.status).toBe('rising');
    expect(r.ratio).toBeCloseTo(2.5);
    expect(r.flowAt).toBe(1000);
  });

  it('does not alarm about a ditch doubling', () => {
    expect(readCrossing(crossing('Nala', 10, [4, 8, 12]), T0 + 2 * DAY, now).status).toBe('steady');
  });

  it('marks falling, steady, beyond the forecast and unknown', () => {
    expect(readCrossing(crossing('A', 1, [900, 500, 300]), T0 + 2 * DAY, now).status).toBe('falling');
    expect(readCrossing(crossing('A', 1, [500, 520, 560]), T0 + 2 * DAY, now).status).toBe('steady');
    expect(readCrossing(crossing('A', 1, [500, 520]), T0 + 5 * DAY, now).status).toBe('beyond');
    expect(readCrossing(crossing('A', 1, null), T0 + DAY, now).status).toBe('unknown');
    expect(readCrossing(crossing('A', 1, [500, null]), T0 + DAY, now).status).toBe('unknown');
  });

  it('treats water appearing in a dry bed as rising', () => {
    const r = readCrossing(crossing('Seasonal', 1, [0, 30]), T0 + DAY, now);
    expect(r.status).toBe('rising');
    expect(r.ratio).toBeNull();
  });
});

describe('summarizeRivers', () => {
  const now = T0 + 10 * 3_600_000;
  const evaluation = {
    departMs: now,
    arriveMs: now + 2 * DAY,
    readings: [
      { checkpoint: { km: 0 }, etaMs: now },
      { checkpoint: { km: 200 }, etaMs: now + 2 * DAY },
    ],
  } as unknown as Parameters<typeof readCrossings>[1];

  it('names the river that rises most', () => {
    const rs = readCrossings(
      [crossing('Bhima River', 10, [100, 100, 100]), crossing('Godavari River', 199, [400, 500, 960])],
      evaluation,
      now,
    );
    expect(summarizeRivers(rs, now)).toMatch(/^2 rivers crossed\. The Godavari is forecast to run 2\.4 times today’s flow when you cross on \w+\.$/);
  });

  it('says when every flow is steady', () => {
    const rs = readCrossings([crossing('Bhima River', 10, [100, 100, 100])], evaluation, now);
    expect(summarizeRivers(rs, now)).toBe('1 river crossed, flows steady.');
  });

  it('counts the other rising rivers', () => {
    const rs = readCrossings(
      [crossing('A', 180, [100, 200, 300]), crossing('B', 190, [100, 200, 300]), crossing('', 195, [50, 100, 200])],
      evaluation,
      now,
    );
    expect(summarizeRivers(rs, now)).toMatch(/2 more are rising too\.$/);
  });

  it('handles no rivers and no data', () => {
    expect(summarizeRivers([], now)).toBe('No mapped rivers on this road.');
    const rs = readCrossings([crossing('A', 10, null)], evaluation, now);
    expect(summarizeRivers(rs, now)).toBe('1 river crossed. No flow forecast for it right now.');
  });

  it('strips "River" from names', () => {
    expect(riverName('Godavari River')).toBe('Godavari');
    expect(riverName('Mula-Mutha river')).toBe('Mula-Mutha');
    expect(riverName('Ghataprabha')).toBe('Ghataprabha');
  });
});
