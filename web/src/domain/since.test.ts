import { describe, expect, it } from 'vitest';
import { clockParts } from '../lib/format';
import type { RiskLevel } from './modes';
import type { Factor } from './risk';
import { isSnapshot, lookedAt, MATERIAL_MOVE_MS, sinceLine, snapshotOf, type Snapshot } from './since';
import type { Evaluation, Plan, Reading } from './window';

const H = 3_600_000;
/** Local noon, so "today", "yesterday" and "tomorrow" don't depend on the test machine's zone. */
const noon = (() => {
  const d = new Date(2026, 10, 12, 12, 0, 0, 0);
  return d.getTime();
})();

/** A reading at `km` with the given level and factor (null assessment = no forecast). */
function reading(km: number, level: RiskLevel | null, factor: Factor = 'rain'): Reading {
  return {
    checkpoint: { index: 0, km, spanKm: 10, lat: 0, lng: 0, elapsedS: km * 60, road: '', gradePct: 0, headingDeg: 0 },
    etaMs: noon + km * 60_000,
    conditions: null,
    assessment: level === null ? null : ({ level, factor, levels: {}, loadRule: false } as unknown as Reading['assessment']),
  };
}

function evaluation(offset: number, worst: RiskLevel, readings: Reading[]): Evaluation {
  return {
    journeyIndex: 0,
    offset,
    departMs: noon + offset * H,
    arriveMs: noon + offset * H + 2 * H,
    readings,
    kmByLevel: [0, 0, 0, 0, 0],
    unknownKm: 0,
    avgLevel: worst,
    worst,
    margin: 50,
  };
}

const snap = (s: Partial<Snapshot>): Snapshot => ({
  v: 1,
  savedMs: noon - 24 * H,
  bestDepartMs: noon + 6 * H,
  bestOffset: 6,
  arriveMs: noon + 8 * H,
  tone: 'wait',
  worst: 1,
  worstFactor: 'heavy rain',
  worstKm: 40,
  ...s,
});

const time = (ms: number) => clockParts(ms, noon).time;

describe('snapshotOf', () => {
  it('reads the recommended departure, its worst stretch and the tone', () => {
    const rec = evaluation(3, 2, [reading(0, 0), reading(10, 2, 'rain'), reading(20, 2, 'rain'), reading(30, 1)]);
    const plan = { recommended: { journeyIndex: 0, offset: 1 }, evaluations: [[evaluation(0, 0, []), rec]] } as unknown as Plan;
    const s = snapshotOf(plan, null, 'care', noon);
    expect(s).toEqual({
      v: 1,
      savedMs: noon,
      bestDepartMs: rec.departMs,
      bestOffset: 3,
      arriveMs: rec.arriveMs,
      tone: 'care',
      worst: 2,
      worstFactor: 'heavy rain',
      worstKm: 10,
    });
  });

  it('has no worst stretch when the road is low the whole way', () => {
    const e = evaluation(0, 0, [reading(0, 0), reading(10, 0)]);
    const s = snapshotOf({ recommended: { journeyIndex: 0, offset: 0 }, evaluations: [[e]] }, e, 'go', noon);
    expect(s.worstFactor).toBeNull();
    expect(s.worstKm).toBeNull();
    expect(isSnapshot(s)).toBe(true);
  });
});

