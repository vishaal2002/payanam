/**
 * Honest edges: does the road actually reach the places asked for? A routing engine snaps each end to
 * the nearest road it knows, so a trip to an island (Chennai to Colombo, Mumbai to Port Blair) comes
 * back as a confident route to the last stretch of coast. The gap between where you asked to go and
 * where the road ends says so.
 */
import { distance, type UnitSystem } from '../lib/format';
import { haversineKm, type Journey } from './journey';

interface LatLng {
  lat: number;
  lng: number;
}

export interface Reach {
  /** Both ends of the road are close enough to the places asked for. */
  ok: boolean;
  /** Straight-line km from the place asked to start at to where the road starts. */
  startGapKm: number;
  /** Straight-line km from where the road ends to the place asked for. */
  endGapKm: number;
  roadStart: LatLng;
  roadEnd: LatLng;
}

/** A road that ends this far from the place is never "there". */
export const REACH_MAX_GAP_KM = 25;
/** ...nor one that stops short by this share of the trip's straight line, once the gap is real. */
export const REACH_MAX_SHARE = 0.1;
/**
 * Gaps under this are normal: a city's or a park's centre sits a few km from where its roads are
 * routed to, which on a short trip is easily 10% of the distance.
 */
export const REACH_NORMAL_GAP_KM = 10;

const km = (a: LatLng, b: LatLng) => haversineKm([a.lng, a.lat], [b.lng, b.lat]);

function reaches(gapKm: number, straightKm: number): boolean {
  if (gapKm > REACH_MAX_GAP_KM) return false;
  return gapKm <= REACH_NORMAL_GAP_KM || gapKm <= straightKm * REACH_MAX_SHARE;
}

export function reachOf(requested: { from: LatLng; to: LatLng }, journey: Pick<Journey, 'path'>): Reach {
  const first = journey.path[0];
  const last = journey.path[journey.path.length - 1];
  const roadStart = first ? { lat: first[0], lng: first[1] } : requested.from;
  const roadEnd = last ? { lat: last[0], lng: last[1] } : requested.to;
  const straightKm = km(requested.from, requested.to);
  const startGapKm = km(requested.from, roadStart);
  const endGapKm = km(roadEnd, requested.to);
  return {
    ok: reaches(startGapKm, straightKm) && reaches(endGapKm, straightKm),
    startGapKm,
    endGapKm,
    roadStart,
    roadEnd,
  };
}

/**
 * "No road reaches Colombo. The road ends 54 km short, near Dhanushkodi." For the start (`side`
 * 'start'): "No road leaves Port Blair. The nearest road starts 1,190 km away, near Yangon."
 * `nearName` is a place name for the road's end (reverse geocoded), or null when there isn't one.
 */
export function reachSentence(
  placeName: string,
  gapKm: number,
  nearName: string | null,
  units: UnitSystem,
  side: 'start' | 'end' = 'end',
): string {
  const gap = distance(gapKm, units, 0);
  const near = nearName ? `, near ${nearName}` : '';
  return side === 'end'
    ? `No road reaches ${placeName}. The road ends ${gap} short${near}.`
    : `No road leaves ${placeName}. The nearest road starts ${gap} away${near}.`;
}
