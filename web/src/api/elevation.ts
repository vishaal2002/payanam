import { config } from '../config/env';
import { getJson } from '../lib/http';

/** Ground elevation (m) for each point, 100 per request. */
export async function fetchElevations(points: { lat: number; lng: number }[], signal?: AbortSignal): Promise<number[]> {
  const out: number[] = [];
  for (let i = 0; i < points.length; i += 100) {
    const batch = points.slice(i, i + 100);
    const params = new URLSearchParams({
      latitude: batch.map((p) => p.lat.toFixed(4)).join(','),
      longitude: batch.map((p) => p.lng.toFixed(4)).join(','),
    });
    const data = await getJson<{ elevation: number[] }>(`${config.forecastBaseUrl}/elevation?${params}`, {
      service: 'Elevation',
      signal,
      timeoutMs: 15_000,
    });
    out.push(...data.elevation);
  }
  return out;
}
