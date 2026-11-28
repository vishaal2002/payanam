import { describe, expect, it } from 'vitest';
import type { HourConditions, PointForecast } from '../api/forecast';
import type { RawRoute } from '../api/routing';
import { buildJourney, hoursOfServiceStops } from './journey';
import { MODES, TRUCK_THRESHOLDS } from './modes';
import { aqiBand, indianAqi } from '../api/airQuality';
import { lensLevel } from './lenses';
import { assess, ghatLevel } from './risk';
import { isOpenAt, parseOpeningHours } from './openingHours';
import { PASS_BY_ID, passesOnPath, passStatus } from './passes';
import { bordersFrom, buildStory, classify, elapsedAtKm, pickPlaces } from './story';
import { longestGap, supplyFor, type TimedStop } from './supply';
import { bearingGap, isSunGlare, sunEventBetween, sunPosition } from './sun';
import { verdictFor } from './verdict';
import { clockAt, clockLater } from '../lib/format';
import { assignForecastPoints, buildPlan, forecastGridFor, marginScore, significantWorst } from './window';

const MPH = 1.609344;
const calm: HourConditions = { tempC: 15, feelsC: 15, isDay: true, aqi: 40, rainMm: 0, snowCm: 0, windKmh: 5, gustKmh: 8, visibilityM: 20000, code: 0, cloudPct: 0 };
const truck = (c: Partial<HourConditions>, load?: number) => assess({ ...calm, ...c }, TRUCK_THRESHOLDS, load).level;

describe('truck rules (carried over from the original freight rules)', () => {
  it('wind bands are half-open', () => {
    expect(truck({ windKmh: 24.9 * MPH })).toBe(0);
    expect(truck({ windKmh: 34.9 * MPH })).toBe(1);
    expect(truck({ windKmh: 35 * MPH })).toBe(2);
    expect(truck({ windKmh: 55 * MPH })).toBe(4);
  });

  it('rain and snow bands include their upper edge', () => {
    expect(truck({ rainMm: 0.25 * 25.4 })).toBe(1);
    expect(truck({ rainMm: 0.26 * 25.4 })).toBe(2);
    expect(truck({ rainMm: 1.0 * 25.4 })).toBe(3);
    expect(truck({ rainMm: 1.01 * 25.4 })).toBe(4);
    expect(truck({ snowCm: 3.0 * 2.54 })).toBe(3);
    expect(truck({ snowCm: 3.01 * 2.54 })).toBe(4);
  });

  it('ignores gusts for trucks', () => {
    expect(truck({ windKmh: 10, gustKmh: 120 })).toBe(0);
  });

  it('applies wind-on-load rules with strict weight comparisons', () => {
    expect(truck({ windKmh: 45 * MPH }, 30_000)).toBe(3);
    expect(truck({ windKmh: 45 * MPH }, 30_001)).toBe(4);
    expect(truck({ windKmh: 35 * MPH }, 40_000)).toBe(2);
    expect(truck({ windKmh: 35 * MPH }, 40_001)).toBe(3);
    const a = assess({ ...calm, windKmh: 40 * MPH }, TRUCK_THRESHOLDS, 42_000);
    expect(a.loadRule).toMatch(/40,000/);
  });
});

describe('other modes', () => {
  it('counts gusts for bikes', () => {
    expect(assess({ ...calm, windKmh: 10, gustKmh: 60 }, MODES.bike.thresholds).level).toBe(2);
  });

  it('treats any snow as High on a motorcycle', () => {
    expect(assess({ ...calm, snowCm: 0.05 }, MODES.motorcycle.thresholds).level).toBe(2);
  });

  it('reports the dominant factor', () => {
    const a = assess({ ...calm, code: 95 }, MODES.walk.thresholds);
    expect(a).toMatchObject({ level: 3, factor: 'thunder' });
  });
});

