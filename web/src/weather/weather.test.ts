import { describe, expect, it } from 'vitest';
import { assess } from '../domain/risk';
import { MODES } from '../domain/modes';
import { ApiError } from '../lib/http';
import { createWeatherEngine } from './engine';
import { WeatherMonitor } from './monitor';
import { estimateUtcOffsetS, parseMetNorway, symbolToWmo, type MetResponse } from './providers/metNorway';
import type { LatLng, PointForecast, ProviderId, WeatherProvider } from './types';

const T0 = Date.parse('2026-11-11T06:00:00Z');
const iso = (h: number) => new Date(T0 + h * 3_600_000).toISOString();

/** Two hourly steps, then two 6-hourly steps, then a 12-hourly tail with no precipitation. */
const met: MetResponse = {
  properties: {
    meta: { updated_at: '2026-11-11T05:19:25Z' },
    timeseries: [
      { time: iso(0), data: { instant: { details: { air_temperature: 20, apparent_air_temperature: 21, wind_speed: 5 } }, next_1_hours: { summary: { symbol_code: 'rain' }, details: { precipitation_amount: 2 } }, next_6_hours: { details: { precipitation_amount: 9 } } } },
      { time: iso(1), data: { instant: { details: { air_temperature: 22, apparent_air_temperature: 23, wind_speed: 7 } }, next_1_hours: { summary: { symbol_code: 'heavyrainandthunder' }, details: { precipitation_amount: 6 } } } },
      { time: iso(2), data: { instant: { details: { air_temperature: 24, apparent_air_temperature: 25, wind_speed: 10 } }, next_6_hours: { summary: { symbol_code: 'snow' }, details: { precipitation_amount: 12 } } } },
      { time: iso(8), data: { instant: { details: { air_temperature: 12, apparent_air_temperature: 12, wind_speed: 4 } }, next_6_hours: { summary: { symbol_code: 'clearsky_night' }, details: { precipitation_amount: 0 } } } },
      { time: iso(14), data: { instant: { details: { air_temperature: 10, wind_speed: 2 } }, next_12_hours: { summary: { symbol_code: 'fair_day' } } } },
    ],
  },
};

describe('MET Norway adapter', () => {
  const f = parseMetNorway(met, { lat: 18.52, lng: 73.86 }, T0)!;

  it('keeps hourly steps as they are and spreads 6-hourly ones evenly', () => {
    expect(f.startMs).toBe(T0);
    expect(f.hours[0]!.rainMm).toBe(2);
    expect(f.hours[1]!.rainMm).toBe(6);
    // 12 mm over 6 h of snow: 2 cm an hour, no rain.
    expect(f.hours.slice(2, 8).map((h) => h.snowCm)).toEqual([2, 2, 2, 2, 2, 2]);
    expect(f.hours[2]!.rainMm).toBe(0);
    expect(f.source!.hourlyUntilMs).toBe(T0 + 2 * 3_600_000);
  });

  it('interpolates instant values between coarse steps', () => {
    // 24 °C at +2 h, 12 °C at +8 h: half-way at +5 h.
    expect(f.hours[5]!.tempC).toBeCloseTo(18);
    expect(f.hours[2]!.windKmh).toBeCloseTo(36);
  });

  it('stops where precipitation is no longer forecast instead of assuming it is dry', () => {
    expect(f.hours).toHaveLength(14);
  });

  it('reports gusts and visibility as unknown, not as zero', () => {
    expect(f.hours.every((h) => h.gustKmh === null && h.visibilityM === null)).toBe(true);
    expect(f.source!.missing).toEqual(expect.arrayContaining(['gusts', 'visibility']));
    expect(f.source!.issuedMs).toBe(Date.parse('2026-11-11T05:19:25Z'));
  });

  it('maps thunder symbols onto the WMO thunder code the risk model reads', () => {
    expect(f.hours[1]!.code).toBe(95);
    expect(symbolToWmo('lightrainshowers_day')).toBe(80);
    expect(symbolToWmo('fog')).toBe(45);
  });

  it('uses India Standard Time across India', () => {
    expect(estimateUtcOffsetS(28.6, 77.2)).toBe(19_800);
    expect(estimateUtcOffsetS(51.5, -0.1)).toBe(0);
  });

  it('without gusts, wind risk uses sustained wind only', () => {
    const calm = { tempC: 15, feelsC: 15, isDay: true, aqi: null, rainMm: 0, snowCm: 0, windKmh: 10, gustKmh: null, visibilityM: null, code: 0, cloudPct: null };
    expect(assess(calm, MODES.bike.thresholds).levels.wind).toBe(0);
  });
});

const forecast = (p: LatLng, provider: ProviderId): PointForecast => ({
  lat: p.lat,
  lng: p.lng,
  startMs: T0,
  utcOffsetS: 0,
  hours: [],
  source: { provider, name: provider, attribution: { text: '', url: '' }, fetchedMs: T0, issuedMs: null, hourlyUntilMs: null, missing: [] },
});

function fake(id: ProviderId, behaviour: 'ok' | 'rate_limited' | 'half'): WeatherProvider & { calls: LatLng[][] } {
  const calls: LatLng[][] = [];
  return {
    id,
    name: id,
    maxDays: 9,
    calls,
    cost: (pts) => pts.length,
    async fetch(points, ctx) {
      calls.push(points);
      if (behaviour === 'rate_limited') throw new ApiError(id, 'rate_limited', `${id}: too many requests`, 429);
      const take = behaviour === 'half' ? points.slice(0, Math.ceil(points.length / 2)) : points;
      for (const p of take) ctx.onPoint(p, forecast(p, id));
      if (behaviour === 'half') throw new ApiError(id, 'server', `${id}: went away`, 503);
    },
  };
}

