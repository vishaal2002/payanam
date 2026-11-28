/** Every external base URL lives here, so components never see a hardcoded host. */

function base(value: string | undefined, fallback: string): string {
  let url = value?.trim() || fallback;
  while (url.endsWith('/')) url = url.slice(0, -1);
  return url;
}

const env = import.meta.env;

export const config = {
  appName: 'Payanam',
  /**
   * The public home of the app, for links that leave the device (the journey card, shared plans).
   * Never the address the page happens to be served from, which may be a dev server.
   */
  appUrl: base(env.VITE_APP_URL, 'https://getpayanam.vercel.app'),
  forecastBaseUrl: base(env.VITE_FORECAST_BASE_URL, 'https://api.open-meteo.com/v1'),
  forecastApiKey: env.VITE_FORECAST_API_KEY?.trim() || undefined,
  airQualityBaseUrl: base(env.VITE_AIR_QUALITY_BASE_URL, 'https://air-quality-api.open-meteo.com/v1'),
  /** Forecast providers in fallback order (see docs/WEATHER.md). */
  weatherProviders: (env.VITE_WEATHER_PROVIDERS?.trim() || 'open-meteo,met-norway')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  metNorwayBaseUrl: base(env.VITE_MET_NORWAY_BASE_URL, 'https://api.met.no/weatherapi'),
  /** Terrarium-encoded elevation tiles (AWS Open Data Terrain Tiles by default; any z/x/y PNG source works). */
  terrainTilesUrl: env.VITE_TERRAIN_TILES_URL?.trim() || 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
  /**
   * Hillshade under the basemap: Mapterhorn (free, CORS open, 512 px Terrarium WebP to z12; India
   * from Copernicus GLO-30). If its tiles keep failing, the map switches to `terrainTilesUrl` (256 px
   * Terrarium PNG), then drops the relief.
   */
  relief: {
    url: 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp',
    tileSize: 512,
    maxzoom: 12,
    attribution:
      '<a href="https://mapterhorn.com/attribution" target="_blank" rel="noopener">&copy; Mapterhorn</a> (Copernicus GLO-30 &copy; DLR e.V. 2010-2014 and &copy; Airbus 2014-2018, provided under COPERNICUS by the EU and ESA)',
  },
  /** Static stops index (built weekly from OpenStreetMap); same-origin by default. */
  stopsIndexUrl: base(env.VITE_STOPS_INDEX_URL, `${import.meta.env.BASE_URL}stops`),
  /** Tried in order: public Overpass servers run at capacity at busy times, so a mirror backs up the main one. */
  overpassUrls: (env.VITE_OVERPASS_URL?.trim() || 'https://overpass-api.de/api/interpreter,https://overpass.private.coffee/api/interpreter')
    .split(',')
    .map((u) => base(u, ''))
    .filter(Boolean),
  placesBaseUrl: base(env.VITE_PLACES_BASE_URL, 'https://photon.komoot.io'),
  wikipediaApiUrl: base(env.VITE_WIKIPEDIA_API_URL, 'https://en.wikipedia.org/w/api.php'),
  /**
   * The basemap. By default, OpenFreeMap's vector styles (free, no key, no request limits, OSM data
   * under ODbL) drawn by MapLibre. Setting VITE_TILES_LIGHT_URL / VITE_TILES_DARK_URL to z/x/y raster
   * tile URLs switches to raster tiles instead (a self-hosted server, say).
   */
  tiles: {
    style: {
      light: base(env.VITE_MAP_STYLE_LIGHT_URL, 'https://tiles.openfreemap.org/styles/positron'),
      dark: base(env.VITE_MAP_STYLE_DARK_URL, 'https://tiles.openfreemap.org/styles/dark'),
    },
    raster: {
      light: env.VITE_TILES_LIGHT_URL?.trim() || null,
      dark: env.VITE_TILES_DARK_URL?.trim() || null,
    },
    attribution:
      '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    maxZoom: 17,
  },
  routing: {
    car: base(env.VITE_ROUTING_CAR_BASE_URL, 'https://router.project-osrm.org'),
    bike: base(env.VITE_ROUTING_BIKE_BASE_URL, 'https://routing.openstreetmap.de/routed-bike'),
    foot: base(env.VITE_ROUTING_FOOT_BASE_URL, 'https://routing.openstreetmap.de/routed-foot'),
  },
} as const;

export type RoutingProfile = keyof typeof config.routing;