describe('sinceLine', () => {
  it('stays quiet when nothing material moved', () => {
    const prev = snap({});
    expect(sinceLine(prev, snap({ savedMs: noon, bestDepartMs: prev.bestDepartMs + MATERIAL_MOVE_MS - 60_000 }), 'metric', noon)).toBeNull();
  });

  it('says when the best departure moved by an hour or more, from when you last looked', () => {
    const prev = snap({});
    const now = snap({ savedMs: noon, bestDepartMs: noon + 5 * H, bestOffset: 5 });
    expect(sinceLine(prev, now, 'metric', noon)).toBe(`Since yesterday ${time(prev.savedMs)}: best departure moved ${time(prev.bestDepartMs)} to ${time(now.bestDepartMs)}.`);
  });

  it('says "now" when the best is to leave right away', () => {
    const now = snap({ savedMs: noon, bestDepartMs: noon, bestOffset: 0 });
    expect(sinceLine(snap({}), now, 'metric', noon)).toMatch(/best departure moved .+ to now\.$/);
  });

  it('does not compare a best departure that has already gone by', () => {
    const prev = snap({ bestDepartMs: noon - 3 * H });
    expect(sinceLine(prev, snap({ savedMs: noon }), 'metric', noon)).toBeNull();
  });

  it('does not call leaving now both times a move', () => {
    const prev = snap({ savedMs: noon - 2 * H, bestDepartMs: noon - 2 * H + 1, bestOffset: 0 });
    expect(sinceLine(prev, snap({ savedMs: noon, bestDepartMs: noon, bestOffset: 0 }), 'metric', noon)).toBeNull();
  });

  it('names the condition when the same one got better or worse', () => {
    const line = sinceLine(snap({ worst: 2 }), snap({ savedMs: noon, worst: 1 }), 'metric', noon);
    expect(line).toBe(`Since yesterday ${time(noon - 24 * H)}: heavy rain dropped from high to moderate.`);
  });

  it('says what the new worst is, and where, when the condition changed', () => {
    const line = sinceLine(snap({ worst: 1 }), snap({ savedMs: noon, worst: 3, worstFactor: 'fog', worstKm: 62 }), 'metric', noon);
    expect(line).toMatch(/: the worst on the road rose from moderate to severe: fog from km 62\.$/);
    const imperial = sinceLine(snap({ worst: 1 }), snap({ savedMs: noon, worst: 3, worstFactor: 'fog', worstKm: 62 }), 'imperial', noon);
    expect(imperial).toMatch(/fog from mile 39\.$/);
  });

  it('reports a change of verdict after the other changes', () => {
    const line = sinceLine(snap({ worst: 3, tone: 'hold' }), snap({ savedMs: noon, worst: 1, tone: 'care' }), 'metric', noon)!;
    expect(line.endsWith('The verdict moved from hold to go with care.')).toBe(true);
    expect(line).toMatch(/^Since yesterday /);
  });

  it('never uses a dash', () => {
    const line = sinceLine(snap({ worst: 3, tone: 'hold' }), snap({ savedMs: noon, worst: 0, worstFactor: null, worstKm: null, tone: 'go', bestDepartMs: noon + 2 * H, bestOffset: 2 }), 'metric', noon)!;
    expect(line).not.toMatch(/[–—]/);
  });
});

describe('lookedAt', () => {
  it('says the time today, "yesterday", the weekday this week, and the date after that', () => {
    expect(lookedAt(noon - H, noon)).toBe(time(noon - H));
    expect(lookedAt(noon - 24 * H, noon)).toBe(`yesterday ${time(noon - 24 * H)}`);
    expect(lookedAt(noon - 3 * 24 * H, noon)).toBe(`${clockParts(noon - 3 * 24 * H, noon).day} ${time(noon - 3 * 24 * H)}`);
    expect(lookedAt(noon - 10 * 24 * H, noon)).not.toMatch(/\d:\d\d/);
  });
});

describe('isSnapshot', () => {
  it('accepts a snapshot and rejects anything storage could hold instead', () => {
    expect(isSnapshot(snap({}))).toBe(true);
    expect(isSnapshot(null)).toBe(false);
    expect(isSnapshot('x')).toBe(false);
    expect(isSnapshot({ ...snap({}), v: 2 })).toBe(false);
    expect(isSnapshot({ ...snap({}), tone: 'maybe' })).toBe(false);
    expect(isSnapshot({ ...snap({}), savedMs: Number.NaN })).toBe(false);
    const { worst: _worst, ...missing } = snap({});
    expect(isSnapshot(missing)).toBe(false);
  });
});
