/**
 * The Payanam basemap: OpenFreeMap's positron vector style, repainted for both themes.
 * Day is the sage stone of the page; night is the blue-black drive with deep neel water. Both themes
 * share one set of layers, so road classes and labels read the same by day and by night.
 *
 * The roads are stone, so the route and the risk colours own the map. National highways (and
 * expressways) carry a thin milestone-yellow edge as the one accent. Relief comes from free terrain
 * tiles, shaded softly into the land. Place names that have a Tamil form show it under the Latin name;
 * country and sea names stay in one script and step back, so they never fight the hero.
 *
 * A style URL set in the environment is left alone, so a self-hosted map still wins.
 */
import { config } from '../config/env';

const STOCK = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
} as const;

type Scheme = 'light' | 'dark';

/** Every colour the basemap paints, per theme. Painted directly: the vector map takes no CSS filter. */
const PALETTE = {
  light: {
    land: '#e6e8e3',
    park: '#dbe1d7',
    wood: '#d6ddd2',
    ice: '#eef0ec',
    residential: '#dfe1db',
    building: '#d4d8d1',
    water: '#c4ced3',
    waterway: '#b3c0c6',
    path: '#d8dbd4',
    minor: '#d3d7cf',
    major: '#c3c8bf',
    majorInner: '#f2f3ef',
    nh: '#d3ab3c',
    rail: '#d1d5ce',
    railDash: '#eceee9',
    aeroway: '#dadfd6',
    boundary: '#a2a9a1',
    boundarySoft: '#bcc2ba',
    ink: '#101315',
    label: '#2a302d',
    soft: '#6e7670',
    water_label: '#58708c',
    halo: '#e6e8e3',
    shadow: '#3f5245',
    highlight: '#f7f8f4',
    accent: '#6f8172',
  },
  dark: {
    land: '#0c1015',
    park: '#0e1517',
    wood: '#0f1619',
    ice: '#151b23',
    residential: '#10151b',
    building: '#161c24',
    water: '#08111c',
    waterway: '#11202f',
    path: '#161b22',
    minor: '#1a2028',
    major: '#29313b',
    majorInner: '#1c222b',
    nh: '#8a6c24',
    rail: '#1b2129',
    railDash: '#0c1015',
    aeroway: '#161c24',
    boundary: '#3b4450',
    boundarySoft: '#2b333d',
    ink: '#e9ece8',
    label: '#c4cad0',
    soft: '#7c8590',
    water_label: '#6f87a8',
    halo: '#0a0c0f',
    shadow: '#000000',
    highlight: '#2a3d5c',
    accent: '#121b28',
  },
} as const;

type Paint = keyof (typeof PALETTE)['light'];

/** Regions and suburbs crowd the map under a route: keep countries, cities and towns. */
export const QUIET_LABELS = ['label_state', 'label_other', 'place_state', 'place_other', 'place_suburb', 'highway-shield-us-interstate', 'road_shield_us'];

/** Place labels the end pins check against: if the basemap names the city, the pin needs no pill. */
export const PLACE_LABELS = ['label_city', 'label_city_capital', 'label_town', 'label_village'];

/** Flat fills and lines and the palette entry each one takes. */
const FLAT: Record<string, Paint> = {
  background: 'land',
  park: 'park',
  landuse_park: 'park',
  water: 'water',
  landcover_wood: 'wood',
  landcover_ice_shelf: 'ice',
  landcover_glacier: 'ice',
  landuse_residential: 'residential',
  building: 'building',
  waterway: 'waterway',
  road_area_pier: 'land',
  road_pier: 'land',
  highway_path: 'path',
  highway_minor: 'minor',
  railway: 'rail',
  railway_transit: 'rail',
  railway_service: 'rail',
  railway_dashline: 'railDash',
  railway_transit_dashline: 'railDash',
  railway_service_dashline: 'railDash',
  'aeroway-taxiway': 'aeroway',
  'aeroway-runway-casing': 'aeroway',
  'aeroway-runway': 'majorInner',
  'aeroway-area': 'aeroway',
  tunnel_motorway_casing: 'major',
  tunnel_motorway_inner: 'majorInner',
  boundary_2: 'boundary',
  boundary_3: 'boundarySoft',
  boundary_disputed: 'boundary',
};

/** Road lines that carry the national-highway accent, and the part of the road each one draws. */
const ROADS: Record<string, 'edge' | 'inner'> = {
  highway_major_subtle: 'edge',
  highway_major_casing: 'edge',
  highway_major_inner: 'inner',
  highway_motorway_subtle: 'edge',
  highway_motorway_casing: 'edge',
  highway_motorway_inner: 'inner',
  highway_motorway_bridge_casing: 'edge',
  highway_motorway_bridge_inner: 'inner',
};

/** Thinner than positron's 2 px at regional zooms: roads are context, not the subject. */
const SUBTLE_WIDTH = ['interpolate', ['linear'], ['zoom'], 4, 0.4, 7, 0.75, 10, 1.4];
/** Regional zooms show hundreds of national highways: they fade in as you come closer. */
const SUBTLE_OPACITY = ['interpolate', ['linear'], ['zoom'], 4, 0.45, 7, 0.6, 10, 0.9];

