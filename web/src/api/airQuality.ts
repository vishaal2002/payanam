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

/** Hourly AQI per point, keyed by unix hour (ms). Air-quality forecasts run about 5 days ahead. */
export async function fetchAirQuality(
  points: { lat: number; lng: number }[],
  signal?: AbortSignal,
): Promise<Map<number, number | null>[]> {
  const out: Map<number, number | null>[] = [];
  for (let i = 0; i < points.length; i += 80) {
    const batch = points.slice(i, i + 80);
    const params = new URLSearchParams({
      latitude: batch.map((p) => p.lat.toFixed(4)).join(','),
      longitude: batch.map((p) => p.lng.toFixed(4)).join(','),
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
    for (const loc of Array.isArray(data) ? data : [data]) {
      const m = new Map<number, number | null>();
      loc.hourly.time.forEach((t, j) => m.set(t * 1000, indianAqi(loc.hourly.pm2_5[j] ?? null, loc.hourly.pm10[j] ?? null)));
      out.push(m);
    }
  }
  return out;
}
