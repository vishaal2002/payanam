import { config } from '../config/env';
import { getJson } from '../lib/http';
import { viaOpenMeteo } from '../weather';

export interface WindSample {
  /** km/h */
  speed: number;
  /** Meteorological direction the wind blows FROM, degrees. */
  direction: number;
}

interface CurrentWind {
  current: { wind_speed_10m: number | null; wind_direction_10m: number | null };
}

/** Wind right now at each point, in one batched request. */
export async function fetchCurrentWind(
  points: { lat: number; lng: number }[],
  signal?: AbortSignal,
): Promise<WindSample[]> {
  const wrap = (lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180;
  const params = new URLSearchParams({
    latitude: points.map((p) => p.lat.toFixed(2)).join(','),
    longitude: points.map((p) => wrap(p.lng).toFixed(2)).join(','),
    current: 'wind_speed_10m,wind_direction_10m',
  });
  if (config.forecastApiKey) params.set('apikey', config.forecastApiKey);
  const data = await viaOpenMeteo(points.length, () =>
    getJson<CurrentWind | CurrentWind[]>(`${config.forecastBaseUrl}/forecast?${params}`, {
      service: 'Wind',
      signal,
      timeoutMs: 15_000,
      retries: 1,
    }),
  );
  return (Array.isArray(data) ? data : [data]).map((d) => ({
    speed: d.current.wind_speed_10m ?? 0,
    direction: d.current.wind_direction_10m ?? 0,
  }));
}
