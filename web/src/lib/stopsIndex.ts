/**
 * The static stops index: OpenStreetMap fuel, charging, hospitals, food and toilets for India,
 * extracted weekly (see scripts/build-stops-index.ts and the "Stops index" workflow) into 1-degree
 * tiles served next to the site. It replaces live Overpass queries, which fail when the public
 * servers are at capacity.
 *
 * Shared by the browser and the build script, so it imports nothing (Node runs it with type stripping).
 */

/** `ev` charges a car; `ev2w` only charges or swaps batteries for scooters, motorcycles and autos. */
export type StopKind = 'fuel' | 'ev' | 'ev2w' | 'hospital' | 'food' | 'toilets';

/** Layers are split so a car trip never downloads every dhaba and toilet in the state. */
export type Layer = 'core' | 'food';

export const AMENITY_KIND: Record<string, StopKind> = {
  fuel: 'fuel',
  charging_station: 'ev',
  hospital: 'hospital',
  restaurant: 'food',
  fast_food: 'food',
  toilets: 'toilets',
};

export const LAYER_OF: Record<StopKind, Layer> = { fuel: 'core', ev: 'core', ev2w: 'core', hospital: 'core', food: 'food', toilets: 'food' };

const CODE: Record<StopKind, string> = { fuel: 'f', ev: 'e', ev2w: 's', hospital: 'h', food: 'd', toilets: 't' };

/**
 * Networks that only charge or swap batteries for two- and three-wheelers. India's OpenStreetMap
 * chargers are full of them, and a car can't use one. Matched on name, brand or operator.
 */
const TWO_WHEELER_NETWORK = /\b(ather|e:? ?swap|yuma|sun mobility|vida|ola (electric|hypercharger)|bounce|battery ?smart|yulu|gogoro|esmito|voltup|revolt)\b/i;

/** Which vehicles a charging station serves, from its OSM tags (or, in the index, its name alone). */
export function chargerKind(tags: Readonly<Record<string, unknown>>): 'ev' | 'ev2w' {
  const tag = (k: string) => (typeof tags[k] === 'string' ? (tags[k] as string).toLowerCase() : '');
  if (tag('motorcar') === 'yes') return 'ev';
  if (tag('motorcar') === 'no') return 'ev2w';
  if (['scooter', 'motorcycle', 'bicycle'].some((k) => tag(k) === 'yes')) return 'ev2w';
  const names = ['name', 'name:en', 'brand', 'operator', 'network'].map(tag).join(' ');
  return TWO_WHEELER_NETWORK.test(names) ? 'ev2w' : 'ev';
}
const KIND_OF_CODE: Record<string, StopKind> = Object.fromEntries(Object.entries(CODE).map(([k, c]) => [c, k as StopKind]));

export const TILE_DEG = 1;

export function tileKey(lat: number, lng: number): string {
  return `${Math.floor(lat / TILE_DEG) * TILE_DEG}_${Math.floor(lng / TILE_DEG) * TILE_DEG}`;
}

export interface IndexedStop {
  /** OSM id: nodes positive, ways negative, relations negative and offset past any way id. */
  id: number;
  kind: StopKind;
  name: string;
  lat: number;
  lng: number;
  hours: string | null;
}

/** One stop on disk: [id, lat × 1e5, lng × 1e5, kind code, name, opening_hours]. About 1 m precision. */
export type EncodedStop = [number, number, number, string, string, string];

export function encodeStop(s: IndexedStop): EncodedStop {
  return [s.id, Math.round(s.lat * 1e5), Math.round(s.lng * 1e5), CODE[s.kind], s.name, s.hours ?? ''];
}

export function decodeStop(e: EncodedStop): IndexedStop | null {
  let kind = KIND_OF_CODE[e[3]];
  if (!kind) return null;
  // Indexes built before the split keep scooter networks as `ev`; the name still gives them away.
  if (kind === 'ev') kind = chargerKind({ name: e[4] });
  return { id: e[0], kind, name: e[4], lat: e[1] / 1e5, lng: e[2] / 1e5, hours: e[5] || null };
}

