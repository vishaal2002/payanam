import { config } from '../../config/env';
import { sunPosition } from '../../domain/sun';
import { getJson } from '../../lib/http';
import type { FetchContext, ForecastSource, HourConditions, LatLng, MissingField, PointForecast, WeatherProvider } from '../types';

/**
 * MET Norway's Locationforecast 2.0: free for any use including commercial, under CC BY 4.0 and
 * NLOD, with attribution. Global (ECMWF-based outside the Nordics), hourly for roughly the first
 * 2.5 days, then 6-hourly to about 9 days. One point per request, so it's the fallback, not the
 * primary.
 *
 * Browser calls are plain GETs identified by their Origin header (no custom headers, which MET
 * would refuse), and MET logs the caller's IP. MET calls a proxy that adds a User-Agent the only
 * fully supported setup: see docs/WEATHER.md before relying on it at scale.
 *
 * Limits of the data, stated rather than papered over:
 *  - gusts only exist in the Nordic area: elsewhere they are null and wind rules use sustained speed;
 *  - no visibility: the fog fraction is not a distance, so visibility stays null;
 *  - precipitation is one amount: rain and snow are split by MET's own weather symbol;
 *  - no time zone: the local clock (used for opening hours) is estimated.
 */

interface MetDetails {
  air_temperature?: number;
  apparent_air_temperature?: number;
  wind_speed?: number;
  wind_speed_of_gust?: number;
  cloud_area_fraction?: number;
  fog_area_fraction?: number;
}

interface MetPeriod {
  summary?: { symbol_code?: string };
  details?: { precipitation_amount?: number };
}

interface MetStep {
  time: string;
  data: { instant: { details: MetDetails }; next_1_hours?: MetPeriod; next_6_hours?: MetPeriod; next_12_hours?: MetPeriod };
}

export interface MetResponse {
  properties: { meta: { updated_at: string }; timeseries: MetStep[] };
}

const HOUR = 3_600_000;
const CONCURRENCY = 4;

/** MET weather symbols onto WMO codes (only thunder changes risk; the rest keep the record honest). */
export function symbolToWmo(symbol: string): number {
  const s = symbol.replace(/_(day|night|polartwilight)$/, '');
  if (s.includes('thunder')) return 95;
  if (s.includes('snow')) return s.includes('heavy') ? 75 : s.includes('light') ? 71 : 73;
  if (s.includes('sleet')) return 68;
  if (s.includes('showers')) return s.includes('heavy') ? 82 : 80;
  if (s.includes('rain')) return s.includes('heavy') ? 65 : s.includes('light') ? 61 : 63;
  if (s === 'fog') return 45;
  if (s === 'cloudy') return 3;
  if (s === 'partlycloudy') return 2;
  if (s === 'fair') return 1;
  return 0;
}

/** The local clock where MET gives none: India's single zone, else the nearest whole hour by longitude. */
export function estimateUtcOffsetS(lat: number, lng: number): number {
  if (lat >= 6 && lat <= 37.5 && lng >= 68 && lng <= 97.5) return 19_800;
  return Math.round(lng / 15) * 3600 || 0; // never -0 just west of Greenwich
}

const lerp = (a: number | undefined, b: number | undefined, t: number) =>
  a === undefined ? undefined : b === undefined ? a : a + (b - a) * t;

