import { describe, expect, it } from 'vitest';
import type { RawRoute } from '../api/routing';
import type { HourConditions, PointForecast } from '../weather/types';
import { buildJourney } from './journey';
import { MODES } from './modes';
import { pauseAdvice } from './pause';
import type { PlaceOnRoute } from './story';
import type { TimedStop } from './supply';
import { assignForecastPoints, buildPlan } from './window';

const calm: HourConditions = { tempC: 15, feelsC: 15, isDay: true, aqi: 40, rainMm: 0, snowCm: 0, windKmh: 5, gustKmh: 8, visibilityM: 20000, code: 0, cloudPct: 0 };
const KM_PER_DEG = 111.195;

function straightRoute(km: number, kmh: number, n = 200): RawRoute {
  const coordinates = Array.from({ length: n + 1 }, (_, i) => [(i / n) * km / KM_PER_DEG, 0] as [number, number]);
  return { distanceMeters: km * 1000, durationSeconds: (km / kmh) * 3600, coordinates, segmentDurations: null, summary: 'Test road', roads: [{ startKm: 0, ref: 'NH48' }] };
}

const nowMs = Date.UTC(2026, 10, 7, 10, 20);
const dayStart = Date.UTC(2026, 10, 7);
const mode = MODES.car;
const journeys = [buildJourney(straightRoute(300, 80), mode, 0)];
const assignment = assignForecastPoints(journeys, mode.forecastGridDeg);

/** Weather by place (km along the road) and hour of the day (UTC). */
function weather(at: (km: number, h: number) => Partial<HourConditions>): PointForecast[] {
  return assignment.points.map((p) => ({
    ...p,
    startMs: dayStart,
    utcOffsetS: 0,
    hours: Array.from({ length: 96 }, (_, h) => ({ ...calm, ...at(p.lng * KM_PER_DEG, h) })),
  }));
}

const plan = (at: (km: number, h: number) => Partial<HourConditions>) =>
  buildPlan({ mode, loadLbs: 0, nowMs, journeys, forecasts: weather(at), assignment });