export interface StopsManifest {
  version: 1;
  /** ISO time the extract was built. */
  built: string;
  source: string;
  licence: string;
  tileDeg: number;
  /** [south, west, north, east] the extract covers; routes outside it fall back to live queries. */
  bbox: [number, number, number, number];
  tiles: Record<Layer, string[]>;
  counts: Record<StopKind, number>;
}

/* ---------- Build side: GeoJSON from `osmium export -f geojsonseq -a type,id` ---------- */

interface Feature {
  geometry?: { type: string; coordinates: unknown } | null;
  properties?: Record<string, unknown>;
}

const RELATION_OFFSET = 1e11;

/** A representative point: the point itself, or the mean of an area's outer ring (good enough for a pump). */
function representativePoint(g: NonNullable<Feature['geometry']>): [number, number] | null {
  let ring: number[][] | undefined;
  if (g.type === 'Point') return g.coordinates as [number, number];
  if (g.type === 'Polygon') ring = (g.coordinates as number[][][])[0];
  else if (g.type === 'MultiPolygon') ring = (g.coordinates as number[][][][])[0]?.[0];
  else if (g.type === 'LineString') ring = g.coordinates as number[][];
  if (!ring?.length) return null;
  const pts = ring.length > 1 && ring[0]![0] === ring[ring.length - 1]![0] && ring[0]![1] === ring[ring.length - 1]![1] ? ring.slice(0, -1) : ring;
  return [pts.reduce((s, p) => s + p[0]!, 0) / pts.length, pts.reduce((s, p) => s + p[1]!, 0) / pts.length];
}

export function stopFromFeature(f: Feature): IndexedStop | null {
  const p = f.properties ?? {};
  let kind = AMENITY_KIND[String(p.amenity ?? '')];
  if (!kind || !f.geometry) return null;
  if (kind === 'ev') kind = chargerKind(p);
  const pt = representativePoint(f.geometry);
  if (!pt) return null;
  const osmId = Number(p['@id']);
  const type = String(p['@type'] ?? 'node');
  if (!Number.isFinite(osmId)) return null;
  const id = type === 'node' ? osmId : type === 'way' ? -osmId : -(RELATION_OFFSET + osmId);
  const text = (k: string) => (typeof p[k] === 'string' ? (p[k] as string).trim() : '');
  return {
    id,
    kind,
    name: (text('name:en') || text('name') || text('brand') || text('operator')).slice(0, 80),
    lng: pt[0],
    lat: pt[1],
    hours: text('opening_hours').slice(0, 200) || null,
  };
}

/** Group stops into layer tiles (sorted by id, so weekly rebuilds diff cleanly) and measure coverage. */
export function buildTiles(stops: Iterable<IndexedStop>): {
  tiles: Map<string, EncodedStop[]>;
  bbox: StopsManifest['bbox'];
  counts: StopsManifest['counts'];
} {
  const tiles = new Map<string, EncodedStop[]>();
  const counts: StopsManifest['counts'] = { fuel: 0, ev: 0, ev2w: 0, hospital: 0, food: 0, toilets: 0 };
  const bbox: StopsManifest['bbox'] = [90, 180, -90, -180];
  const seen = new Set<number>();
  for (const s of stops) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    const key = `${LAYER_OF[s.kind]}/${tileKey(s.lat, s.lng)}`;
    let list = tiles.get(key);
    if (!list) tiles.set(key, (list = []));
    list.push(encodeStop(s));
    counts[s.kind]++;
    bbox[0] = Math.min(bbox[0], s.lat);
    bbox[1] = Math.min(bbox[1], s.lng);
    bbox[2] = Math.max(bbox[2], s.lat);
    bbox[3] = Math.max(bbox[3], s.lng);
  }
  for (const list of tiles.values()) list.sort((a, b) => a[0] - b[0]);
  return { tiles, bbox, counts };
}