/** Turn one Locationforecast response into hourly conditions. Pure, so it's tested directly. */
export function parseMetNorway(json: MetResponse, at: LatLng, fetchedMs: number): PointForecast | null {
  const steps = json.properties.timeseries;
  if (!steps.length) return null;
  const hours: HourConditions[] = [];
  let startMs = 0;
  let hourlyUntilMs: number | null = null;
  let anyGust = false;
  let anyFeels = true;

  for (let i = 0; i < steps.length; i++) {
    const a = steps[i]!;
    const b = steps[i + 1];
    const aMs = Date.parse(a.time);
    const gap = b ? Math.round((Date.parse(b.time) - aMs) / HOUR) : 1;
    // Precipitation is what the risk model can't do without: stop where it is no longer forecast.
    const period = gap <= 1 ? (a.data.next_1_hours ?? a.data.next_6_hours) : a.data.next_6_hours;
    const amount = period?.details?.precipitation_amount;
    if (amount === undefined || !period) break;
    const span = period === a.data.next_1_hours ? 1 : 6;
    if (span > 1 && hourlyUntilMs === null) hourlyUntilMs = aMs;
    if (!hours.length) startMs = aMs;

    const symbol = period.summary?.symbol_code ?? 'cloudy';
    const code = symbolToWmo(symbol);
    const perHour = amount / span;
    const steps6 = Math.min(gap, span);
    for (let h = 0; h < steps6; h++) {
      const t = steps6 > 1 ? h / gap : 0;
      const ai = a.data.instant.details;
      const bi = b?.data.instant.details ?? {};
      const tempC = lerp(ai.air_temperature, bi.air_temperature, t) ?? 0;
      const feels = lerp(ai.apparent_air_temperature, bi.apparent_air_temperature, t);
      if (feels === undefined) anyFeels = false;
      const gust = lerp(ai.wind_speed_of_gust, bi.wind_speed_of_gust, t);
      if (gust !== undefined) anyGust = true;
      const ms = aMs + h * HOUR;
      // MET's symbol says what's falling: snow and sleet carry it (1 mm of water ≈ 1 cm of snow).
      const snowShare = code >= 71 && code <= 77 ? 1 : code === 68 ? 0.5 : 0;
      hours.push({
        tempC,
        feelsC: feels ?? tempC,
        isDay: sunPosition(ms, at.lat, at.lng).altitudeDeg > -0.833,
        aqi: null,
        rainMm: perHour * (1 - snowShare),
        snowCm: perHour * snowShare,
        windKmh: (lerp(ai.wind_speed, bi.wind_speed, t) ?? 0) * 3.6,
        gustKmh: gust === undefined ? null : gust * 3.6,
        visibilityM: null,
        code,
        cloudPct: lerp(ai.cloud_area_fraction, bi.cloud_area_fraction, t) ?? null,
      });
    }
    // A step wider than its period (the 12-hourly tail) would leave a hole: the series ends here.
    if (gap > span) break;
  }
  if (!hours.length) return null;

  const missing: MissingField[] = ['visibility', 'rain-snow split', 'time zone'];
  if (!anyGust) missing.unshift('gusts');
  if (!anyFeels) missing.push('feels-like');
  const source: ForecastSource = {
    provider: 'met-norway',
    name: 'MET Norway',
    attribution: { text: 'Weather data from MET Norway (CC BY 4.0)', url: 'https://api.met.no/' },
    fetchedMs,
    issuedMs: Date.parse(json.properties.meta.updated_at) || null,
    hourlyUntilMs,
    missing: [...new Set(missing)],
  };
  return { lat: at.lat, lng: at.lng, startMs, utcOffsetS: estimateUtcOffsetS(at.lat, at.lng), hours, source };
}

export const metNorway: WeatherProvider = {
  id: 'met-norway',
  name: 'MET Norway',
  maxDays: 9,
  cost: (points) => points.length,

  async fetch(points: LatLng[], ctx: FetchContext) {
    let next = 0;
    // A few at a time: MET's limit is 20 requests a second per application, and this is one browser.
    const worker = async () => {
      while (next < points.length) {
        const p = points[next++]!;
        // MET asks for no more than four decimals; three keeps nearby requests on the same cached cell.
        const url = `${config.metNorwayBaseUrl}/locationforecast/2.0/complete?lat=${p.lat.toFixed(3)}&lon=${p.lng.toFixed(3)}`;
        const json = await getJson<MetResponse>(url, { service: 'MET Norway', signal: ctx.signal, timeoutMs: 20_000, retries: 1 });
        const f = parseMetNorway(json, p, Date.now());
        if (f) ctx.onPoint(p, f);
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, points.length) }, worker));
  },
};
