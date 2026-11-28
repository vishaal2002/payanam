import { describe, expect, it } from 'vitest';
import type { RawRoute } from '../api/routing';
import type { HourConditions, PointForecast } from '../weather/types';
import { buildJourney, type Journey } from './journey';
import { LENSES } from './lenses';
import { MODES } from './modes';
import { pauseAdvice } from './pause';
import type { CrossingReading } from './rivers';
import { breakLabel, buildStrip, kmAtY, roadLabel, stripLayout, yAtKm, type StripRow } from './strip';
import type { Border, PlaceOnRoute } from './story';
import type { Supply, TimedStop } from './supply';
import { assignForecastPoints, buildPlan } from './window';

const KM_PER_DEG = 111.195;
const calm: HourConditions = { tempC: 15, feelsC: 15, isDay: true, aqi: 40, rainMm: 0, snowCm: 0, windKmh: 5, gustKmh: 8, visibilityM: 20000, code: 0, cloudPct: 20 };

function route(km: number, kmh: number, roads: RawRoute['roads'] = [{ startKm: 0, ref: 'NH48' }]): RawRoute {
  const n = 400;
  const coordinates = Array.from({ length: n + 1 }, (_, i) => [(i / n) * km / KM_PER_DEG, 0] as [number, number]);
  return { distanceMeters: km * 1000, durationSeconds: (km / kmh) * 3600, coordinates, segmentDurations: null, summary: 'Test road', roads };
}

const nowMs = Date.UTC(2026, 10, 7, 10, 20);
const mode = MODES.car;

function planFor(journeys: Journey[], at: (h: number, km: number) => Partial<HourConditions>, hours = 96) {
  const assignment = assignForecastPoints(journeys, mode.forecastGridDeg);
  const forecasts: PointForecast[] = assignment.points.map((p) => ({
    ...p,
    startMs: Date.UTC(2026, 10, 7),
    utcOffsetS: 0,
    hours: Array.from({ length: hours }, (_, h) => ({ ...calm, ...at(h, p.lng * KM_PER_DEG) })),
  }));
  return buildPlan({ mode, loadLbs: 0, nowMs, journeys, forecasts, assignment });
}

const kinds = (rows: StripRow[]) => rows.map((r) => r.kind);

