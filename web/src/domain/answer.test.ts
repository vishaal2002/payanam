import { describe, expect, it } from 'vitest';
import type { RawRoute } from '../api/routing';
import { clockLater, clockParts, duration } from '../lib/format';
import type { HourConditions, PointForecast } from '../weather/types';
import { boardLine, pauseLine, routeName, verdictAt, wayOut, worstRun } from './answer';
import { buildJourney, type Journey } from './journey';
import { MODES } from './modes';
import { pauseAdvice } from './pause';
import type { PlaceOnRoute } from './story';
import { verdictFor } from './verdict';
import { assignForecastPoints, buildPlan } from './window';

const KM_PER_DEG = 111.195;
const calm: HourConditions = { tempC: 15, feelsC: 15, isDay: true, aqi: 40, rainMm: 0, snowCm: 0, windKmh: 5, gustKmh: 8, visibilityM: 20000, code: 0, cloudPct: 0 };
const DASHES = /[–—]/;

function route(km: number, kmh: number, lat = 0, summary = 'Test road'): RawRoute {
  const n = 200;
  const coordinates = Array.from({ length: n + 1 }, (_, i) => [(i / n) * km / KM_PER_DEG, lat] as [number, number]);
  return { distanceMeters: km * 1000, durationSeconds: (km / kmh) * 3600, coordinates, segmentDurations: null, summary, roads: [{ startKm: 0, ref: 'NH48' }] };
}

const nowMs = Date.UTC(2026, 10, 7, 10, 20);
const dayStart = Date.UTC(2026, 10, 7);
const mode = MODES.car;

/** Weather by place (lat, km along) and UTC hour of the day. */
function planFor(journeys: Journey[], at: (h: number, km: number, lat: number) => Partial<HourConditions>) {
  const assignment = assignForecastPoints(journeys, mode.forecastGridDeg);
  const forecasts: PointForecast[] = assignment.points.map((p) => ({
    ...p,
    startMs: dayStart,
    utcOffsetS: 0,
    hours: Array.from({ length: 96 }, (_, h) => ({ ...calm, ...at(h, p.lng * KM_PER_DEG, p.lat) })),
  }));
  return buildPlan({ mode, loadLbs: 0, nowMs, journeys, forecasts, assignment });
}

const one = [buildJourney(route(200, 80), mode, 0)];
/** "at 4:00 PM" in whatever clock the test machine uses. */
const atTime = (ms: number) => `at ${clockParts(ms, nowMs).time}`;

describe('the verdict follows the selected departure', () => {
  it('is verdictFor itself on the recommended departure', () => {
    const plan = planFor(one, (h) => (h < 16 ? { rainMm: 40 } : {}));
    const rec = plan.evaluations[0]![plan.recommended.offset]!;
    const v = verdictAt(plan, rec, 'metric');
    expect(v).toMatchObject({ ...verdictFor(plan, 'metric'), offBest: false });
  });

  it('stops saying "Clear to drive now" once you scrub to a moderate departure', () => {
    // Calm now; moderate rain from 14:00 to 20:00.
    const plan = planFor(one, (h) => (h >= 14 && h < 20 ? { rainMm: 5 } : {}));
    expect(verdictFor(plan, 'metric').headline).toBe('Clear to drive now');
    const later = plan.evaluations[0]![4]!; // 14:00
    const v = verdictAt(plan, later, 'metric');
    expect(v.offBest).toBe(true);
    expect(v.tone).toBe('care');
    expect(v.headline).toBe(`Fine to drive ${atTime(later.departMs)}, with care`);
    expect(v.detail).toMatch(/^Expect [\d.]+ km of moderate heavy rain/);
    expect(v.detail).toContain('Leaving now brings the worst down to low.');
    expect(v.headline + v.detail + v.boardLine).not.toMatch(DASHES);
  });

  it('holds off on a no-go departure and names the calmer hour', () => {
    const plan = planFor(one, (h) => (h < 16 ? { rainMm: 40 } : {}));
    const rec = plan.evaluations[0]![plan.recommended.offset]!;
    const v = verdictAt(plan, plan.evaluations[0]![0]!, 'metric');
    expect(v).toMatchObject({ tone: 'hold', headline: 'Hold off', offBest: true });
    expect(v.detail).toContain(`Leaving ${atTime(rec.departMs)} brings the worst down to low.`);
  });

  it('on an equally calm later hour, says leaving now gets you there sooner', () => {
    const plan = planFor(one, () => ({}));
    const later = plan.evaluations[0]![5]!;
    const v = verdictAt(plan, later, 'metric');
    expect(v).toMatchObject({ tone: 'go', headline: `Clear to drive ${atTime(later.departMs)}` });
    expect(v.detail).toContain(`Leaving now is just as calm and gets you there ${duration((later.arriveMs - plan.evaluations[0]![0]!.arriveMs) / 1000)} sooner.`);
  });

  it('says a departure misses the "arrive by"', () => {
    const assignment = assignForecastPoints(one, mode.forecastGridDeg);
    const forecasts: PointForecast[] = assignment.points.map((p) => ({ ...p, startMs: dayStart, utcOffsetS: 0, hours: Array.from({ length: 96 }, () => ({ ...calm })) }));
    const by = Date.UTC(2026, 10, 7, 18, 0);
    const plan = buildPlan({ mode, loadLbs: 0, nowMs, journeys: one, forecasts, assignment, deadlineMs: by });
    const late = plan.evaluations[0]![10]!;
    const v = verdictAt(plan, late, 'metric');
    expect(v.tone).toBe('hold');
    expect(v.headline).toBe(`Too late for ${clockLater(by, nowMs)}`);
  });
});

