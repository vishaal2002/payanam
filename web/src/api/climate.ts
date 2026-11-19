/**
 * Monthly climate along a road, from NASA POWER: 25 years (2001 to 2025) of monthly averages from
 * the MERRA-2 reanalysis, free, keyless and open to browsers. One request per place, whatever the
 * period, so the season planner spends nothing from the Open-Meteo forecast quota (Open-Meteo's
 * archive and climate APIs bill by the length of the date range).
 *
 * POWER's native grid is 0.5° of latitude by 0.625° of longitude, so points are snapped to it:
 * nearby places share one request, and nothing finer is pretended.
 */
import { snapToPowerGrid } from '../domain/season';
import { getJson } from '../lib/http';
import { persisted } from '../lib/persisted';

const BASE_URL = 'https://power.larc.nasa.gov/api/temporal/climatology/point';

export const CLIMATE_CREDIT = {
  text: 'Climate: NASA POWER, 2001 to 2025 monthly averages',
  url: 'https://power.larc.nasa.gov/',
} as const;

const PARAMETERS = ['PRECTOTCORR', 'T2M_MAX_AVG', 'T2M_MIN_AVG', 'FROST_DAYS', 'PRECSNOLAND', 'WS10M_MAX_AVG'] as const;
type Parameter = (typeof PARAMETERS)[number];

const MONTH_KEYS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'] as const;

/** Twelve values, January first. Null where POWER has no value (its fill value). Never filled in. */
export type Monthly = (number | null)[];

/** One grid cell's climate. */
export interface PointClimate {
  /** The grid cell's centre. */
  lat: number;
  lng: number;
  /** Ground height of the grid cell, m (a 50 km square, so high passes sit far above it). */
  cellElevationM: number | null;
  /** Mean precipitation, mm a day. */
  rainMmDay: Monthly;
  /** The month's hottest day, averaged over the years, °C. */
  hottestC: Monthly;
  /** The month's coldest night, averaged over the years, °C. */
  coldestC: Monthly;
  /** Nights a month below freezing. */
  frostDays: Monthly;
  /** Snowfall on land, mm of water a day. */
  snowMmDay: Monthly;
  /** The month's windiest day, averaged over the years, m/s. */
  windiestMs: Monthly;
}

interface PowerResponse {
  geometry?: { coordinates?: number[] };
  properties?: { parameter?: Partial<Record<Parameter, Partial<Record<string, number>>>> };
  header?: { fill_value?: number };
}

const cellKey = (p: { lat: number; lng: number }) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;

/** Climatology barely moves; half a year on the device is plenty. */
const store = persisted<PointClimate>('climate', 180 * 24 * 3_600_000, 400);
const inflight = new Map<string, Promise<PointClimate>>();

export function parsePower(data: PowerResponse, at: { lat: number; lng: number }): PointClimate {
  const params = data.properties?.parameter;
  if (!params) throw new Error('NASA POWER returned no parameters.');
  const fill = data.header?.fill_value ?? -999;
  const monthly = (key: Parameter): Monthly =>
    MONTH_KEYS.map((m) => {
      const v = params[key]?.[m];
      return typeof v === 'number' && Number.isFinite(v) && v !== fill && v > -998 ? v : null;
    });
  const elev = data.geometry?.coordinates?.[2];
  return {
    lat: at.lat,
    lng: at.lng,
    cellElevationM: typeof elev === 'number' && elev > -998 ? elev : null,
    rainMmDay: monthly('PRECTOTCORR'),
    hottestC: monthly('T2M_MAX_AVG'),
    coldestC: monthly('T2M_MIN_AVG'),
    frostDays: monthly('FROST_DAYS'),
    snowMmDay: monthly('PRECSNOLAND'),
    windiestMs: monthly('WS10M_MAX_AVG'),
  };
}

async function fetchCell(cell: { lat: number; lng: number }, signal?: AbortSignal): Promise<PointClimate> {
  const params = new URLSearchParams({
    parameters: PARAMETERS.join(','),
    community: 'RE',
    latitude: cell.lat.toFixed(3),
    longitude: cell.lng.toFixed(3),
    format: 'JSON',
  });
  const data = await getJson<PowerResponse>(`${BASE_URL}?${params}`, { service: 'NASA POWER', signal, timeoutMs: 30_000, retries: 1 });
  return parsePower(data, cell);
}

/** Climate at one point (its grid cell), from the device cache when it can. */
export function fetchClimate(lat: number, lng: number, signal?: AbortSignal): Promise<PointClimate> {
  const cell = snapToPowerGrid(lat, lng);
  const key = cellKey(cell);
  const hit = store.get(key);
  if (hit) return Promise.resolve(hit.value);
  const pending = inflight.get(key);
  if (pending) return pending;
  const p = fetchCell(cell, signal)
    .then((c) => {
      store.set(key, c);
      return c;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/**
 * Climate for several points, at most two requests in flight (POWER is a shared public service).
 * A point that fails comes back null; the caller decides whether what's left is enough.
 */
export async function fetchClimates(points: { lat: number; lng: number }[], signal?: AbortSignal): Promise<(PointClimate | null)[]> {
  const out = new Array<PointClimate | null>(points.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < points.length) {
      const i = next++;
      const p = points[i]!;
      try {
        out[i] = await fetchClimate(p.lat, p.lng, signal);
      } catch (err) {
        if (signal?.aborted) throw err;
        out[i] = null;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, points.length) }, worker));
  return out;
}
