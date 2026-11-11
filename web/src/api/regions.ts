import { config } from '../config/env';
import { getJson } from '../lib/http';
import { persisted } from '../lib/persisted';

/** Borders don't move: a month, keyed to about 100 m. */
const known = persisted<Region | null>('regions', 30 * 86_400_000, 600);

/** The state (admin level 4) and country at a point, from OpenStreetMap via Photon's reverse geocoder. */
export interface Region {
  state: string;
  country: string;
}

interface PhotonReverse {
  features: { properties: { state?: string; country?: string } }[];
}

export async function fetchRegion(lat: number, lng: number, signal?: AbortSignal): Promise<Region | null> {
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  const hit = known.get(key);
  if (hit) return hit.value;
  const params = new URLSearchParams({ lat: lat.toFixed(5), lon: lng.toFixed(5), limit: '1' });
  const data = await getJson<PhotonReverse>(`${config.placesBaseUrl}/reverse?${params}`, {
    service: 'Regions',
    signal,
    timeoutMs: 10_000,
    retries: 1,
  });
  const p = data.features[0]?.properties;
  const region = p?.country ? { state: p.state ?? '', country: p.country } : null;
  known.set(key, region);
  return region;
}
