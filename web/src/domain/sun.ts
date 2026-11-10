/**
 * Where the sun is, computed locally (no API): the low-precision solar position used by SunCalc and
 * NOAA, good to a fraction of a degree, which is far finer than a road's heading needs.
 */

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
const J1970 = 2440588;
const J2000 = 2451545;
const OBLIQUITY = 23.4397 * RAD;

export interface SunPosition {
  /** Degrees above the horizon (negative below). */
  altitudeDeg: number;
  /** Compass bearing of the sun, degrees clockwise from north. */
  azimuthDeg: number;
}

export function sunPosition(ms: number, lat: number, lng: number): SunPosition {
  const d = ms / DAY_MS - 0.5 + J1970 - J2000;
  const m = (357.5291 + 0.98560028 * d) * RAD;
  const c = (1.9148 * Math.sin(m) + 0.02 * Math.sin(2 * m) + 0.0003 * Math.sin(3 * m)) * RAD;
  const l = m + c + 102.9372 * RAD + Math.PI;
  const dec = Math.asin(Math.sin(OBLIQUITY) * Math.sin(l));
  const ra = Math.atan2(Math.sin(l) * Math.cos(OBLIQUITY), Math.cos(l));
  const h = (280.16 + 360.9856235 * d) * RAD + lng * RAD - ra;
  const phi = lat * RAD;
  const altitude = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(h));
  // Measured from south towards west; shift to a compass bearing from north.
  const az = Math.atan2(Math.sin(h), Math.cos(h) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
  return { altitudeDeg: altitude / RAD, azimuthDeg: (az / RAD + 180 + 360) % 360 };
}

/** Smallest angle between two compass bearings, 0-180. */
export function bearingGap(a: number, b: number): number {
  const d = Math.abs(((a - b) % 360) + 360) % 360;
  return d > 180 ? 360 - d : d;
}

/** Below this the sun clears most visors and windscreen bands. */
const GLARE_MAX_ALT = 15;
/** Above this the sun is still behind terrain, trees and haze on most roads. */
const GLARE_MIN_ALT = 0.5;
/** Within this many degrees of straight ahead, it sits in the driver's field of view. */
const GLARE_CONE = 25;
/** Cloud cover (%) at or above which a low sun is diffused enough not to blind. */
const GLARE_CLOUD = 60;

/**
 * Low sun dead ahead: the hazard behind many sunrise and sunset crashes, and one no mainstream
 * navigation app warns about. Needs the road's heading at that point and the hour's cloud cover.
 */
export function isSunGlare(ms: number, lat: number, lng: number, headingDeg: number, cloudPct: number | null): boolean {
  if (cloudPct !== null && cloudPct >= GLARE_CLOUD) return false;
  const sun = sunPosition(ms, lat, lng);
  if (sun.altitudeDeg < GLARE_MIN_ALT || sun.altitudeDeg > GLARE_MAX_ALT) return false;
  return bearingGap(sun.azimuthDeg, headingDeg) <= GLARE_CONE;
}

/** Initial great-circle bearing from a to b, degrees clockwise from north. */
export function bearingDeg(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const p1 = a.lat * RAD;
  const p2 = b.lat * RAD;
  const dl = (b.lng - a.lng) * RAD;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return ((Math.atan2(y, x) / RAD) + 360) % 360;
}

/** The sun rising or setting between two timed points on a route: where, and roughly when. */
export interface SunEvent {
  kind: 'sunrise' | 'sunset';
  /** Fraction of the way from the first point to the second. */
  t: number;
  ms: number;
}

/** Horizon altitude for the sun's upper limb, refraction included. */
const HORIZON = -0.833;

export function sunEventBetween(
  a: { lat: number; lng: number; ms: number },
  b: { lat: number; lng: number; ms: number },
): SunEvent | null {
  const altA = sunPosition(a.ms, a.lat, a.lng).altitudeDeg - HORIZON;
  const altB = sunPosition(b.ms, b.lat, b.lng).altitudeDeg - HORIZON;
  if (altA * altB > 0 || altA === altB) return null;
  const t = altA / (altA - altB);
  return { kind: altB > altA ? 'sunrise' : 'sunset', t, ms: a.ms + (b.ms - a.ms) * t };
}