describe('beyond weather', () => {
  it('scores air on the Indian AQI scale, harder for exposed travellers', () => {
    expect(indianAqi(25, 40)).toBe(42);
    expect(indianAqi(95, null)).toBeGreaterThan(200);
    expect(aqiBand(350)).toBe('Very poor');
    const smog = { ...calm, aqi: 320 };
    expect(assess(smog, MODES.motorcycle.thresholds).levels.air).toBe(3);
    expect(assess(smog, MODES.car.thresholds).levels.air).toBe(1);
  });

  it('adds darkness, more for two-wheelers than cars', () => {
    const night = { ...calm, isDay: false };
    expect(assess(night, MODES.car.thresholds)).toMatchObject({ level: 1, factor: 'dark' });
    expect(assess(night, MODES.motorcycle.thresholds).level).toBe(2);
  });

  it('judges heat on feels-like temperature', () => {
    expect(assess({ ...calm, tempC: 36, feelsC: 44 }, MODES.motorcycle.thresholds).levels.heat).toBe(2);
  });

  it('flags wet ghats, not dry ones', () => {
    expect(ghatLevel(6, 0, false)).toBe(0);
    expect(ghatLevel(6, 4, false)).toBe(2);
    expect(ghatLevel(6, 10, false)).toBe(3);
    expect(ghatLevel(3.5, 4, false)).toBe(1);
    expect(ghatLevel(6, 0, true)).toBe(1);
  });

  it('reads one lens at a time', () => {
    const a = assess({ ...calm, isDay: false, aqi: 250 }, MODES.bike.thresholds);
    expect(lensLevel(a, 'air')).toBe(2);
    expect(lensLevel(a, 'light')).toBe(2);
    expect(lensLevel(a, 'sky')).toBe(0);
  });
});

describe('hours of service', () => {
  it('breaks at 8 h and rests at 11 h of driving, per shift', () => {
    const stops = hoursOfServiceStops(20 * 3600);
    expect(stops.map((s) => [s.kind, s.atMovingS / 3600])).toEqual([
      ['break', 8],
      ['rest', 11],
      ['break', 19],
    ]);
  });

  it('adds no stop exactly at arrival', () => {
    expect(hoursOfServiceStops(8 * 3600)).toEqual([]);
  });
});

/** A straight west-east route along the equator, `km` long, at `kmh`. */
function straightRoute(km: number, kmh: number, n = 200): RawRoute {
  const degPerKm = 1 / 111.195;
  const coordinates = Array.from({ length: n + 1 }, (_, i) => [((i / n) * km) * degPerKm, 0] as [number, number]);
  return {
    distanceMeters: km * 1000,
    durationSeconds: (km / kmh) * 3600,
    coordinates,
    segmentDurations: null,
    summary: 'Test road',
    roads: [{ startKm: 0, ref: 'NH48' }],
  };
}

describe('journey sampling', () => {
  it('spans sum to the route length and ETAs only grow', () => {
    const j = buildJourney(straightRoute(1000, 90), MODES.truck, 0);
    const spans = j.checkpoints.reduce((s, c) => s + c.spanKm, 0);
    expect(spans).toBeCloseTo(1000, 3);
    expect(j.checkpoints.length).toBeLessThanOrEqual(49);
    for (let i = 1; i < j.checkpoints.length; i++) {
      expect(j.checkpoints[i]!.elapsedS).toBeGreaterThan(j.checkpoints[i - 1]!.elapsedS);
    }
    // 1000 km at 90 km/h * 1.12 = 12.4 h moving: one break and one rest.
    expect(j.stops.map((s) => s.kind)).toEqual(['break', 'rest']);
    expect(j.checkpoints[3]!.road).toBe('NH48');
    expect(j.totalS).toBeCloseTo(j.movingS + 30 * 60 + 10 * 3600, 0);
  });
});

function forecastAll(points: { lat: number; lng: number }[], startMs: number, hour: (h: number) => Partial<HourConditions>): PointForecast[] {
  return points.map((p) => ({
    ...p,
    startMs,
    utcOffsetS: 0,
    hours: Array.from({ length: 96 }, (_, h) => ({ ...calm, ...hour(h) })),
  }));
}

