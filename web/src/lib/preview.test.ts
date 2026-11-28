import { describe, expect, it } from 'vitest';
import type { StripRow } from '../domain/strip';
import type { Reading } from '../domain/window';
import { chapterIndexAt, chapters, msAtProgress, previewSeconds, previewTimeline, progressAtMs, roadSoundAt, skyAt } from './preview';

const H = 3_600_000;
const reading = (km: number, etaMs: number, rainMm = 0, gustKmh: number | null = 20): Reading =>
  ({
    checkpoint: { km },
    etaMs,
    conditions: { tempC: 25, feelsC: 25, isDay: true, aqi: null, rainMm, snowCm: 0, windKmh: 10, gustKmh, visibilityM: null, code: 0, cloudPct: null },
    assessment: null,
  }) as unknown as Reading;

describe('previewSeconds', () => {
  it('plays 16 s for a short trip and 24 s for a long one', () => {
    expect(previewSeconds(1800)).toBeGreaterThanOrEqual(16);
    expect(previewSeconds(1800)).toBeLessThan(17);
    expect(previewSeconds(30 * 3600)).toBe(24);
    expect(previewSeconds(6 * 3600)).toBe(20);
  });
});

describe('previewTimeline', () => {
  it('maps progress straight onto the clock without a break', () => {
    const e = { departMs: 0, arriveMs: 2 * H, readings: [reading(0, 0), reading(100, 2 * H)] };
    const s = previewTimeline(e);
    expect(s).toHaveLength(1);
    expect(msAtProgress(s, 0.5)).toBe(H);
    expect(progressAtMs(s, H)).toBeCloseTo(0.5);
  });

  it('squeezes a long break into a short hold, and the clock jumps across it', () => {
    // 2 h of driving with a 2 h break half way: the break is half the clock but a beat of playback.
    const e = {
      departMs: 0,
      arriveMs: 4 * H,
      readings: [reading(0, 0), reading(50, H), reading(100, 4 * H)],
      pause: { atIndex: 1, durationS: 2 * 3600 },
    };
    const s = previewTimeline(e);
    expect(s.map((x) => x.kind)).toEqual(['drive', 'hold', 'drive']);
    const hold = s[1]!;
    expect(hold.p1 - hold.p0).toBeLessThanOrEqual(0.1 + 1e-9);
    expect(hold.p1 - hold.p0).toBeGreaterThanOrEqual(0.05);
    expect(msAtProgress(s, hold.p0)).toBe(H);
    expect(msAtProgress(s, hold.p1)).toBe(3 * H);
    expect(msAtProgress(s, 1)).toBe(4 * H);
    for (const p of [0.1, 0.3, 0.47, 0.5, 0.8]) expect(progressAtMs(s, msAtProgress(s, p))).toBeCloseTo(p, 6);
  });
});

describe('chapters', () => {
  const row = (id: string, km: number, kind: StripRow['kind'], title = id): StripRow => ({ id, km, ms: km * 60_000, kind, title, lat: 0, lng: 0 });

  it('keeps story events in road order and skips fuel and milestones', () => {
    const list = chapters([row('end', 100, 'end'), row('fuel', 40, 'fuel'), row('start', 0, 'start'), row('b', 50, 'border'), row('m', 60, 'milestone')], 100);
    expect(list.map((c) => c.id)).toEqual(['start', 'b', 'end']);
  });

  it('merges chapters too close to read, keeping the more telling one', () => {
    const list = chapters([row('start', 0, 'start'), row('p', 50, 'place'), row('w', 51, 'weather'), row('end', 100, 'end')], 100);
    expect(list.map((c) => c.id)).toEqual(['start', 'w', 'end']);
  });

  it('finds the chapter reached at a km', () => {
    const list = [{ km: 0 }, { km: 40 }, { km: 100 }];
    expect(chapterIndexAt(list, 0)).toBe(0);
    expect(chapterIndexAt(list, 39.9)).toBe(0);
    expect(chapterIndexAt(list, 40)).toBe(1);
    expect(chapterIndexAt(list, 120)).toBe(2);
  });
});

describe('skyAt', () => {
  it('reads the nearest sample', () => {
    const sky = [
      { km: 0, phase: 'day' as const },
      { km: 10, phase: 'dusk' as const },
      { km: 20, phase: 'night' as const },
    ];
    expect(skyAt(sky, 12)).toBe('dusk');
    expect(skyAt(sky, 17)).toBe('night');
    expect(skyAt([], 3)).toBeNull();
  });
});

describe('roadSoundAt', () => {
  it('reads the speed between checkpoints and the weather at the nearest one', () => {
    const e = { readings: [reading(0, 0, 0, 20), reading(60, H, 8, 45), reading(120, 2 * H, 0, null)] };
    const s = roadSoundAt(e, 50, 50 * 60_000, false);
    expect(s.speedKmh).toBeCloseTo(60);
    expect(s.rainMmH).toBe(8);
    expect(s.gustKmh).toBe(45);
    // No gust forecast: the sustained wind stands in.
    expect(roadSoundAt(e, 118, 2 * H - 60_000, true)).toMatchObject({ gustKmh: 10, night: true });
  });

  it('is still during the break', () => {
    const e = { readings: [reading(0, 0), reading(60, H), reading(120, 3 * H)], pause: { atIndex: 1, durationS: 3600 } };
    expect(roadSoundAt(e, 60, H + 10 * 60_000, false).speedKmh).toBe(0);
    expect(roadSoundAt(e, 90, 2.5 * H, false).speedKmh).toBeCloseTo(60);
  });
});
