/**
 * High mountain passes that close for winter. Routing engines don't know a pass is snowbound in
 * January, so without this a planner will happily send you over Baralacha La in November.
 *
 * Seasons are the usual pattern, not an official schedule: the Border Roads Organisation (BRO) and
 * state authorities open and close these roads year by year, so months at the edge of the season are
 * marked uncertain rather than open. Coordinates are the summit, to within about a kilometre.
 * Passes kept open all year (Khardung La, Chang La, the Atal and Sela tunnels) are deliberately absent.
 */

export type PassStatus = 'open' | 'uncertain' | 'closed';

export interface MountainPass {
  id: string;
  name: string;
  lat: number;
  lng: number;
  elevationM: number;
  /** Road it carries, for the explanation. */
  road: string;
  /** Status by month, January first. */
  months: readonly PassStatus[];
  /** Plain-language season, e.g. "usually open June to October". */
  season: string;
}

const O = 'open' as const;
const U = 'uncertain' as const;
const C = 'closed' as const;

export const PASSES: readonly MountainPass[] = [
  {
    id: 'rohtang',
    name: 'Rohtang Pass',
    lat: 32.3719,
    lng: 77.2466,
    elevationM: 3978,
    road: 'Manali to Keylong (old road; the Atal Tunnel bypasses it)',
    months: [C, C, C, C, U, O, O, O, O, O, U, C],
    season: 'usually open from late May to mid-November',
  },
  {
    id: 'baralacha',
    name: 'Baralacha La',
    lat: 32.758,
    lng: 77.421,
    elevationM: 4890,
    road: 'Manali to Leh',
    months: [C, C, C, C, U, U, O, O, O, U, C, C],
    season: 'usually open from June to October',
  },
  {
    id: 'tanglang',
    name: 'Tanglang La',
    lat: 33.5076,
    lng: 77.7697,
    elevationM: 5328,
    road: 'Manali to Leh',
    months: [C, C, C, C, U, U, O, O, O, U, C, C],
    season: 'usually open from June to October',
  },
  {
    // Routers now send Manali to Leh this way (Darcha, Shinku La, Padum, the Zanskar road to Nimmu).
    // A tunnel is being built; until it opens the pass is snowbound in winter.
    id: 'shinku',
    name: 'Shinku La',
    lat: 32.8992,
    lng: 77.1953,
    elevationM: 5091,
    road: 'Darcha to Padum (Zanskar)',
    months: [C, C, C, C, C, U, O, O, O, U, C, C],
    season: 'usually open from late June to October',
  },
  {
    id: 'kunzum',
    name: 'Kunzum La',
    lat: 32.3968,
    lng: 77.6377,
    elevationM: 4551,
    road: 'Lahaul to Spiti',
    months: [C, C, C, C, C, U, O, O, O, U, C, C],
    season: 'usually open from late June to October',
  },
  {
    id: 'zojila',
    name: 'Zoji La',
    lat: 34.278,
    lng: 75.4727,
    elevationM: 3528,
    road: 'Srinagar to Leh',
    months: [C, C, C, U, O, O, O, O, O, O, O, U],
    season: 'usually shut by snow from about January to March',
  },
  {
    id: 'pirkigali',
    name: 'Pir Ki Gali (Mughal Road)',
    lat: 33.6347,
    lng: 74.5536,
    elevationM: 3490,
    road: 'Shopian to Bafliaz (Mughal Road)',
    months: [C, C, C, U, O, O, O, O, O, O, U, C],
    season: 'usually shut from December to March',
  },
];

/** Passes are in India: read the month on Indian time. */
const IST_MS = 19_800_000;

export function passStatus(pass: MountainPass, ms: number): PassStatus {
  return pass.months[new Date(ms + IST_MS).getUTCMonth()]!;
}

/** How close a route must come to the summit to count as crossing it, km. */
const CROSSING_KM = 3;

function km(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const x = (bLng - aLng) * Math.cos(((aLat + bLat) / 2) * (Math.PI / 180));
  return Math.hypot(x, bLat - aLat) * 111.195;
}

/** The passes a path crosses, with the distance along it where it does, in order. */
export function passesOnPath(path: readonly (readonly [number, number])[], pathKm: readonly number[]): { pass: MountainPass; km: number }[] {
  const found: { pass: MountainPass; km: number }[] = [];
  for (const pass of PASSES) {
    let best = Infinity;
    let at = 0;
    for (let i = 0; i < path.length; i++) {
      const d = km(path[i]![0], path[i]![1], pass.lat, pass.lng);
      if (d < best) {
        best = d;
        at = i;
      }
    }
    if (best <= CROSSING_KM) found.push({ pass, km: pathKm[at]! });
  }
  return found.sort((a, b) => a.km - b.km);
}

export const PASS_BY_ID: Record<string, MountainPass> = Object.fromEntries(PASSES.map((p) => [p.id, p]));