describe('departure window', () => {
  const nowMs = Date.UTC(2026, 10, 7, 10, 20);
  const dayStart = Date.UTC(2026, 10, 7);
  const mode = MODES.car;
  const journeys = [buildJourney(straightRoute(200, 80), mode, 0)];
  const assignment = assignForecastPoints(journeys, mode.forecastGridDeg);

  it('waits out a storm that clears', () => {
    // Storm everywhere until 16:00 UTC today.
    const forecasts = forecastAll(assignment.points, dayStart, (h) => (h < 16 ? { rainMm: 40 } : {}));
    const plan = buildPlan({ mode, loadLbs: 0, nowMs, journeys, forecasts, assignment });
    expect(plan.evaluations[0]![0]!.worst).toBe(4);
    expect(plan.recommended.offset).toBe(6); // 16:00 is the 6th whole hour after 10:20
    const v = verdictFor(plan, 'metric');
    expect(v.tone).toBe('wait');
    expect(v.detail).toContain('Waiting 5h 40m');
  });

  it('does not keep you home for hours to trade moderate for low on a short trip', () => {
    // A 50 km trip (well under an hour): moderate rain until 16:00, then calm.
    const short = [buildJourney(straightRoute(50, 80), mode, 0)];
    const shortAssignment = assignForecastPoints(short, mode.forecastGridDeg);
    const forecasts = forecastAll(shortAssignment.points, dayStart, (h) => (h < 16 ? { rainMm: 5 } : {}));
    const plan = buildPlan({ mode, loadLbs: 0, nowMs, journeys: short, forecasts, assignment: shortAssignment });
    expect(plan.evaluations[0]![0]!.worst).toBe(1);
    expect(plan.recommended.offset).toBe(0);
    const v = verdictFor(plan, 'metric');
    expect(v.tone).toBe('care');
    expect(v.detail).toMatch(/makes it low, but that’s a 5h 40m wait for a \d+m trip/);
  });

  it('still waits when the wait is short next to the drive', () => {
    // A 600 km trip (about 7 hours): moderate rain for the next hour and a bit, then calm.
    const long = [buildJourney(straightRoute(600, 80), mode, 0)];
    const longAssignment = assignForecastPoints(long, mode.forecastGridDeg);
    const forecasts = forecastAll(longAssignment.points, dayStart, (h) => (h < 13 ? { rainMm: 5 } : {}));
    const plan = buildPlan({ mode, loadLbs: 0, nowMs, journeys: long, forecasts, assignment: longAssignment });
    expect(plan.evaluations[0]![0]!.worst).toBe(1);
    expect(plan.recommended.offset).toBe(3);
  });

  it('says go when it is calm', () => {
    const forecasts = forecastAll(assignment.points, dayStart, () => ({}));
    const plan = buildPlan({ mode, loadLbs: 0, nowMs, journeys, forecasts, assignment });
    expect(plan.recommended.offset).toBe(0);
    expect(plan.maxOffset).toBe(48);
    expect(verdictFor(plan, 'metric')).toMatchObject({ tone: 'go' });
  });

  it('holds when nothing in the window is safe', () => {
    const forecasts = forecastAll(assignment.points, dayStart, () => ({ windKmh: 120 }));
    const plan = buildPlan({ mode, loadLbs: 0, nowMs, journeys, forecasts, assignment });
    expect(verdictFor(plan, 'metric').tone).toBe('hold');
  });
});

describe('scores', () => {
  it('caps the margin score by the worst level met', () => {
    expect(marginScore([100, 0, 0, 0, 0], 100)).toBe(100);
    expect(marginScore([99, 0, 0, 0, 1], 100)).toBe(15);
  });

  it('ignores a one-checkpoint blip of High on a long trip', () => {
    expect(significantWorst([995, 0, 5, 0, 0], 1000)).toBe(0);
    expect(significantWorst([995, 0, 0, 5, 0], 1000)).toBe(3);
  });
});

