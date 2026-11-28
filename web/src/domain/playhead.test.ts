import { describe, expect, it } from 'vitest';
import type { RawRoute } from '../api/routing';
import type { HourConditions, PointForecast } from '../weather/types';
import { buildJourney } from './journey';
import { MODES } from './modes';
import { kmAtTime, positionAtKm, readingBounds, timeAtKm } from './playhead';
import { assignForecastPoints, buildPlan, evaluate } from './window';

const KM_PER_DEG = 111.195;
const calm: HourConditions = { tempC: 15, feelsC: 15, isDay: true, aqi: 40, rainMm: 0, snowCm: 0, windKmh: 5, gustKmh: 8, visibilityM: 20000, code: 0, cloudPct: 0 };

/** Due east along the equator. */
function eastRoute(km: number, kmh: number, n = 200): RawRoute {
  const coordinates = Array.from({ length: n + 1 }, (_, i) => [(i / n) * km / KM_PER_DEG, 0] as [number, number]);
  return { distanceMeters: km * 1000, durationSeconds: (km / kmh) * 3600, coordinates, segmentDurations: null, summary: 'Test road', roads: [] };
}

const nowMs = Date.UTC(2026, 10, 7, 10, 20);
const mode = MODES.car;
const journeys = [buildJourney(eastRoute(100, 50), mode, 0)];
const assignment = assignForecastPoints(journeys, mode.forecastGridDeg);
const forecasts: PointForecast[] = assignment.points.map((p) => ({ ...p, startMs: Date.UTC(2026, 10, 7), utcOffsetS: 0, hours: Array.from({ length: 96 }, () => ({ ...calm })) }));
const plan = buildPlan({ mode, loadLbs: 0, nowMs, journeys, forecasts, assignment });

describe('the playhead', () => {
  it('puts the auto on the road between vertices, heading along it', () => {
    const p = positionAtKm(journeys[0]!, 50.25);
    expect(p.lng * KM_PER_DEG).toBeCloseTo(50.25, 1);
    expect(p.lat).toBeCloseTo(0, 6);
    expect(p.headingDeg).toBeCloseTo(90, 0);
    // Clamped to the road.
    expect(positionAtKm(journeys[0]!, 500).lng * KM_PER_DEG).toBeCloseTo(100, 1);
    expect(positionAtKm(journeys[0]!, -5).lng).toBe(0);
  });

  it('finds the km at a moment, and the moment at a km, as inverses', () => {
    const e = plan.evaluations[0]![0]!;
    for (const km of [0, 12.5, 37, 99]) expect(kmAtTime(e, timeAtKm(e, km))).toBeCloseTo(km, 6);
    // 50 km/h: an hour in, 50 km along.
    expect(kmAtTime(e, e.departMs + 3600_000)).toBeCloseTo(50, 0);
    expect(kmAtTime(e, e.departMs - 1000)).toBe(0);
    expect(kmAtTime(e, e.arriveMs + 3600_000)).toBeCloseTo(100, 6);
  });

  it('holds still for a break instead of smearing it over the next stretch', () => {
    const k = 3;
    const e = evaluate(plan, 0, 0, { atIndex: k, durationS: 3600 });
    const cps = journeys[0]!.checkpoints;
    const stopMs = e.readings[k]!.etaMs;
    expect(kmAtTime(e, stopMs + 30 * 60_000)).toBeCloseTo(cps[k]!.km, 6);
    expect(kmAtTime(e, stopMs + 3600_000)).toBeCloseTo(cps[k]!.km, 6);
    // Half-way to the next checkpoint is reached half the driving time after the break ends.
    const half = (cps[k]!.km + cps[k + 1]!.km) / 2;
    const resume = stopMs + 3600_000;
    expect(timeAtKm(e, half)).toBeCloseTo(resume + (e.readings[k + 1]!.etaMs - resume) / 2, 0);
  });

  it('splits the road into the stretch each reading stands for', () => {
    const b = readingBounds(plan.evaluations[0]![0]!.readings);
    expect(b[0]!.fromKm).toBe(0);
    expect(b[b.length - 1]!.toKm).toBeCloseTo(100, 6);
    for (let i = 1; i < b.length; i++) expect(b[i]!.fromKm).toBeCloseTo(b[i - 1]!.toKm, 9);
  });
});
