import { config } from '../config/env';
import { getJson } from '../lib/http';
import { persisted } from '../lib/persisted';
import { currentPlaceName, placeWeight } from '../lib/placeNames';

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
    /** What kind of place: "city", "town", "village", "hamlet"... */
    osm_value?: string;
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

const placeCache = persisted<Place[]>('places', 7 * 24 * 3_600_000, 80);

export async function searchPlaces(
  query: string,
  opts: { signal?: AbortSignal; near?: { lat: number; lng: number } } = {},
): Promise<Place[]> {
  // People still say "Mangalore"; the map knows it as Mangaluru.
  const q = currentPlaceName(query);
  if (q.length < 2) return [];
  const near = opts.near ? `${opts.near.lat.toFixed(1)},${opts.near.lng.toFixed(1)}` : '';
  const key = `${q.toLowerCase()}|${near}`;
  const hit = placeCache.get(key);
  if (hit) return hit.value;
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
  const places = [...data.features]
    .sort((a, b) => placeWeight(a.properties.osm_value) - placeWeight(b.properties.osm_value))
    .map(toPlace)
    .filter((p): p is Place => p !== null)
    .filter((p) => {
      const id = `${p.name}|${p.detail}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  if (places.length) placeCache.set(key, places);
  return places;
}

export function formatPlace(p: Pick<Place, 'name' | 'detail'>): string {
  return p.detail ? `${p.name}, ${p.detail.split(', ')[0]}` : p.name;
}