describe('sun glare', () => {
  // Chennai at the March equinox: sunrise near 00:50 UTC, due east.
  const chennai = { lat: 13.08, lng: 80.27 };
  const equinox = (h: number, m = 0) => Date.UTC(2026, 2, 20, h, m);

  it('places the sun', () => {
    const noon = sunPosition(equinox(6, 40), chennai.lat, chennai.lng);
    expect(noon.altitudeDeg).toBeGreaterThan(74);
    const morning = sunPosition(equinox(1, 20), chennai.lat, chennai.lng);
    expect(morning.altitudeDeg).toBeGreaterThan(3);
    expect(morning.altitudeDeg).toBeLessThan(12);
    expect(bearingGap(morning.azimuthDeg, 90)).toBeLessThan(5);
  });

  it('flags a low sun dead ahead, not behind, not through cloud', () => {
    expect(isSunGlare(equinox(1, 20), chennai.lat, chennai.lng, 85, 10)).toBe(true);
    expect(isSunGlare(equinox(1, 20), chennai.lat, chennai.lng, 265, 10)).toBe(false);
    expect(isSunGlare(equinox(1, 20), chennai.lat, chennai.lng, 85, 90)).toBe(false);
    expect(isSunGlare(equinox(6, 40), chennai.lat, chennai.lng, 85, 0)).toBe(false);
  });

  it('adds glare for drivers and riders, not walkers', () => {
    expect(assess(calm, MODES.car.thresholds, undefined, { glare: true })).toMatchObject({ level: 1, factor: 'glare' });
    expect(assess(calm, MODES.walk.thresholds, undefined, { glare: true }).level).toBe(0);
    expect(lensLevel(assess(calm, MODES.bike.thresholds, undefined, { glare: true }), 'light')).toBe(1);
  });

  it('finds a sunset between two timed points', () => {
    const a = { ...chennai, ms: equinox(12, 0) };
    const b = { ...chennai, ms: equinox(13, 30) };
    const e = sunEventBetween(a, b);
    expect(e?.kind).toBe('sunset');
    expect(sunEventBetween({ ...chennai, ms: equinox(6) }, { ...chennai, ms: equinox(7) })).toBeNull();
  });

  it('gives each checkpoint the heading of the road', () => {
    const j = buildJourney(straightRoute(100, 80), MODES.car, 0);
    for (const cp of j.checkpoints) expect(bearingGap(cp.headingDeg, 90)).toBeLessThan(0.5);
  });
});

describe('along the way', () => {
  const j = buildJourney(straightRoute(300, 75), MODES.car, 0);
  const lngAt = (km: number) => km / 111.195;
  const wiki = (pageId: number, title: string, description: string, km: number, offDeg = 0.01, thumbnail: string | null = null) => ({
    pageId,
    title,
    description,
    lat: offDeg,
    lng: lngAt(km),
    thumbnail,
  });

  it('keeps rivers, temples and towns, drops stations and schools', () => {
    expect(classify({ title: 'Kaveri', description: 'river in South India' })).toBe('water');
    expect(classify({ title: 'Ranganathaswamy Temple', description: 'Hindu temple in a village' })).toBe('heritage');
    expect(classify({ title: 'Hosur', description: 'city in Tamil Nadu, India' })).toBe('town');
    expect(classify({ title: 'Hosur railway station', description: 'railway station in Tamil Nadu' })).toBeNull();
    expect(classify({ title: 'Kendriya Vidyalaya', description: 'school in Krishnagiri' })).toBeNull();
    expect(classify({ title: 'Palm Beach Road', description: 'Road in Navi Mumbai, India' })).toBeNull();
  });

  it('pins places to the road and spreads them along it', () => {
    const picked = pickPlaces(
      [
        wiki(1, 'Kaveri', 'river', 40),
        wiki(2, 'Kaveri', 'river', 40),
        wiki(3, 'Some Fort', 'fort in India', 150, 0.02, 'thumb.jpg'),
        wiki(4, 'Far Town', 'town in India', 200, 0.2),
        wiki(5, 'Hosur railway station', 'railway station', 220),
      ],
      j,
    );
    expect(picked.map((p) => p.title)).toEqual(['Kaveri', 'Some Fort']);
    expect(picked[0]!.km).toBeCloseTo(40, 0);
    expect(picked[1]!.offKm).toBeCloseTo(2.2, 0);
  });

  it('finds state and country borders between samples', () => {
    const tn = { state: 'Tamil Nadu', country: 'India' };
    const ka = { state: 'Karnataka', country: 'India' };
    const b = bordersFrom([
      { km: 0, region: tn },
      { km: 100, region: tn },
      { km: 200, region: null },
      { km: 300, region: ka },
    ]);
    expect(b).toEqual([{ km: 200, from: 'Tamil Nadu', to: 'Karnataka', international: false }]);
  });

  it('tells the trip in order, timed for the departure, with the sunset in it', () => {
    // Leave 15:30 UTC on the equator: the sun sets around 18:00 UTC near 0°E.
    const nowMs = Date.UTC(2026, 2, 20, 15, 30);
    const assignment = assignForecastPoints([j], 0.1);
    const forecasts = forecastAll(assignment.points, Date.UTC(2026, 2, 20), () => ({}));
    const plan = buildPlan({ mode: MODES.car, loadLbs: 0, nowMs, journeys: [j], forecasts, assignment });
    const e = plan.evaluations[0]![0]!;
    const border = { km: 150, from: 'A', to: 'B', international: false };
    const story = buildStory(j, e, pickPlaces([wiki(1, 'Kaveri', 'river', 40)], j), [border]);
    expect(story[0]!.kind).toBe('depart');
    expect(story[story.length - 1]!.kind).toBe('arrive');
    expect(story.map((s) => s.kind)).toContain('sunset');
    for (let i = 1; i < story.length; i++) expect(story[i]!.km).toBeGreaterThanOrEqual(story[i - 1]!.km);
    const river = story.find((s) => s.kind === 'place')!;
    expect(river.ms - e.departMs).toBeCloseTo(elapsedAtKm(j, river.km) * 1000, -3);
  });
});

