import { config } from '../config/env';
import { getJson } from '../lib/http';

export interface Place {
  /** Stable key for lists. */
  id: string;
  name: string;
  /** "Denver, Colorado, United States" — the context line under the name. */
  detail: string;
  lat: number;
  lng: number;
}

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    osm_type?: string;
    osm_id?: number;
    name?: string;
    street?: string;
    housenumber?: string;
    city?: string;
    district?: string;
    county?: string;
    state?: string;
    country?: string;
  };
}

interface PhotonResponse {
  features: PhotonFeature[];
}

function toPlace(f: PhotonFeature): Place | null {
  const p = f.properties;
  const [lng, lat] = f.geometry.coordinates;
  const street = p.street ? [p.housenumber, p.street].filter(Boolean).join(' ') : undefined;
  const name = p.name ?? street ?? p.city;
  if (!name) return null;
  const detail = [p.name ? street : undefined, p.city ?? p.district ?? p.county, p.state, p.country]
    .filter((part): part is string => Boolean(part) && part !== name)
    .filter((part, i, all) => all.indexOf(part) === i)
    .join(', ');
  return { id: `${p.osm_type ?? 'x'}${p.osm_id ?? `${lat},${lng}`}`, name, detail, lat, lng };
}

export async function searchPlaces(
  query: string,
  opts: { signal?: AbortSignal; near?: { lat: number; lng: number } } = {},
): Promise<Place[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const params = new URLSearchParams({ q, limit: '6', lang: 'en' });
  if (opts.near) {
    params.set('lat', String(opts.near.lat));
    params.set('lon', String(opts.near.lng));
  }
  const data = await getJson<PhotonResponse>(`${config.placesBaseUrl}/api/?${params}`, {
    service: 'Place search',
    signal: opts.signal,
    timeoutMs: 8_000,
    retries: 1,
  });
  const seen = new Set<string>();
  return data.features
    .map(toPlace)
    .filter((p): p is Place => p !== null)
    .filter((p) => {
      const key = `${p.name}|${p.detail}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function formatPlace(p: Pick<Place, 'name' | 'detail'>): string {
  return p.detail ? `${p.name}, ${p.detail.split(', ')[0]}` : p.name;
}
