/**
 * The Payanam basemap: OpenFreeMap's vector tiles, recoloured.
 * Day is the sage stone of the page. Night is the blue-black drive. National-highway class roads
 * (and anything tagged as an Indian national highway) take milestone yellow; state-highway class
 * takes green. Place names that have a Tamil form show it under the Latin name.
 *
 * A style URL set in the environment is left alone, so a self-hosted map still wins.
 */
import { config } from '../config/env';

const STOCK = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
} as const;

const NH = { light: '#c8960a', dark: '#f2b705' };
const SH = { light: '#1f6b32', dark: '#3fa34f' };
const ROAD = { light: '#8e968e', dark: '#8b949e' };
const INK = { light: '#101315', dark: '#eef0ec' };
const PAPER = { light: '#e6e8e3', dark: '#0a0c0f' };

/** Regions and suburbs crowd the map under a route: keep countries, cities and towns. */
export const QUIET_LABELS = ['label_state', 'label_other', 'place_state', 'place_other', 'place_suburb', 'highway-shield-us-interstate', 'road_shield_us'];

/** Line layers that should read as roads rather than as the stock grey. */
const ROADS = new Set([
  'tunnel_motorway_casing',
  'tunnel_motorway_inner',
  'highway_major_casing',
  'highway_major_inner',
  'highway_major_subtle',
  'highway_motorway_casing',
  'highway_motorway_inner',
  'highway_motorway_subtle',
  'highway_motorway_bridge_casing',
  'highway_motorway_bridge_inner',
]);

const LAND: Record<string, { light: string; dark: string }> = {
  background: { light: '#e6e8e3', dark: '#0a0c0f' },
  park: { light: '#d5ddd4', dark: '#101612' },
  landuse_park: { light: '#d5ddd4', dark: '#101612' },
  water: { light: '#c5cdd0', dark: '#101820' },
  landcover_wood: { light: '#d0d8cc', dark: '#121a14' },
  landcover_ice_shelf: { light: '#dfe3de', dark: '#14181e' },
  landcover_glacier: { light: '#dfe3de', dark: '#14181e' },
  landuse_residential: { light: '#dedfd8', dark: '#12161c' },
  building: { light: '#d4d8d2', dark: '#161b22' },
  waterway: { light: '#b7c2c6', dark: '#1a2832' },
  highway_minor: { light: '#c5cbc4', dark: '#2a3038' },
  highway_path: { light: '#d5d9d2', dark: '#222830' },
  boundary_2: { light: '#9aa199', dark: '#3a424c' },
  boundary_3: { light: '#b7bdb6', dark: '#2c333c' },
  boundary_state: { light: '#9aa199', dark: '#3a424c' },
  'boundary_country_z0-4': { light: '#9aa199', dark: '#3a424c' },
  'boundary_country_z5-': { light: '#b7bdb6', dark: '#2c333c' },
};

interface Layer {
  id: string;
  type?: string;
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
  [key: string]: unknown;
}

interface VectorSource {
  type?: string;
  url?: string;
  tiles?: string[];
  minzoom?: number;
  maxzoom?: number;
}

export interface MapStyle {
  sources?: Record<string, VectorSource>;
  layers: Layer[];
  [key: string]: unknown;
}

/** Tamil under the Latin name, where the tiles have it. Otherwise the style's own label. */
const TAMIL_LABEL = [
  'case',
  ['has', 'name:ta'],
  ['concat', ['coalesce', ['get', 'name:latin'], ['get', 'name_en'], ['get', 'name']], '\n', ['get', 'name:ta']],
  ['has', 'name:nonlatin'],
  ['concat', ['coalesce', ['get', 'name:latin'], ['get', 'name_en'], ['get', 'name']], '\n', ['get', 'name:nonlatin']],
  ['coalesce', ['get', 'name:latin'], ['get', 'name_en'], ['get', 'name']],
];