describe('opening hours', () => {
  // 2026-03-16 is a Monday. Times are local clock, read with UTC getters.
  const at = (day: number, h: number, m = 0) => Date.UTC(2026, 2, 16 + day, h, m);
  const open = (raw: string, ms: number) => isOpenAt(parseOpeningHours(raw), ms);

  it('reads the common forms', () => {
    expect(open('24/7', at(6, 3))).toBe(true);
    expect(open('Mo-Sa 06:00-22:00; Su off', at(0, 21, 59))).toBe(true);
    expect(open('Mo-Sa 06:00-22:00; Su off', at(0, 22))).toBe(false);
    expect(open('Mo-Sa 06:00-22:00; Su off', at(6, 12))).toBe(false);
    expect(open('08:00-12:00,14:00-20:00', at(2, 13))).toBe(false);
    expect(open('08:00-12:00,14:00-20:00', at(2, 15))).toBe(true);
  });

  it('treats days no rule names as closed, and later rules as overrides', () => {
    expect(open('Mo-Fr 09:00-17:00', at(5, 10))).toBe(false);
    expect(open('Mo-Su 06:00-23:00; We 06:00-12:00', at(2, 15))).toBe(false);
    expect(open('Mo-Su 06:00-23:00; We 06:00-12:00', at(3, 15))).toBe(true);
  });

  it('carries spans over midnight into the next day', () => {
    expect(open('Mo-Su 18:00-02:00', at(1, 1, 30))).toBe(true);
    expect(open('Fr 18:00-02:00', at(5, 1, 30))).toBe(true);
    expect(open('Fr 18:00-02:00', at(5, 2, 30))).toBe(false);
  });

  it('says unknown rather than guess', () => {
    expect(open('', at(0, 12))).toBeNull();
    expect(open('Jan-Mar Mo-Fr 09:00-17:00', at(0, 12))).toBeNull();
    expect(open('sunrise-sunset', at(0, 12))).toBeNull();
    expect(open('Mo-Fr 09:00-17:00; PH off', at(0, 12))).toBe(true);
  });
});

