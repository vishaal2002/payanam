import { config } from '../config/env';
import { sunPosition } from '../domain/sun';
import { getJson } from '../lib/http';

/** One forecast hour at one place, in metric units. */
export interface HourConditions {
  tempC: number;
  /** Apparent ("feels like") temperature, °C: heat and humidity together. */
  feelsC: number;
  /** Sun above the horizon at this place and hour. */
  isDay: boolean;
  /** Indian National AQI (estimated from hourly PM2.5/PM10). Null where no air-quality forecast. */
  aqi: number | null;
  /** Liquid rain incl. convective showers, mm in the hour. */
  rainMm: number;
  /** Snowfall, cm in the hour. */
  snowCm: number;
  windKmh: number;
  gustKmh: number;
  /** Metres. Null where the model does not report it. */
  visibilityM: number | null;
  /** WMO weather code. */
  code: number;
  /** Total cloud cover, %. Null where the model does not report it. */
  cloudPct: number | null;
}

export interface PointForecast {
  lat: number;
  lng: number;
  /** Hour 0 of `hours`, in epoch milliseconds (UTC). */
  startMs: number;
  /** The place's offset from UTC, s: its local clock, for opening hours. */
  utcOffsetS: number;
  hours: HourConditions[];
}

/**
 * Ten variables exactly: Open-Meteo bills a request with more than ten as more than one call per
 * location. Day and night aren't requested; they come from the sun's position (domain/sun.ts).
 */
const HOURLY = [
  'temperature_2m',
  'apparent_temperature',
  'rain',
  'showers',
  'snowfall',
  'wind_speed_10m',
  'wind_gusts_10m',
  'visibility',
  'weather_code',
  'cloud_cover',
] as const;

type HourlyKey = (typeof HOURLY)[number];

interface OpenMeteoLocation {
  latitude: number;
  longitude: number;
  utc_offset_seconds?: number;
  /** `time` is unix seconds because we request `timeformat=unixtime`. */
  hourly: { time: number[] } & Record<HourlyKey, (number | null)[]>;
}

/** Open-Meteo bills each location as a request, so batch them and keep batches modest. */
const BATCH = 80;

/**
 * Forecasts by point for half an hour. Open-Meteo's free tier is metered per location per hour and per
 * connection, so re-planning the same road (another mode, an edit, a retry) shouldn't pay twice.
 */
const CACHE_MS = 30 * 60_000;
const cache = new Map<string, { at: number; days: number; value: PointForecast }>();
const keyOf = (p: { lat: number; lng: number }) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;

export async function fetchForecasts(
  points: { lat: number; lng: number }[],
  days: number,
  signal?: AbortSignal,
): Promise<PointForecast[]> {
  const now = Date.now();
  const missing = points.filter((p) => {
    const hit = cache.get(keyOf(p));
    return !hit || now - hit.at > CACHE_MS || hit.days < days;
  });
  const batches: { lat: number; lng: number }[][] = [];
  for (let i = 0; i < missing.length; i += BATCH) batches.push(missing.slice(i, i + BATCH));

  const results: PointForecast[] = [];
  // Sequential on purpose: parallel bursts trip the free tier's per-minute limit.
  for (const batch of batches) {
    const params = new URLSearchParams({
      latitude: batch.map((p) => p.lat.toFixed(4)).join(','),
      longitude: batch.map((p) => p.lng.toFixed(4)).join(','),
      hourly: HOURLY.join(','),
      // Local time per location: only the offset is used (for opening hours); times stay unix.
      timezone: 'auto',
      forecast_days: String(Math.min(16, Math.max(1, days))),
      timeformat: 'unixtime',
    });
    if (config.forecastApiKey) params.set('apikey', config.forecastApiKey);

    const data = await getJson<OpenMeteoLocation | OpenMeteoLocation[]>(
      `${config.forecastBaseUrl}/forecast?${params}`,
      { service: 'Forecast', signal, timeoutMs: 30_000 },
    );
    const locations = Array.isArray(data) ? data : [data];
    locations.forEach((loc, i) => {
      const h = loc.hourly;
      const times = h.time;
      const at = (key: HourlyKey, j: number) => h[key][j] ?? 0;
      results.push({
        lat: batch[i]!.lat,
        lng: batch[i]!.lng,
        startMs: (times[0] ?? 0) * 1000,
        utcOffsetS: loc.utc_offset_seconds ?? 0,
        hours: times.map((_, j) => ({
          tempC: at('temperature_2m', j),
          feelsC: at('apparent_temperature', j),
          // Upper limb above the horizon, refraction included: the same rule as sunrise and sunset.
          isDay: sunPosition(times[j]! * 1000, batch[i]!.lat, batch[i]!.lng).altitudeDeg > -0.833,
          aqi: null,
          rainMm: at('rain', j) + at('showers', j),
          snowCm: at('snowfall', j),
          windKmh: at('wind_speed_10m', j),
          gustKmh: at('wind_gusts_10m', j),
          visibilityM: h.visibility[j] ?? null,
          code: at('weather_code', j),
          cloudPct: h.cloud_cover[j] ?? null,
        })),
      });
    });
  }
  for (const f of results) cache.set(keyOf(f), { at: now, days, value: f });
  return points.map((p) => cache.get(keyOf(p))!.value);
}