function roadColor(scheme: 'light' | 'dark'): unknown[] {
  const network = ['downcase', ['to-string', ['coalesce', ['get', 'network'], '']]];
  return [
    'case',
    ['match', network, ['in:nh', 'in-nh'], true, false],
    NH[scheme],
    ['match', network, ['in:sh', 'in-sh'], true, false],
    SH[scheme],
    ['match', ['get', 'class'], ['motorway', 'trunk'], true, false],
    NH[scheme],
    ['==', ['get', 'class'], 'primary'],
    SH[scheme],
    ROAD[scheme],
  ];
}

function colorKey(type: string | undefined): string | null {
  if (type === 'background') return 'background-color';
  if (type === 'fill') return 'fill-color';
  if (type === 'line') return 'line-color';
  return null;
}

/** Recolour a MapLibre style. Layer ids that aren't in this style are left as they are. */
export function tintStyle<T extends MapStyle>(style: T, scheme: 'light' | 'dark'): T {
  const layers = style.layers.map((layer) => {
    const paint = { ...(layer.paint ?? {}) };
    const layout = layer.layout ? { ...layer.layout } : undefined;
    const land = LAND[layer.id];
    const key = colorKey(layer.type);
    if (land && key) paint[key] = land[scheme];
    if (ROADS.has(layer.id) && layer.type === 'line') paint['line-color'] = roadColor(scheme);
    if (layer.type === 'symbol') {
      if ('text-color' in paint) paint['text-color'] = INK[scheme];
      if ('text-halo-color' in paint) paint['text-halo-color'] = PAPER[scheme];
      const field = layout?.['text-field'];
      if (layout && JSON.stringify(field).includes('name')) layout['text-field'] = TAMIL_LABEL;
    }
    return { ...layer, paint, ...(layout ? { layout } : {}) };
  });
  return { ...style, layers };
}

let tileTemplate: string | null = null;
const readyListeners = new Set<() => void>();

/** `{z}/{x}/{y}` template of the vector tiles, once the style has been read. */
export function basemapTileTemplate(): string | null {
  return tileTemplate;
}

/** Runs immediately when the template is already known, otherwise once the style loads. */
export function onBasemapReady(fn: () => void): () => void {
  if (tileTemplate) {
    fn();
    return () => undefined;
  }
  readyListeners.add(fn);
  return () => readyListeners.delete(fn);
}

function noteTemplate(tiles: string[] | undefined) {
  const template = tiles?.find((t) => t.includes('{z}'));
  if (!template || template === tileTemplate) return;
  tileTemplate = template;
  for (const fn of readyListeners) fn();
  readyListeners.clear();
}

async function inlineVectorTiles(style: MapStyle): Promise<void> {
  const source = style.sources?.openmaptiles;
  if (!source || source.tiles || !source.url) return;
  const meta = (await fetch(source.url).then((res) => {
    if (!res.ok) throw new Error('tiles');
    return res.json();
  })) as { tiles?: string[]; minzoom?: number; maxzoom?: number };
  if (!meta.tiles?.length) return;
  style.sources!.openmaptiles = { type: 'vector', tiles: meta.tiles, minzoom: meta.minzoom, maxzoom: meta.maxzoom };
  noteTemplate(meta.tiles);
}

const cached = new Map<string, Promise<MapStyle | string>>();

/** The style to give the map: a tinted object, or a URL when one was configured. */
export function loadPayanamStyle(scheme: 'light' | 'dark'): Promise<MapStyle | string> {
  const url = config.tiles.style[scheme];
  if (url !== STOCK[scheme]) return Promise.resolve(url);
  const hit = cached.get(scheme);
  if (hit) return hit;
  const pending = fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error('style');
      return res.json() as Promise<MapStyle>;
    })
    .then(async (style) => {
      const tinted = tintStyle(style, scheme);
      try {
        await inlineVectorTiles(tinted);
      } catch {
        /* the style's own tile URL still works; the corridor pack waits until a template is known */
      }
      return tinted;
    })
    .catch(() => url);
  cached.set(scheme, pending);
  return pending;
}
