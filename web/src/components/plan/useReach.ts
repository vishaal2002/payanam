import { useEffect, useMemo, useState } from 'react';
import { config } from '../../config/env';
import type { Journey } from '../../domain/journey';
import { reachOf, reachSentence, type Reach } from '../../domain/reach';
import type { UnitSystem } from '../../lib/format';
import { getJson, isAbort } from '../../lib/http';
import { persisted } from '../../lib/persisted';
import type { TripRequest } from '../../lib/trip';

/** Coasts don't move: names are kept a month, to about 100 m. */
const names = persisted<string | null>('roadEndName', 30 * 86_400_000, 100);

interface PhotonReverse {
  features: { properties: { osm_key?: string; name?: string; city?: string; locality?: string; district?: string; county?: string; state?: string } }[];
}

/** The town or district nearest a point, from OpenStreetMap via Photon (one call, then cached). */
async function placeNear(lat: number, lng: number, signal: AbortSignal): Promise<string | null> {
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  const hit = names.get(key);
  if (hit) return hit.value;
  const params = new URLSearchParams({ lat: lat.toFixed(5), lon: lng.toFixed(5), limit: '1' });
  const data = await getJson<PhotonReverse>(`${config.placesBaseUrl}/reverse?${params}`, { service: 'Places', signal, timeoutMs: 10_000, retries: 1 });
  const p = data.features[0]?.properties;
  // A road or a building isn't a place to name; the settlement or district around it is.
  const name = p ? p.city ?? p.locality ?? p.district ?? (p.osm_key === 'place' ? p.name : undefined) ?? p.county ?? null : null;
  names.set(key, name);
  return name;
}

export interface ReachState {
  reach: Reach;
  /** "No road reaches Colombo. The road ends 54 km short, near Dhanushkodi." Null when the road gets there. */
  sentence: string | null;
  /** The sentence in two: "No road reaches Colombo" and the rest. */
  headline: string | null;
  rest: string | null;
  /** The town or district where the road ends (or starts), once looked up. */
  near: string | null;
}

/**
 * Does the selected road reach the places asked for? When it doesn't, say so and name where it
 * ends (a town or district looked up once, and the sentence works without it while it loads).
 */
export function useReach(trip: TripRequest | null, journey: Journey | null, units: UnitSystem): ReachState | null {
  const reach = useMemo(() => (trip && journey ? reachOf({ from: trip.from, to: trip.to }, journey) : null), [trip, journey]);
  const side = reach && !reach.ok ? (reach.endGapKm >= reach.startGapKm ? 'end' : 'start') : null;
  const at = side && reach ? (side === 'end' ? reach.roadEnd : reach.roadStart) : null;
  const key = at ? `${at.lat.toFixed(3)},${at.lng.toFixed(3)}` : '';
  const [named, setNamed] = useState<{ key: string; name: string | null }>({ key: '', name: null });

  useEffect(() => {
    if (!key) return;
    // The key is the point, to about 100 m: close enough to name the place.
    const [lat, lng] = key.split(',').map(Number) as [number, number];
    const ctrl = new AbortController();
    placeNear(lat, lng, ctrl.signal)
      .then((name) => setNamed({ key, name }))
      .catch((err) => {
        if (!isAbort(err)) setNamed({ key, name: null });
      });
    return () => ctrl.abort();
  }, [key]);

  if (!reach || !trip) return null;
  if (reach.ok || !side) return { reach, sentence: null, headline: null, rest: null, near: null };
  const near = named.key === key ? named.name : null;
  const sentence = side === 'end'
    ? reachSentence(trip.to.name, reach.endGapKm, near, units, 'end')
    : reachSentence(trip.from.name, reach.startGapKm, near, units, 'start');
  const headline = side === 'end' ? `No road reaches ${trip.to.name}` : `No road leaves ${trip.from.name}`;
  return { reach, sentence, headline, rest: sentence.slice(headline.length + 1).trim(), near };
}