const pts: LatLng[] = [
  { lat: 18.5, lng: 73.8 },
  { lat: 18.6, lng: 73.9 },
  { lat: 18.7, lng: 74.0 },
  { lat: 18.8, lng: 74.1 },
];

describe('weather engine', () => {
  it('falls back to the next provider when the first is rate limited, and rests the first', async () => {
    const a = fake('open-meteo', 'rate_limited');
    const b = fake('met-norway', 'ok');
    const monitor = new WeatherMonitor({}, () => T0, false);
    const engine = createWeatherEngine({ providers: [a, b], monitor, now: () => T0 });
    const out = await engine.forecasts(pts, 3);
    expect(out.map((f) => f.source!.provider)).toEqual(['met-norway', 'met-norway', 'met-norway', 'met-norway']);
    expect(monitor.get('open-meteo').restingUntil).toBeGreaterThan(T0);
    // While it rests, the first provider isn't even asked.
    engine.clear();
    await engine.forecasts(pts, 3);
    expect(a.calls).toHaveLength(1);
  });

  it('keeps what a failing provider delivered and asks the next only for the rest', async () => {
    const a = fake('open-meteo', 'half');
    const b = fake('met-norway', 'ok');
    const engine = createWeatherEngine({ providers: [a, b], monitor: new WeatherMonitor({}, () => T0, false), now: () => T0 });
    const out = await engine.forecasts(pts, 3);
    expect(out.map((f) => f.source!.provider)).toEqual(['open-meteo', 'open-meteo', 'met-norway', 'met-norway']);
    expect(b.calls[0]).toHaveLength(2);
  });

  it('serves repeat and overlapping requests from the cache, and dedupes concurrent ones', async () => {
    const a = fake('open-meteo', 'ok');
    const engine = createWeatherEngine({ providers: [a], monitor: new WeatherMonitor({}, () => T0, false), now: () => T0 });
    await Promise.all([engine.forecasts(pts, 3), engine.forecasts(pts.slice(1), 3)]);
    await engine.forecasts(pts, 3);
    expect(a.calls.flat()).toHaveLength(4);
  });

  it('reads a fresh cell from the shelf and writes what it fetched, and a refresh drops both', async () => {
    const stored = new Map<string, { value: PointForecast; days: number; expiresMs: number }>();
    const shelf = {
      async read(keys: string[]) {
        const out = new Map<string, { value: PointForecast; days: number; expiresMs: number }>();
        for (const k of keys) {
          const e = stored.get(k);
          if (e) out.set(k, e);
        }
        return out;
      },
      write(entries: Record<string, { value: PointForecast; days: number; expiresMs: number }>) {
        for (const [k, e] of Object.entries(entries)) stored.set(k, e);
      },
      clear() {
        stored.clear();
      },
    };
    const first = fake('open-meteo', 'ok');
    const engine = createWeatherEngine({ providers: [first], monitor: new WeatherMonitor({}, () => T0, false), now: () => T0, shelf });
    await engine.forecasts(pts, 3);
    expect(stored.size).toBe(pts.length);
    const second = fake('open-meteo', 'ok');
    const again = createWeatherEngine({ providers: [second], monitor: new WeatherMonitor({}, () => T0, false), now: () => T0, shelf });
    const out = await again.forecasts(pts, 3);
    expect(second.calls).toHaveLength(0);
    expect(out).toHaveLength(pts.length);
    again.clear();
    expect(stored.size).toBe(0);
    await again.forecasts(pts, 3);
    expect(second.calls.flat()).toHaveLength(pts.length);
  });

  it('fails with every reason when no provider can answer, rather than inventing a forecast', async () => {
    const engine = createWeatherEngine({
      providers: [fake('open-meteo', 'rate_limited'), fake('met-norway', 'rate_limited')],
      monitor: new WeatherMonitor({}, () => T0, false),
      now: () => T0,
    });
    await expect(engine.forecasts(pts, 3)).rejects.toThrow(/open-meteo: too many requests.*met-norway: too many requests/);
  });

  it('skips a provider whose budget a request would cross', async () => {
    const a = fake('open-meteo', 'ok');
    const b = fake('met-norway', 'ok');
    const monitor = new WeatherMonitor({ 'open-meteo': { perMinute: 3, perHour: 100, perDay: 100 } }, () => T0, false);
    const engine = createWeatherEngine({ providers: [a, b], monitor, now: () => T0 });
    const out = await engine.forecasts(pts, 3);
    expect(a.calls).toHaveLength(0);
    expect(out[0]!.source!.provider).toBe('met-norway');
  });

  it('rolls usage over at midnight', () => {
    let now = T0;
    const monitor = new WeatherMonitor({ 'open-meteo': { perMinute: 1000, perHour: 1000, perDay: 5 } }, () => now, false);
    monitor.spend('open-meteo', 5);
    expect(monitor.blocked('open-meteo', 1)).toBe('daily budget used');
    now += 26 * 3_600_000;
    expect(monitor.blocked('open-meteo', 1)).toBeNull();
  });
});