describe('the board line', () => {
  it('reads leave, arrive and the worst stretch, joined by interpuncts', () => {
    // Heavy rain over the first 60 km, all day.
    const plan = planFor(one, (_, km) => (km < 60 ? { rainMm: 40 } : {}));
    const e = plan.evaluations[0]![0]!;
    const line = boardLine(plan, e, 'metric');
    expect(line).toMatch(/^Leave now · arrive .+ · heavy rain until km \d+$/);
    expect(line).not.toMatch(DASHES);
    const run = worstRun(e)!;
    expect(run.fromKm).toBe(0);
    expect(run.toKm).toBeGreaterThan(55);
    expect(run.toKm).toBeLessThan(75);
  });

  it('says the whole way, a stretch in the middle, and low when it is calm', () => {
    expect(boardLine(planFor(one, () => ({ rainMm: 40 })), planFor(one, () => ({ rainMm: 40 })).evaluations[0]![0]!, 'metric')).toMatch(/heavy rain the whole way$/);
    const mid = planFor(one, (_, km) => (km > 80 && km < 120 ? { rainMm: 40 } : {}));
    expect(boardLine(mid, mid.evaluations[0]![0]!, 'metric')).toMatch(/heavy rain from km \d+ to \d+$/);
    const calmPlan = planFor(one, () => ({}));
    const later = calmPlan.evaluations[0]![3]!;
    expect(boardLine(calmPlan, later, 'metric')).toBe(`Leave ${clockParts(later.departMs, nowMs).time} · arrive ${clockParts(later.arriveMs, nowMs).time} · low the whole way`);
  });
});

describe('a way out of a hold', () => {
  it('names the nearest calmer departure', () => {
    const plan = planFor(one, (h) => (h < 16 ? { rainMm: 40 } : {}));
    const w = wayOut(plan, plan.evaluations[0]![0]!, 'metric')!;
    expect(w.kind).toBe('depart');
    expect(w.offset).toBe(plan.recommended.offset);
    expect(w.sentence).toBe(`Leave ${atTime(w.evaluation.departMs)} instead: the worst drops to low.`);
  });

  it('prefers another route at the same hour when it is calm', () => {
    const two = [buildJourney(route(200, 80, 0, 'Coast road'), mode, 0), buildJourney(route(210, 80, 0.6, 'NH48, Katraj - Dehu Road Bypass'), mode, 1)];
    // A storm sits over the southern road all day; the northern one stays dry.
    const plan = planFor(two, (_, __, lat) => (lat < 0.3 ? { rainMm: 40 } : {}));
    const w = wayOut(plan, plan.evaluations[0]![0]!, 'metric')!;
    expect(w.kind).toBe('route');
    expect(w.journeyIndex).toBe(1);
    expect(w.sentence).toBe('Take the route via NH48, Katraj to Dehu Road Bypass instead: the worst drops to low.');
    expect(routeName({ summary: '', engineRank: 2 })).toBe('route C');
  });

  it('has nothing to say below a hold, or when nothing helps', () => {
    const calmPlan = planFor(one, () => ({}));
    expect(wayOut(calmPlan, calmPlan.evaluations[0]![0]!, 'metric')).toBeNull();
    const stuck = planFor(one, () => ({ rainMm: 40 }));
    expect(wayOut(stuck, stuck.evaluations[0]![0]!, 'metric')).toBeNull();
  });
});

describe('the worth-it break in words', () => {
  // A storm sits over the last 100 km of a 300 km road until 15:00; another builds over the first
  // 100 km from 12:00, so waiting at home runs into that one (the pause tests' fixture).
  const road = [buildJourney(route(300, 80), mode, 0)];
  const stormy = planFor(road, (h, km) => {
    if (km > 200 && h >= 11 && h < 15) return { rainMm: 40 };
    if (km <= 100 && h >= 12 && h < 20) return { rainMm: 40 };
    return {};
  });

  it('spends the break at a place near the road, and never invents its hours', () => {
    const ideal = pauseAdvice(stormy, 0, 0)!;
    const caves: PlaceOnRoute = {
      pageId: 7,
      title: 'Karla Caves',
      description: 'Buddhist rock-cut caves',
      lat: 0.01,
      lng: (ideal.at.km - 3) / KM_PER_DEG,
      thumbnail: null,
      kind: 'heritage',
      km: ideal.at.km - 3,
      offKm: 1.2,
    };
    const a = pauseAdvice(stormy, 0, 0, [], [caves])!;
    expect(a.place?.title).toBe('Karla Caves');
    const line = pauseLine(a, stormy, 'metric');
    expect(line).toMatch(/^Leave now\. Spend \d+h( \d+m)? at Karla Caves \([\d.]+ km in, 1\.2 km off the road, hours not listed\)\. The worst you’d meet drops from no-go to low, and you arrive at .+, .+ sooner than waiting at home\.$/);
    expect(line).not.toMatch(DASHES);
  });
});
