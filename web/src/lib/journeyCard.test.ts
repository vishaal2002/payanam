import { describe, expect, it } from 'vitest';
import type { HourConditions, PointForecast } from '../api/forecast';
import type { RawRoute } from '../api/routing';
import { roadTraits, traitsLegend } from '../domain/fingerprint';
import { buildJourney } from '../domain/journey';
import { MODES } from '../domain/modes';
import type { PlaceOnRoute } from '../domain/story';
import { verdictFor } from '../domain/verdict';
import { assignForecastPoints, buildPlan } from '../domain/window';
import { cardModel, fitRoute } from './journeyCard';

const calm: HourConditions = { tempC: 15, feelsC: 15, isDay: true, aqi: 40, rainMm: 0, snowCm: 0, windKmh: 5, gustKmh: 8, visibilityM: 20000, code: 0, cloudPct: 0 };

/** An L-shaped road along the equator then north, so its fitted shape is easy to check. */
function lRoute(km: number, kmh: number): RawRoute {
  const deg = km / 2 / 111.195;
  const coordinates = [
    ...Array.from({ length: 51 }, (_, i) => [(i / 50) * deg, 0] as [number, number]),
    ...Array.from({ length: 50 }, (_, i) => [deg, ((i + 1) / 50) * deg] as [number, number]),
  ];
  return { distanceMeters: km * 1000, durationSeconds: (km / kmh) * 3600, coordinates, segmentDurations: null, summary: 'Test road', roads: [] };
}

function planWith(rainUntil: number) {
  const mode = MODES.car;
  const journeys = [buildJourney(lRoute(200, 80), mode, 0)];
  const assignment = assignForecastPoints(journeys, mode.forecastGridDeg);
  const dayStart = Date.UTC(2026, 10, 7);
  const forecasts: PointForecast[] = assignment.points.map((p) => ({
    ...p,
    startMs: dayStart,
    utcOffsetS: 0,
    hours: Array.from({ length: 96 }, (_, h) => ({ ...calm, ...(h < rainUntil ? { rainMm: 40 } : {}) })),
  }));
  return buildPlan({ mode, loadLbs: 0, nowMs: Date.UTC(2026, 10, 7, 10, 20), journeys, forecasts, assignment });
}

const trip = { from: { name: 'Udupi' }, to: { name: 'Mangaluru' }, mode: 'car' as const };

describe('journey card', () => {
  it('fits the road into a unit box, keeping its shape and how far along each point is', () => {
    const j = buildJourney(lRoute(200, 80), MODES.car, 0);
    const route = fitRoute(j);
    expect(Math.max(...route.map((q) => q.x))).toBeCloseTo(1, 2);
    expect(Math.max(...route.map((q) => q.y))).toBeCloseTo(1, 2);
    // Starts at the bottom left (north is up), ends top right.
    expect(route[0]).toMatchObject({ x: 0, t: 0 });
    expect(route[0]!.y).toBeCloseTo(1, 2);
    expect(route.at(-1)!.t).toBeCloseTo(1, 3);
    expect(route.at(-1)!.y).toBeCloseTo(0, 2);
  });

  it('says when to leave and arrive, colours the whole road, and puts the worst weather among the moments', () => {
    const plan = planWith(16);
    const evaluation = plan.evaluations[0]![0]!;
    const m = cardModel({ plan, evaluation, verdict: verdictFor(plan, 'metric'), trip, places: [], borders: [], units: 'metric', link: 'Plan yours at payanam.app' });
    expect(m.from).toBe('Udupi');
    expect(m.distance).toBe('200 km');
    expect(m.worstLabel).toBe('No-go');
    expect(m.ribbon[0]!.from).toBe(0);
    expect(m.ribbon.at(-1)!.to).toBeCloseTo(1, 5);
    expect(m.stops[0]).toMatchObject({ kind: 'weather', label: 'No-go heavy rain' });
  });

  it('keeps at most four moments, in the order you reach them', () => {
    const plan = planWith(0);
    const evaluation = plan.evaluations[0]![0]!;
    const place = (title: string, km: number): PlaceOnRoute => ({ pageId: km, title, description: 'river', lat: 0, lng: 0, thumbnail: null, kind: 'water', km, offKm: 0.5 });
    const places = [place('Fourth', 160), place('First', 20), place('Third', 120), place('Second', 60), place('Fifth', 190)];
    const m = cardModel({ plan, evaluation, verdict: verdictFor(plan, 'metric'), trip, places, borders: [], units: 'metric', link: '' });
    expect(m.stops.map((s) => s.label)).toEqual(['First', 'Second', 'Third', 'Fourth']);
    expect(m.tone).toBe('go');
  });

  it('speaks for the departure on screen, so the tone never contradicts the worst stretch', () => {
    const plan = planWith(16);
    // Leaving now meets the rain; the plan recommends waiting for it to pass.
    const now = plan.evaluations[0]![0]!;
    expect(plan.recommended.offset).toBeGreaterThan(0);
    expect(verdictFor(plan, 'metric').tone).toBe('wait');
    // Even handed the recommended verdict, the card reads the selected departure.
    const m = cardModel({ plan, evaluation: now, verdict: verdictFor(plan, 'metric'), trip, places: [], borders: [], units: 'metric', link: '' });
    expect(m.worstLabel).toBe('No-go');
    expect(m.tone).toBe('hold');
    expect(m.toneLabel).toBe('Hold off');
    const best = plan.evaluations[plan.recommended.journeyIndex]![plan.recommended.offset]!;
    expect(cardModel({ plan, evaluation: best, trip, places: [], borders: [], units: 'metric', link: '' }).tone).toBe('wait');
  });

  it('links to the public site, never the address the page was served from', () => {
    const plan = planWith(0);
    const evaluation = plan.evaluations[0]![0]!;
    const m = cardModel({ plan, evaluation, trip, places: [], borders: [], units: 'metric', link: 'Plan yours at getpayanam.vercel.app' });
    expect(m.url).toBe('https://getpayanam.vercel.app');
    const linked = cardModel({ plan, evaluation, trip, places: [], borders: [], units: 'metric', link: '', url: 'https://getpayanam.vercel.app/?mode=car' });
    expect(linked.url).toBe('https://getpayanam.vercel.app/?mode=car');
    expect(`${m.url} ${m.link}`).not.toMatch(/localhost|127\.0\.0\.1/);
  });

  it('carries the road’s kolam and its legend when the traits are known', () => {
    const plan = planWith(0);
    const evaluation = plan.evaluations[0]![0]!;
    const traits = roadTraits(plan.journeys[0]!, { rivers: 2, bestMonths: 'Nov to Feb' });
    const m = cardModel({ plan, evaluation, trip, places: [], borders: [], units: 'metric', link: '', traits, seed: 'car|0,0|1,1' });
    expect(m.kolam).toEqual({ traits, seed: 'car|0,0|1,1', legend: traitsLegend(traits, 'metric') });
    expect(m.kolam!.legend).toBe('200 km · 2 rivers · best Nov to Feb');
    expect(cardModel({ plan, evaluation, trip, places: [], borders: [], units: 'metric', link: '' }).kolam).toBeNull();
  });
});