interface Layer {
  id: string;
  type?: string;
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
  [key: string]: unknown;
}

interface Source {
  type?: string;
  url?: string;
  tiles?: string[];
  minzoom?: number;
  maxzoom?: number;
  tileSize?: number;
  encoding?: string;
  attribution?: string;
}

export interface MapStyle {
  sources?: Record<string, Source>;
  layers: Layer[];
  [key: string]: unknown;
}

const LATIN = ['coalesce', ['get', 'name:latin'], ['get', 'name_en'], ['get', 'name']];

/** Tamil under the Latin name, where the tiles have it; else the local script; else the Latin name. */
const TAMIL_LABEL = [
  'case',
  ['has', 'name:ta'],
  ['concat', LATIN, '\n', ['get', 'name:ta']],
  ['has', 'name:nonlatin'],
  ['concat', LATIN, '\n', ['get', 'name:nonlatin']],
  LATIN,
];

const isNationalHighway = [
  'any',
  ['match', ['downcase', ['to-string', ['coalesce', ['get', 'network'], '']]], ['in:nh', 'in-nh'], true, false],
  ['match', ['get', 'class'], ['motorway', 'trunk'], true, false],
];

/** Stone for every road, with milestone yellow on the edge of national highways and expressways. */
function roadPaint(scheme: Scheme, part: 'edge' | 'inner'): unknown {
  const c = PALETTE[scheme];
  return part === 'inner' ? c.majorInner : ['case', isNationalHighway, c.nh, c.major];
}

function colorKey(type: string | undefined): string | null {
  if (type === 'background') return 'background-color';
  if (type === 'fill') return 'fill-color';
  if (type === 'line') return 'line-color';
  return null;
}

/** Label colour and text for a symbol layer, by what it names. */
function labelFor(id: string, scheme: Scheme): { color: unknown; field?: unknown } {
  const c = PALETTE[scheme];
  if (id.startsWith('label_country')) {
    // India keeps its weight on the home view; its neighbours step back.
    return { color: ['case', ['==', ['get', 'iso_a2'], 'IN'], c.label, c.soft], field: LATIN };
  }
  if (id.startsWith('water_name') || id === 'waterway_line_label') return { color: c.water_label, field: LATIN };
  if (id.startsWith('highway-name') || id === 'airport') return { color: c.soft };
  if (id.startsWith('highway-shield')) return { color: c.label };
  if (id === 'label_village' || id === 'label_other') return { color: c.label, field: TAMIL_LABEL };
  return { color: c.ink, field: TAMIL_LABEL };
}

/** Recolour the symbol layer's text and give it the house label treatment (no capitals, one halo). */
function paintLabel(layer: Layer, paint: Record<string, unknown>, layout: Record<string, unknown> | undefined, scheme: Scheme) {
  const c = PALETTE[scheme];
  const { color, field } = labelFor(layer.id, scheme);
  if (!layout || !('text-field' in layout)) return;
  paint['text-color'] = color;
  paint['text-halo-color'] = c.halo;
  paint['text-halo-width'] = 1.2;
  paint['text-halo-blur'] = 0.6;
  if (field && JSON.stringify(layout['text-field']).includes('name')) layout['text-field'] = field;
  delete layout['text-transform'];
  if (layer.id.startsWith('label_country')) {
    layout['text-size'] = ['interpolate', ['linear'], ['zoom'], 2, 9, 4, 11.5, 6, 14];
    layout['text-font'] = ['Noto Sans Regular'];
    layout['text-letter-spacing'] = 0.04;
  }
  if (layer.id.startsWith('water_name')) layout['text-letter-spacing'] = 0.12;
  // Positron's town dots are black sprites; by night a grey one reads.
  if (scheme === 'dark' && JSON.stringify(layout['icon-image'] ?? '').includes('circle_11_black')) {
    layout['icon-image'] = ['step', ['zoom'], 'circle_11', 9, ''];
    paint['icon-opacity'] = 0.6;
  }
}

/** The relief source and its hillshade, tinted into the land. Inserted under the water. */
export const RELIEF_SOURCE = 'payanam-relief';
export const RELIEF_LAYER = 'payanam-relief';

export function reliefSource(fallback = false): Source {
  const r = config.relief;
  return fallback
    ? { type: 'raster-dem', tiles: [config.terrainTilesUrl], encoding: 'terrarium', tileSize: 256, maxzoom: 15, attribution: r.attribution }
    : { type: 'raster-dem', tiles: [r.url], encoding: 'terrarium', tileSize: r.tileSize, maxzoom: r.maxzoom, attribution: r.attribution };
}

