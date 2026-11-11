import type { Place } from '../api/places';
import { DEFAULT_LOAD_LBS, MODES, type ModeId } from '../domain/modes';

export interface TripRequest {
  from: Place;
  to: Place;
  mode: ModeId;
  loadLbs: number;
  /** Places to pass through on the way, in order (up to MAX_VIA). */
  via?: Place[];
  /** Must arrive by this moment (epoch ms); null or absent for "any time in the window". */
  arriveBy?: number | null;
  /** Electric, with this much range on a charge (km); null or absent for fuel. */
  evRangeKm?: number | null;
}

export const MAX_VIA = 3;
/** Electric range the form offers, km. */
export const EV_RANGE = { min: 60, max: 600, initial: 250 } as const;
/** Modes that can be electric: the charging stations matter instead of fuel. */
export const canBeElectric = (mode: ModeId) => mode === 'car' || mode === 'motorcycle';

/* ---------- URL: a shared link is the whole trip, nothing is stored server-side ---------- */

function encodePlace(p: Place): string {
  return [p.lat.toFixed(5), p.lng.toFixed(5), p.name, p.detail].map(encodeURIComponent).join('~');
}

function decodePlace(raw: string | null): Place | null {
  if (!raw) return null;
  const [lat, lng, name, detail] = raw.split('~').map(decodeURIComponent);
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180 || !name) return null;
  return { id: `${la},${ln}`, lat: la, lng: ln, name, detail: detail ?? '' };
}

export function tripToSearch(t: TripRequest): string {
  const params = new URLSearchParams({ from: encodePlace(t.from), to: encodePlace(t.to), mode: t.mode });
  for (const v of t.via ?? []) params.append('via', encodePlace(v));
  if (MODES[t.mode].usesLoad) params.set('load', String(t.loadLbs));
  // Minutes since the epoch: short, and exact to the minute the person picked.
  if (t.arriveBy) params.set('by', String(Math.round(t.arriveBy / 60_000)));
  if (t.evRangeKm && canBeElectric(t.mode)) params.set('ev', String(Math.round(t.evRangeKm)));
  return `?${params}`;
}

export function tripFromSearch(search: string): TripRequest | null {
  const params = new URLSearchParams(search);
  const from = decodePlace(params.get('from'));
  const to = decodePlace(params.get('to'));
  const mode = params.get('mode') as ModeId | null;
  if (!from || !to || !mode || !(mode in MODES)) return null;
  const load = Number(params.get('load'));
  const via = params
    .getAll('via')
    .map(decodePlace)
    .filter((p): p is Place => p !== null)
    .slice(0, MAX_VIA);
  const by = Number(params.get('by')) * 60_000;
  const ev = Number(params.get('ev'));
  return {
    from,
    to,
    mode,
    loadLbs: Number.isFinite(load) && load >= 1000 && load <= 120_000 ? load : DEFAULT_LOAD_LBS,
    via,
    arriveBy: Number.isFinite(by) && by > 0 ? by : null,
    evRangeKm: canBeElectric(mode) && Number.isFinite(ev) && ev >= EV_RANGE.min && ev <= EV_RANGE.max ? ev : null,
  };
}

/* ---------- Recent trips: a per-browser convenience, safe to lose ---------- */

const KEY = 'payanam.recent.v1';
const MAX_RECENT = 6;

export function loadRecent(): TripRequest[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as string[]) : [];
    return list.map(tripFromSearch).filter((t): t is TripRequest => t !== null);
  } catch {
    return [];
  }
}

export function saveRecent(trip: TripRequest): TripRequest[] {
  const id = tripToSearch(trip);
  const next = [trip, ...loadRecent().filter((t) => tripToSearch(t) !== id)].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(KEY, JSON.stringify(next.map(tripToSearch)));
  } catch {
    /* storage unavailable: recent trips just won't persist */
  }
  return next;
}
