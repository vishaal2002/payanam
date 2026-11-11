import { config } from '../../config/env';
import { sunPosition } from '../../domain/sun';
import { getJson } from '../../lib/http';
import type { FetchContext, ForecastSource, LatLng, WeatherProvider } from '../types';

/**
 * Open-Meteo, or anything that speaks its API. The same adapter serves three deployments, chosen
 * by `VITE_FORECAST_BASE_URL`:
 *  - api.open-meteo.com: free, keyless, non-commercial only;
 *  - customer-api.open-meteo.com with `VITE_FORECAST_API_KEY`: the paid commercial plan;
 *  - a self-hosted Open-Meteo server (AGPL-3.0 code, CC BY 4.0 data synced from its open-data bucket).
 * That third option is what makes Payanam provider-independent without rewriting anything.
 */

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

function deployment(): { name: string; free: boolean } {
  const host = (() => {
    try {
      return new URL(config.forecastBaseUrl).host;
    } catch {
      return '';
    }
  })();
  if (host === 'api.open-meteo.com') return { name: 'Open-Meteo', free: true };
  if (host === 'customer-api.open-meteo.com') return { name: 'Open-Meteo', free: false };
  return { name: 'Open-Meteo (self-hosted)', free: false };
}

export const openMeteo: WeatherProvider = {
  id: 'open-meteo',
  name: deployment().name,
  maxDays: 16,
  cost: (points) => points.length,

  async fetch(points: LatLng[], ctx: FetchContext) {
    const batches: LatLng[][] = [];
    for (let i = 0; i < points.length; i += BATCH) batches.push(points.slice(i, i + BATCH));
    const { name } = deployment();

    // Sequential on purpose: parallel bursts trip the free tier's per-minute limit.
    for (const batch of batches) {
      const params = new URLSearchParams({
        latitude: batch.map((p) => p.lat.toFixed(4)).join(','),
        longitude: batch.map((p) => p.lng.toFixed(4)).join(','),
        hourly: HOURLY.join(','),
        // Local time per location: only the offset is used (for opening hours); times stay unix.
        timezone: 'auto',
        forecast_days: String(Math.min(16, Math.max(1, ctx.days))),
        timeformat: 'unixtime',
      });
      if (config.forecastApiKey) params.set('apikey', config.forecastApiKey);

      const data = await getJson<OpenMeteoLocation | OpenMeteoLocation[]>(`${config.forecastBaseUrl}/forecast?${params}`, {
        service: name,
        signal: ctx.signal,
        timeoutMs: 30_000,
        // The engine falls back to another provider; a long retry ladder here only delays that.
        retries: 1,
      });
      const fetchedMs = Date.now();
      const locations = Array.isArray(data) ? data : [data];
      locations.forEach((loc, i) => {
        const p = batch[i]!;
        const h = loc.hourly;
        const times = h.time;
        const at = (key: HourlyKey, j: number) => h[key][j] ?? 0;
        const source: ForecastSource = {
          provider: 'open-meteo',
          name,
          attribution: { text: 'Weather data by Open-Meteo.com (CC BY 4.0)', url: 'https://open-meteo.com/' },
          fetchedMs,
          // The best-match forecast blends several models with different run times; there's no single one to show.
          issuedMs: null,
          hourlyUntilMs: null,
          missing: [],
        };
        ctx.onPoint(p, {
          lat: p.lat,
          lng: p.lng,
          startMs: (times[0] ?? 0) * 1000,
          utcOffsetS: loc.utc_offset_seconds ?? 0,
          source,
          hours: times.map((_, j) => ({
            tempC: at('temperature_2m', j),
            feelsC: at('apparent_temperature', j),
            // Upper limb above the horizon, refraction included: the same rule as sunrise and sunset.
            isDay: sunPosition(times[j]! * 1000, p.lat, p.lng).altitudeDeg > -0.833,
            aqi: null,
            rainMm: at('rain', j) + at('showers', j),
            snowCm: at('snowfall', j),
            windKmh: at('wind_speed_10m', j),
            gustKmh: h.wind_gusts_10m[j] ?? null,
            visibilityM: h.visibility[j] ?? null,
            code: at('weather_code', j),
            cloudPct: h.cloud_cover[j] ?? null,
          })),
        });
      });
    }
  },
};

/** True when calls go to the free, non-commercial Open-Meteo API (shown in settings). */
export const openMeteoIsFreeTier = () => deployment().free;