export function reliefLayer(scheme: Scheme): Layer {
  const c = PALETTE[scheme];
  return {
    id: RELIEF_LAYER,
    type: 'hillshade',
    source: RELIEF_SOURCE,
    paint: {
      'hillshade-shadow-color': c.shadow,
      'hillshade-highlight-color': c.highlight,
      'hillshade-accent-color': c.accent,
      'hillshade-illumination-direction': 315,
      // Present at the subcontinent scale (the Himalaya, the Ghats), quiet up close.
      'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 3, scheme === 'dark' ? 0.5 : 0.22, 9, scheme === 'dark' ? 0.55 : 0.27, 13, 0.18],
    },
  };
}

/** Recolour a MapLibre style. Layer ids that aren't in this style are left as they are. */
export function tintStyle<T extends MapStyle>(style: T, scheme: Scheme): T {
  const c = PALETTE[scheme];
  const layers: Layer[] = style.layers.map((layer) => {
    const paint = { ...(layer.paint ?? {}) };
    const layout = layer.layout ? { ...layer.layout } : undefined;
    const flat = FLAT[layer.id];
    const key = colorKey(layer.type);
    if (flat && key) paint[key] = c[flat];
    if (layer.id === 'building' && 'fill-outline-color' in paint) paint['fill-outline-color'] = c.residential;
    const road = ROADS[layer.id];
    if (road && layer.type === 'line') {
      paint['line-color'] = roadPaint(scheme, road);
      if (layer.id.endsWith('_subtle')) {
        paint['line-width'] = SUBTLE_WIDTH;
        paint['line-opacity'] = SUBTLE_OPACITY;
      }
    }
    if (layer.type === 'symbol') paintLabel(layer, paint, layout, scheme);
    return { ...layer, paint, ...(layout ? { layout } : {}) };
  });
  // Relief sits on the land and under the water, so the sea stays flat and the hills read through roads.
  const water = layers.findIndex((l) => l.id === 'water');
  const sources = { ...(style.sources ?? {}) };
  if (water >= 0) {
    sources[RELIEF_SOURCE] = reliefSource();
    const [waterLayer] = layers.splice(water, 1);
    const wood = layers.findIndex((l) => l.id === 'landcover_wood');
    const at = wood >= 0 ? wood + 1 : water;
    layers.splice(at, 0, reliefLayer(scheme), waterLayer!);
  }
  return { ...style, sources, layers };
}

interface ReliefHost {
  getLayer(id: string): unknown;
  getSource(id: string): unknown;
  removeLayer(id: string): unknown;
  removeSource(id: string): unknown;
  addSource(id: string, source: never): unknown;
  addLayer(layer: never, before?: string): unknown;
  on(type: 'error', fn: (e: { sourceId?: string }) => void): unknown;
  off(type: 'error', fn: (e: { sourceId?: string }) => void): unknown;
}

/** Tile errors in a row before giving up on a relief source. */
const RELIEF_STRIKES = 4;

/**
 * Terrain tiles are a nicety: if Mapterhorn fails, switch to the AWS terrain tiles, and if those
 * fail too, drop the relief and keep the map. Returns a function that stops watching.
 */
export function watchRelief(map: ReliefHost, scheme: Scheme): () => void {
  let strikes = 0;
  let fallback = false;
  const onError = (e: { sourceId?: string }) => {
    if (e.sourceId !== RELIEF_SOURCE) return;
    strikes += 1;
    if (strikes < RELIEF_STRIKES) return;
    strikes = 0;
    try {
      if (map.getLayer(RELIEF_LAYER)) map.removeLayer(RELIEF_LAYER);
      if (map.getSource(RELIEF_SOURCE)) map.removeSource(RELIEF_SOURCE);
      if (fallback) {
        map.off('error', onError);
        return;
      }
      fallback = true;
      map.addSource(RELIEF_SOURCE, reliefSource(true) as never);
      map.addLayer(reliefLayer(scheme) as never, map.getLayer('water') ? 'water' : undefined);
    } catch {
      map.off('error', onError);
    }
  };
  map.on('error', onError);
  return () => map.off('error', onError);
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

let base: Promise<MapStyle> | null = null;
const cached = new Map<Scheme, Promise<MapStyle | string>>();

/** Both themes are painted from positron, so night has the same roads and labels as day. */
function loadBase(): Promise<MapStyle> {
  base ??= fetch(STOCK.light).then((res) => {
    if (!res.ok) throw new Error('style');
    return res.json() as Promise<MapStyle>;
  });
  base.catch(() => {
    base = null;
  });
  return base;
}

/** The style to give the map: a tinted object, or a URL when one was configured. */
export function loadPayanamStyle(scheme: Scheme): Promise<MapStyle | string> {
  const url = config.tiles.style[scheme];
  if (url !== STOCK[scheme]) return Promise.resolve(url);
  const hit = cached.get(scheme);
  if (hit) return hit;
  const pending = loadBase()
    .then(async (style) => {
      const tinted = tintStyle(structuredClone(style), scheme);
      try {
        await inlineVectorTiles(tinted);
      } catch {
        /* the style's own tile URL still works; the corridor pack waits until a template is known */
      }
      return tinted;
    })
    .catch(() => {
      cached.delete(scheme);
      return url;
    });
  cached.set(scheme, pending);
  return pending;
}