describe('waiting it out on the way', () => {
  // A storm sits over the last 100 km until 15:00; another builds over the first 100 km from 12:00
  // to 20:00, so waiting at home runs into that one instead.
  const stormy = plan((km, h) => {
    if (km > 200 && h >= 11 && h < 15) return { rainMm: 40 };
    if (km <= 100 && h >= 12 && h < 20) return { rainMm: 40 };
    return {};
  });

  it('leaves now, stops before the storm, and still beats waiting at home', () => {
    expect(stormy.evaluations[0]![0]!.worst).toBe(4);
    const a = pauseAdvice(stormy, 0, 0)!;
    expect(a).not.toBeNull();
    expect(a.paused.worst).toBe(0);
    // The break is taken before the far storm, and lasts long enough for it to move on.
    expect(a.at.km).toBeLessThan(200);
    expect(a.endMs - a.startMs).toBeGreaterThanOrEqual(3600_000);
    expect(a.waitAtHome).not.toBeNull();
    expect(a.paused.arriveMs).toBeLessThan(a.waitAtHome!.arriveMs);
  });

  it('takes the break at an open stop by the point when one is mapped, and skips shut ones', () => {
    const ideal = pauseAdvice(stormy, 0, 0)!;
    const stop = (name: string, km: number, open: boolean | null): TimedStop => ({ id: km, kind: 'food', name, lat: 0, lng: km / KM_PER_DEG, hours: null, km, etaMs: ideal.startMs, open });
    const a = pauseAdvice(stormy, 0, 0, [stop('Shut Dhaba', ideal.at.km - 0.5, false), stop('Highway Dhaba', ideal.at.km - 2, true)])!;
    expect(a.stop?.name).toBe('Highway Dhaba');
    expect(a.paused.worst).toBe(0);
  });

  it("won't move the break to a stop where it would no longer clear the weather", () => {
    const ideal = pauseAdvice(stormy, 0, 0)!;
    // Far back in the stretch the second storm is building over: no break there gets you through.
    const early: TimedStop = { id: 9, kind: 'food', name: 'Too Early', lat: 0, lng: 0, hours: null, km: Math.max(6, ideal.at.km - 14), etaMs: ideal.startMs, open: true };
    const a = pauseAdvice(stormy, 0, 0, [early])!;
    expect(a.paused.worst).toBe(0);
    if (a.stop) expect(a.stop.name).toBe('Too Early');
  });

  describe('somewhere worth it', () => {
    const place = (title: string, km: number, offKm: number, kind: PlaceOnRoute['kind'] = 'heritage'): PlaceOnRoute => ({
      pageId: Math.round(km * 10),
      title,
      description: '',
      lat: 0.01,
      lng: km / KM_PER_DEG,
      thumbnail: null,
      kind,
      km,
      offKm,
    });

    it('is unchanged when no places are passed', () => {
      expect(pauseAdvice(stormy, 0, 0, [], [])).toEqual(pauseAdvice(stormy, 0, 0));
      expect(pauseAdvice(stormy, 0, 0)!.place).toBeUndefined();
    });

    it('takes the break at a place near the road over a stop, and it still clears the weather', () => {
      const ideal = pauseAdvice(stormy, 0, 0)!;
      const dhaba: TimedStop = { id: 1, kind: 'food', name: 'Highway Dhaba', lat: 0, lng: 0, hours: null, km: ideal.at.km - 1, etaMs: ideal.startMs, open: true };
      const a = pauseAdvice(stormy, 0, 0, [dhaba], [place('Karla Caves', ideal.at.km - 4, 1.2)])!;
      expect(a.place?.title).toBe('Karla Caves');
      expect(a.stop).toBeNull();
      expect(a.paused.worst).toBe(0);
      expect(a.endMs - a.startMs).toBeGreaterThanOrEqual(ideal.endMs - ideal.startMs);
      expect(a.paused.arriveMs).toBeLessThan(a.waitAtHome!.arriveMs);
    });

    it('prefers a sight to a town at the same spot', () => {
      const ideal = pauseAdvice(stormy, 0, 0)!;
      const a = pauseAdvice(stormy, 0, 0, [], [place('Lonavala', ideal.at.km - 2, 0.5, 'town'), place('Bhaja Caves', ideal.at.km - 2, 0.9)])!;
      expect(a.place?.title).toBe('Bhaja Caves');
    });

    it('ignores places far off the road or far back from the break, and falls back to a stop', () => {
      const ideal = pauseAdvice(stormy, 0, 0)!;
      const dhaba: TimedStop = { id: 1, kind: 'food', name: 'Highway Dhaba', lat: 0, lng: 0, hours: null, km: ideal.at.km - 1, etaMs: ideal.startMs, open: true };
      const a = pauseAdvice(stormy, 0, 0, [dhaba], [place('Hill Fort', ideal.at.km - 2, 6), place('Old Temple', ideal.at.km - 60, 0.4)])!;
      expect(a.place).toBeUndefined();
      expect(a.stop?.name).toBe('Highway Dhaba');
    });
  });

  it('offers nothing when the road is calm', () => {
    expect(pauseAdvice(plan(() => ({})), 0, 0)).toBeNull();
  });

  it('offers nothing when the bad weather sits on the road all day', () => {
    expect(pauseAdvice(plan((km) => (km > 150 ? { rainMm: 40 } : {})), 0, 0)).toBeNull();
  });

  it('offers nothing when waiting at home is just as quick', () => {
    // Only the far-half storm: leaving at 11:00 already misses it, so a break on the way gains nothing.
    const p = plan((km, h) => (km > 150 && h >= 11 && h < 13 ? { rainMm: 40 } : {}));
    expect(p.evaluations[0]![0]!.worst).toBe(4);
    expect(pauseAdvice(p, 0, 0)).toBeNull();
  });
});