describe('open when you get there', () => {
  const stop = (id: number, km: number, hours: string | null, kind: 'fuel' | 'hospital' = 'fuel'): TimedStop => ({
    id, kind, name: `S${id}`, lat: 0, lng: 0, hours, km, etaMs: 0, open: null,
  });

  it('finds the longest gap, from the door when nothing comes first', () => {
    expect(longestGap([stop(1, 30, null), stop(2, 50, null)], 200)).toMatchObject({ fromKm: 50, toKm: 200 });
    expect(longestGap([], 120)).toMatchObject({ fromKm: 0, toKm: 120, before: null });
  });

  it('drops pumps that are shut when you pass, by the place\'s own clock', () => {
    const j = buildJourney(straightRoute(300, 100), MODES.car, 0);
    const assignment = assignForecastPoints([j], 0.1);
    // Local clock 5h30 ahead (IST). Leave 16:30 UTC = 22:00 local; km 100 is reached an hour later, 23:00 local.
    const forecasts = forecastAll(assignment.points, Date.UTC(2026, 2, 16), () => ({})).map((f) => ({ ...f, utcOffsetS: 19_800 }));
    const plan = buildPlan({ mode: MODES.car, loadLbs: 0, nowMs: Date.UTC(2026, 2, 16, 16, 30), journeys: [j], forecasts, assignment });
    const e = plan.evaluations[0]![0]!;
    const supply = supplyFor(plan, e, [stop(1, 100, 'Mo-Su 06:00-22:00'), stop(2, 120, null), stop(3, 130, '24/7', 'hospital')], 'car');
    expect(supply.stops.find((s) => s.id === 1)!.open).toBe(false);
    expect(supply.stops.find((s) => s.id === 3)!.open).toBe(true);
    expect(supply.closed).toBe(1);
    // Only the unmapped pump at km 120 still counts: the gap runs from it to the end.
    expect(supply.gap).toMatchObject({ fromKm: 120, toKm: 300 });
  });

  it('plans an electric trip on chargers alone, and flags a gap past the range', () => {
    const j = buildJourney(straightRoute(300, 100), MODES.car, 0);
    const assignment = assignForecastPoints([j], 0.1);
    const forecasts = forecastAll(assignment.points, Date.UTC(2026, 2, 16), () => ({}));
    const plan = buildPlan({ mode: MODES.car, loadLbs: 0, nowMs: Date.UTC(2026, 2, 16, 6), journeys: [j], forecasts, assignment });
    const e = plan.evaluations[0]![0]!;
    const charger = (id: number, km: number): TimedStop => ({ ...stop(id, km, null), kind: 'ev' });
    const swap: TimedStop = { ...stop(5, 145, null), kind: 'ev2w', name: 'Ather Grid' };
    const stops = [stop(1, 40, null), charger(2, 90), stop(3, 150, null), charger(4, 200), swap];
    // A tank fills only at pumps, and a car charges only at car chargers.
    expect(supplyFor(plan, e, stops, 'car').gap).toMatchObject({ fromKm: 150, toKm: 300 });
    expect(supplyFor(plan, e, stops, 'car').keyStops.map((s) => s.id)).toEqual([1, 3]);
    const ev = supplyFor(plan, e, stops, 'car', 150);
    expect(ev.key).toBe('ev');
    expect(ev.gap).toMatchObject({ fromKm: 90, toKm: 200 });
    // 110 km between chargers is under 80% of 150 km; under a 120 km range it isn't.
    expect(ev.beyondRange).toBe(false);
    expect(supplyFor(plan, e, stops, 'car', 120).beyondRange).toBe(true);
    // An electric motorcycle can also use the scooter networks.
    expect(supplyFor(plan, e, stops, 'motorcycle', 150).gap).toMatchObject({ fromKm: 200, toKm: 300 });
    // Walking and cycling stay on food and water whatever the range says.
    expect(supplyFor(plan, e, stops, 'walk', 150).key).toBe('food');
  });
});