describe('the strip model', () => {
  const journey = buildJourney(route(300, 80, [{ startKm: 0, ref: 'NH48' }, { startKm: 140, ref: 'NH44' }]), mode, 0);
  // Heavy rain in two separate stretches: one row for it, not two.
  const plan = planFor([journey], (_, km) => ((km > 50 && km < 80) || (km > 180 && km < 210) ? { rainMm: 40 } : {}));
  const e = plan.evaluations[0]![0]!;

  it('lays the road out in order, from leaving to arriving, with unique ids', () => {
    const m = buildStrip({ plan, evaluation: e, from: 'Pune', to: 'Hubballi', units: 'metric' });
    expect(m.totalKm).toBeCloseTo(300, 6);
    expect(m.rows[0]).toMatchObject({ kind: 'start', title: 'Leave Pune', km: 0, ms: e.departMs, detail: 'On NH 48' });
    expect(m.rows[m.rows.length - 1]).toMatchObject({ kind: 'end', title: 'Arrive in Hubballi', ms: e.arriveMs });
    for (let i = 1; i < m.rows.length; i++) expect(m.rows[i]!.km).toBeGreaterThanOrEqual(m.rows[i - 1]!.km);
    expect(new Set(m.rows.map((r) => r.id)).size).toBe(m.rows.length);
    expect(m.rows.find((r) => r.kind === 'milestone')).toMatchObject({ title: 'Onto NH 44', road: 'NH44' });
  });

  it('tells a condition once, however many stretches it comes back in', () => {
    const m = buildStrip({ plan, evaluation: e, from: 'A', to: 'B', units: 'metric' });
    const rain = m.rows.filter((r) => r.kind === 'weather');
    expect(rain).toHaveLength(1);
    expect(rain[0]).toMatchObject({ id: 'weather-rain', title: 'Heavy rain', level: 4, factor: 'rain' });
    expect(rain[0]!.detail).toMatch(/^No-go for \d+ km, in 2 stretches$/);
  });

  it('gives each lens contiguous runs over the whole road', () => {
    const m = buildStrip({ plan, evaluation: e, from: 'A', to: 'B', units: 'metric' });
    for (const { id } of LENSES) {
      const runs = m.conditions[id];
      expect(runs[0]!.fromKm).toBe(0);
      expect(runs[runs.length - 1]!.toKm).toBeCloseTo(300, 6);
      for (let i = 1; i < runs.length; i++) {
        expect(runs[i]!.fromKm).toBeCloseTo(runs[i - 1]!.toKm, 9);
        expect(runs[i]!.level).not.toBe(runs[i - 1]!.level);
      }
    }
    expect(m.conditions.sky.some((r) => r.level === 4)).toBe(true);
    expect(m.conditions.air.every((r) => r.level === 0)).toBe(true);
  });

  it('samples the sky every couple of km, capped, with the forecast cloud and rain', () => {
    const m = buildStrip({ plan, evaluation: e, from: 'A', to: 'B', units: 'metric' });
    expect(m.sky.length).toBeLessThanOrEqual(120);
    expect(m.sky[0]!.km).toBe(0);
    expect(m.sky[m.sky.length - 1]!.km).toBeCloseTo(300, 6);
    expect(m.sky.every((s) => s.cloudPct === 20)).toBe(true);
    expect(m.sky.some((s) => s.rainMm === 40)).toBe(true);
    // Leaving at 10:20 UTC on the equator at 0° to 3° east: midday, then the afternoon.
    expect(m.sky[0]!.phase).toBe('day');
    expect(m.sky[0]!.sunAltDeg).toBeGreaterThan(45);
    // Elevations never loaded: the profile says so rather than drawing a flat line.
    expect(m.profile.every((p) => p.elevationM === null)).toBe(true);
  });

  it('carries places, borders in their own script, rivers, the supply gap and the break', () => {
    const ideal = pauseAdvice(plan, 0, 0);
    const placeKm = 120;
    const fort: PlaceOnRoute = { pageId: 9, title: 'Sinhagad', description: 'hill fortress', lat: 0.02, lng: placeKm / KM_PER_DEG, thumbnail: 'https://x/t.jpg', kind: 'heritage', km: placeKm, offKm: 2.1 };
    const border: Border = { km: 150, from: 'Maharashtra', to: 'Karnataka', international: false };
    const pump = (id: number, km: number): TimedStop => ({ id, kind: 'fuel', name: `Pump ${id}`, lat: 0, lng: km / KM_PER_DEG, hours: null, km, etaMs: e.departMs, open: null });
    const keyStops = [pump(1, 20), pump(2, 230)];
    const supply: Supply = { stops: keyStops, key: 'fuel', keyStops, rangeKm: null, beyondRange: false, closed: 0, confirmedOpen: 0, gap: { fromKm: 20, toKm: 230, before: keyStops[0]! } };
    const river: CrossingReading = {
      crossing: { id: 'w1@90', wayId: 1, name: 'Krishna River', km: 90, lat: 0, lng: 90 / KM_PER_DEG, samples: [], flow: null },
      etaMs: e.departMs,
      status: 'unknown',
      flowAt: null,
      flowToday: null,
      ratio: null,
      dayIndex: -1,
    };
    const m = buildStrip({ plan, evaluation: ideal?.paused ?? e, from: 'A', to: 'B', units: 'metric', places: [fort], borders: [border], supply, rivers: [river], pause: ideal });
    expect(m.rows.find((r) => r.kind === 'place')).toMatchObject({ id: 'place-9', title: 'Sinhagad', detail: 'Hill fortress · 2.1 km off the road', place: fort, lat: 0.02 });
    expect(m.rows.find((r) => r.kind === 'border')).toMatchObject({ title: 'Enter Karnataka', detail: 'Leaving Maharashtra', script: 'ಕರ್ನಾಟಕ' });
    expect(m.rows.find((r) => r.kind === 'river')).toMatchObject({ title: 'Krishna', riverStatus: 'unknown', detail: 'No flow forecast here' });
    expect(m.rows.find((r) => r.kind === 'fuel')).toMatchObject({ id: 'supply-last', km: 20, title: 'Last open fuel for 210 km', detail: 'Pump 1 · hours not listed, likely open' });
    expect(m.rows.find((r) => r.id === 'supply-again')).toMatchObject({ km: 230, kind: 'gap', detail: 'Pump 2' });
    expect(ideal).toBeNull();
    expect(kinds(m.rows)).toContain('weather');
  });

  it('shows the worth-it break where it is taken, and times the road after it later', () => {
    const stormy = planFor([journey], (h, km) => {
      if (km > 200 && h >= 11 && h < 15) return { rainMm: 40 };
      if (km <= 100 && h >= 12 && h < 20) return { rainMm: 40 };
      return {};
    });
    const advice = pauseAdvice(stormy, 0, 0)!;
    const m = buildStrip({ plan: stormy, evaluation: advice.paused, from: 'A', to: 'B', units: 'metric', pause: advice });
    const stop = m.rows.find((r) => r.id === 'break')!;
    expect(stop).toMatchObject({ kind: 'break', km: advice.at.km, ms: advice.startMs });
    expect(stop.title).toMatch(/^\d+h( \d+m)? break$/);
    expect(m.rows[m.rows.length - 1]!.ms).toBe(advice.paused.arriveMs);
    // The road after the break is reached after the break ends.
    const after = m.sky.find((s) => s.km > advice.at.km + 1)!;
    expect(after.ms).toBeGreaterThan(advice.endMs);
  });
});

