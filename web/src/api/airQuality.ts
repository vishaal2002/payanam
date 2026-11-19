import { config } from '../config/env';
import { getJson } from '../lib/http';
import { viaOpenMeteo } from '../weather';

/** Indian National AQI sub-index breakpoints: concentration (µg/m³) to index. */
const PM25: [number, number, number, number][] = [
  [0, 30, 0, 50],
  [30, 60, 50, 100],
  [60, 90, 100, 200],
  [90, 120, 200, 300],
  [120, 250, 300, 400],
  [250, 380, 400, 500],
];
const PM10: [number, number, number, number][] = [
  [0, 50, 0, 50],
  [50, 100, 50, 100],
  [100, 250, 100, 200],
  [250, 350, 200, 300],
  [350, 430, 300, 400],
  [430, 510, 400, 500],
];

function subIndex(c: number, table: [number, number, number, number][]): number {
  for (const [clo, chi, ilo, ihi] of table) {
    if (c <= chi) return ilo + ((Math.max(c, clo) - clo) * (ihi - ilo)) / (chi - clo);
  }
  return 500;
}

/**
 * Indian National AQI from PM2.5 and PM10. The official index uses 24-hour averages; this applies
 * the same breakpoints to hourly forecasts, so it is labelled an estimate in the UI.
 */
export function indianAqi(pm25: number | null, pm10: number | null): number | null {
  const parts = [pm25 === null ? null : subIndex(pm25, PM25), pm10 === null ? null : subIndex(pm10, PM10)].filter(
    (v): v is number => v !== null,
  );
  return parts.length ? Math.round(Math.max(...parts)) : null;
}

export const AQI_BANDS = ['Good', 'Satisfactory', 'Moderate', 'Poor', 'Very poor', 'Severe'] as const;
export function aqiBand(aqi: number): (typeof AQI_BANDS)[number] {
  if (aqi <= 50) return 'Good';
  if (aqi <= 100) return 'Satisfactory';
  if (aqi <= 200) return 'Moderate';
  if (aqi <= 300) return 'Poor';
  if (aqi <= 400) return 'Very poor';
  return 'Severe';
}

interface AqLocation {
  hourly: { time: number[]; pm2_5: (number | null)[]; pm10: (number | null)[] };
}

type HourlyAqi = Map<number, number | null>;

/**
 * Over India the air-quality forecast comes from CAMS global, a model about 0.4° (roughly 45 km)
 * across. Asking for it at the weather grid bought the same cell several times, one metered call
 * each, so points share a 0.4° cell here.
 */
const AQ_GRID_DEG = 0.4;
/** CAMS runs twice a day; an hour-old copy is as good as a new one. */
const AQ_TTL_MS = 60 * 60_000;
const cells = new Map<string, { value: HourlyAqi; expiresMs: number }>();

const snap = (v: number) => Math.round(v / AQ_GRID_DEG) * AQ_GRID_DEG;
const cellOf = (p: { lat: number; lng: number }) => ({ lat: snap(p.lat), lng: snap(p.lng) });
const keyOf = (p: { lat: number; lng: number }) => `${p.lat.toFixed(2)},${p.lng.toFixed(2)}`;

/** Hourly AQI per point, keyed by unix hour (ms). Air-quality forecasts run about 5 days ahead. */
export async function fetchAirQuality(
  points: { lat: number; lng: number }[],
  signal?: AbortSignal,
): Promise<HourlyAqi[]> {
  const now = Date.now();
  const keys = points.map((p) => keyOf(cellOf(p)));
  const missing = new Map<string, { lat: number; lng: number }>();
  points.forEach((p, i) => {
    const k = keys[i]!;
    if ((cells.get(k)?.expiresMs ?? 0) <= now) missing.set(k, cellOf(p));
  });

  const todo = [...missing.entries()];
  for (let i = 0; i < todo.length; i += 80) {
    const batch = todo.slice(i, i + 80);
    const params = new URLSearchParams({
      latitude: batch.map(([, p]) => p.lat.toFixed(2)).join(','),
      longitude: batch.map(([, p]) => p.lng.toFixed(2)).join(','),
      hourly: 'pm2_5,pm10',
      timezone: 'GMT',
      timeformat: 'unixtime',
      forecast_days: '5',
    });
    const data = await viaOpenMeteo(batch.length, () => getJson<AqLocation | AqLocation[]>(`${config.airQualityBaseUrl}/air-quality?${params}`, {
      service: 'Air quality',
      signal,
      timeoutMs: 25_000,
    }));
    const expiresMs = Date.now() + AQ_TTL_MS;
    (Array.isArray(data) ? data : [data]).forEach((loc, j) => {
      const m: HourlyAqi = new Map();
      loc.hourly.time.forEach((t, h) => m.set(t * 1000, indianAqi(loc.hourly.pm2_5[h] ?? null, loc.hourly.pm10[h] ?? null)));
      cells.set(batch[j]![0], { value: m, expiresMs });
    });
  }
  return keys.map((k) => cells.get(k)?.value ?? new Map());
}
