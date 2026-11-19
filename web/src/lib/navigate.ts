/**
 * Handing the trip to a navigation app. Payanam decides when to leave and which way; turn-by-turn
 * and live traffic belong to the app on the dash. These are the apps' public URL formats: no key,
 * nothing is sent to Payanam.
 */
import type { ModeId } from '../domain/modes';

interface Point {
  lat: number;
  lng: number;
}

export interface NavTrip {
  from: Point;
  to: Point;
  /** The traveller's own stops on the way, in order. */
  via?: readonly Point[];
  mode: ModeId;
  /**
   * A point on the chosen road, when it isn't the router's first pick, so the app follows the same
   * way rather than its own favourite. Only used while there's room among the stops.
   */
  steer?: Point | null;
}

/** Google Maps takes up to 3 stops on phones. */
const MAX_STOPS = 3;

const ll = (p: Point) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;

const GOOGLE_MODE: Record<ModeId, string> = {
  car: 'driving',
  truck: 'driving',
  motorcycle: 'driving',
  bike: 'bicycling',
  walk: 'walking',
};

export function googleMapsUrl(t: NavTrip): string {
  const stops = [...(t.via ?? [])].slice(0, MAX_STOPS);
  if (t.steer && stops.length < MAX_STOPS) stops.push(t.steer);
  const params = new URLSearchParams({ api: '1', origin: ll(t.from), destination: ll(t.to), travelmode: GOOGLE_MODE[t.mode] });
  if (stops.length) params.set('waypoints', stops.map(ll).join('|'));
  return `https://www.google.com/maps/dir/?${params}`;
}

/** Apple Maps routes between two points only, so stops on the way are left to the traveller. */
export function appleMapsUrl(t: NavTrip): string {
  const params = new URLSearchParams({ saddr: ll(t.from), daddr: ll(t.to), dirflg: t.mode === 'walk' ? 'w' : 'd' });
  return `https://maps.apple.com/?${params}`;
}

/** iPhone, iPad and Mac, where Apple Maps is the built-in app. */
export function prefersAppleMaps(ua: string = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean {
  return /iPhone|iPad|iPod|Macintosh/.test(ua);
}

/** The point halfway along a path ([lat, lng]), to steer an app onto the same road. */
export function midpoint(path: readonly (readonly [number, number])[]): Point | null {
  if (path.length < 3) return null;
  const p = path[Math.floor(path.length / 2)]!;
  return { lat: p[0], lng: p[1] };
}