describe('a trip over more than a day', () => {
  // 1,800 km at 40 km/h: 45 hours on the road, so two sunsets and two sunrises.
  const long = buildJourney(route(1800, 40, []), mode, 0);
  const plan = planFor([long], () => ({}), 200);

  it('numbers each sunrise and sunset, so ids never repeat', () => {
    const m = buildStrip({ plan, evaluation: plan.evaluations[0]![0]!, from: 'A', to: 'B', units: 'metric' });
    const ids = m.rows.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(['sunrise-0', 'sunrise-1', 'sunset-0', 'sunset-1']));
    expect(m.sky).toHaveLength(120);
    expect(new Set(m.sky.map((s) => s.phase))).toEqual(new Set(['day', 'dusk', 'night', 'dawn']));
  });
});

describe('strip layout', () => {
  const rows = [0, 1, 2, 100, 101].map((km, i) => ({ id: `r${i}`, km }));
  const layout = stripLayout({ rows: rows as StripRow[], totalKm: 101 }, { pxPerKmMin: 4, minRowGapPx: 40, maxEmptyPx: 120 });

  it('keeps rows apart, scales by distance, and compresses long empty stretches', () => {
    expect(layout.rows.map((r) => r.y)).toEqual([0, 40, 80, 200, 240]);
    expect(layout.breaks).toEqual([{ fromKm: 2, toKm: 100, y0: 80, y1: 200 }]);
    expect(layout.height).toBe(240);
    expect(breakLabel(layout.breaks[0]!, 'metric')).toBe('··· 98 km ···');
  });

  it('maps km to y and back for the reading line', () => {
    expect(yAtKm(layout, 0)).toBe(0);
    expect(yAtKm(layout, 51)).toBeCloseTo(140, 6);
    expect(kmAtY(layout, 140)).toBeCloseTo(51, 6);
    for (const y of [0, 13, 99, 180, 239]) expect(yAtKm(layout, kmAtY(layout, y))).toBeCloseTo(y, 6);
    expect(kmAtY(layout, -10)).toBe(0);
    expect(kmAtY(layout, 1e6)).toBe(101);
  });

  it('spaces rows at the same km and leaves room to the end of the road', () => {
    const l = stripLayout({ rows: [{ km: 0 }, { km: 10 }, { km: 10 }].map((r, i) => ({ ...r, id: `x${i}` })) as StripRow[], totalKm: 30 }, { pxPerKmMin: 10, minRowGapPx: 30, maxEmptyPx: 500 });
    expect(l.rows.map((r) => r.y)).toEqual([0, 100, 130]);
    expect(l.height).toBe(330);
    expect(kmAtY(l, 115)).toBe(10);
  });

  it('names roads the way milestones do', () => {
    expect(roadLabel('NH48')).toBe('NH 48');
    expect(roadLabel('SH-17A')).toBe('SH 17A');
    expect(roadLabel('GMLR')).toBe('GMLR');
  });
});