describe('seasonal passes', () => {
  // A 30 km road over Baralacha La (32.758 N, 77.421 E).
  const overPass: RawRoute = {
    distanceMeters: 30_000,
    durationSeconds: 3600,
    coordinates: Array.from({ length: 61 }, (_, i) => [77.29 + (i / 60) * 0.262, 32.758 + Math.sin((i / 60) * Math.PI) * 0.002] as [number, number]),
    segmentDurations: null,
    summary: 'Manali-Leh Highway',
    roads: [],
  };

  it('reads the season by month, with uncertain edges', () => {
    const b = PASS_BY_ID.baralacha!;
    expect(passStatus(b, Date.UTC(2026, 7, 10))).toBe('open');
    expect(passStatus(b, Date.UTC(2026, 10, 10))).toBe('closed');
    expect(passStatus(b, Date.UTC(2026, 5, 10))).toBe('uncertain');
  });

  it('finds the passes a road crosses, and only those', () => {
    const j = buildJourney(overPass, MODES.motorcycle, 0);
    expect(j.passes.map((p) => p.id)).toEqual(['baralacha']);
    expect(j.passes[0]!.km).toBeGreaterThan(10);
    expect(j.checkpoints.filter((c) => c.passId === 'baralacha')).toHaveLength(1);
    expect(passesOnPath([[13.08, 80.27], [12.97, 77.59]], [0, 300])).toEqual([]);
  });

  it('makes a snowbound pass No-go in November and leaves August alone', () => {
    const j = buildJourney(overPass, MODES.motorcycle, 0);
    const assignment = assignForecastPoints([j], 0.05);
    const plan = (nowMs: number) =>
      buildPlan({ mode: MODES.motorcycle, loadLbs: 0, nowMs, journeys: [j], forecasts: forecastAll(assignment.points, nowMs - 3_600_000, () => ({})), assignment });
    const nov = plan(Date.UTC(2026, 10, 10, 4)).evaluations[0]![0]!;
    expect(nov.worst).toBe(4);
    expect(nov.readings.find((r) => r.checkpoint.passId)!.assessment).toMatchObject({ level: 4, factor: 'closure' });
    expect(verdictFor(plan(Date.UTC(2026, 10, 10, 4)), 'metric').detail).toMatch(/Baralacha La, which is usually open from June to October/);
    const aug = plan(Date.UTC(2026, 7, 10, 4)).evaluations[0]![0]!;
    expect(aug.readings.find((r) => r.checkpoint.passId)!.assessment!.levels.closure).toBe(0);
  });
});

describe('spending fewer forecast calls', () => {
  it('widens the forecast grid on long trips, never narrows a mode\'s own', () => {
    expect(forecastGridFor(0.1, 80)).toBe(0.1);
    expect(forecastGridFor(0.1, 300)).toBe(0.2);
    expect(forecastGridFor(0.05, 900)).toBe(0.25);
    const long = buildJourney(straightRoute(900, 80), MODES.car, 0);
    expect(assignForecastPoints([long], forecastGridFor(0.1, 900)).points.length).toBeLessThan(
      assignForecastPoints([long], 0.1).points.length,
    );
  });
});

describe('arrive by, in words', () => {
  const nowMs = Date.UTC(2026, 10, 7, 6, 0);
  const mode = MODES.car;
  const journeys = [buildJourney(straightRoute(200, 80), mode, 0)];
  const assignment = assignForecastPoints(journeys, mode.forecastGridDeg);
  // Torrential rain from 06:00 to 12:00 UTC, calm after.
  const forecasts = forecastAll(assignment.points, Date.UTC(2026, 10, 7), (h) => (h >= 6 && h < 12 ? { rainMm: 60, code: 65 } : {}));
  const planBy = (deadlineMs: number | null) => buildPlan({ mode, loadLbs: 0, nowMs, journeys, forecasts, assignment, deadlineMs });

  it('says the deadline is what keeps you in the storm, not that every hour is no-go', () => {
    const by = Date.UTC(2026, 10, 7, 11, 0);
    const v = verdictFor(planBy(by), 'metric');
    expect(v.headline).toBe(`No safe way to make ${clockLater(by, nowMs)}`);
    expect(v.detail).toContain(`A calmer window opens ${clockAt(Date.UTC(2026, 10, 7, 12, 0), nowMs)}, but it gets in after ${clockLater(by, nowMs)}`);
  });

  it('names the latest calm departure that still arrives with time to spare', () => {
    const by = Date.UTC(2026, 10, 7, 18, 0);
    const plan = planBy(by);
    const v = verdictFor(plan, 'metric');
    const rec = plan.evaluations[0]![plan.recommended.offset]!;
    expect(v.tone).toBe('wait');
    expect(rec.worst).toBe(0);
    // 2.5 h drive: the last calm departure with 15 min spare leaves at 15:00.
    expect(rec.departMs).toBe(Date.UTC(2026, 10, 7, 15, 0));
    expect(v.headline).toBe(`Leave by ${clockLater(rec.departMs, nowMs)}`);
    expect(v.detail).toContain(`before ${clockLater(by, nowMs)}`);
  });
});
