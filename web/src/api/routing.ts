import { config, type RoutingProfile } from '../config/env';
import { ApiError, getJson } from '../lib/http';

export type LngLat = [lng: number, lat: number];

export interface RawRoute {
  distanceMeters: number;
  durationSeconds: number;
  /** Full-resolution path. */
  coordinates: LngLat[];
  /** Seconds to traverse each segment (coordinates.length - 1 entries), when the server gives them. */
  segmentDurations: number[] | null;
  /** Main roads, e.g. "I 80, US 30". */
  summary: string;
  /** Road reference (e.g. "NH48") starting at each km mark, in order. */
  roads: { startKm: number; ref: string }[];
}

interface OsrmRoute {
  distance: number;
  duration: number;
  geometry: { coordinates: LngLat[] };
  legs: { summary: string; annotation?: { duration?: number[] }; steps?: { distance: number; ref?: string; name?: string }[] }[];
}

interface OsrmResponse {
  code: string;
  message?: string;
  routes?: OsrmRoute[];
}

/** Road refs along the route (from step metadata), so checkpoints can say which highway they're on. */
function roadsOf(r: OsrmRoute): { startKm: number; ref: string }[] {
  const roads: { startKm: number; ref: string }[] = [];
  let km = 0;
  for (const step of r.legs.flatMap((l) => l.steps ?? [])) {
    const ref = step.ref?.split(';')[0]?.trim();
    if (ref && roads[roads.length - 1]?.ref !== ref) roads.push({ startKm: km, ref });
    if (!ref && step.distance > 2000 && roads[roads.length - 1]?.ref !== '') roads.push({ startKm: km, ref: '' });
    km += step.distance / 1000;
  }
  return roads;
}

export async function fetchRoutes(
  profile: RoutingProfile,
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  signal?: AbortSignal,
): Promise<RawRoute[]> {
  const coords = `${from.lng},${from.lat};${to.lng},${to.lat}`;
  const params = new URLSearchParams({
    alternatives: '3',
    overview: 'full',
    geometries: 'geojson',
    annotations: 'duration',
    // Leg summaries ("I 80, I 76") are only filled in when steps are requested.
    steps: 'true',
  });
  // OSRM servers expose every profile under the "driving" path segment.
  const url = `${config.routing[profile]}/route/v1/driving/${coords}?${params}`;
  const data = await getJson<OsrmResponse>(url, { service: 'Routing', signal, timeoutMs: 25_000 });

  if (data.code !== 'Ok' || !data.routes?.length) {
    const msg = data.code === 'NoRoute'
      ? 'No route connects these two places for this way of travelling.'
      : data.message ?? 'The routing service could not find a route.';
    throw new ApiError('Routing', 'client', msg);
  }

  return data.routes.map((r) => {
    const durations = r.legs.flatMap((leg) => leg.annotation?.duration ?? []);
    return {
      distanceMeters: r.distance,
      durationSeconds: r.duration,
      coordinates: r.geometry.coordinates,
      segmentDurations: durations.length === r.geometry.coordinates.length - 1 ? durations : null,
      roads: roadsOf(r),
      summary: [...new Set(r.legs.flatMap((l) => l.summary.split(/[,;]/)).map((s) => s.trim()).filter(Boolean))].join(', '),
    };
  });
}
