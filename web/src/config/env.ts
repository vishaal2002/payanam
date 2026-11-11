/** Every external base URL lives here, so components never see a hardcoded host. */

function base(value: string | undefined, fallback: string): string {
  let url = value?.trim() || fallback;
  while (url.endsWith('/')) url = url.slice(0, -1);
  return url;
}

const env = import.meta.env;

export const config = {
  appName: 'Payanam',
  forecastBaseUrl: base(env.VITE_FORECAST_BASE_URL, 'https://api.open-meteo.com/v1'),
  forecastApiKey: env.VITE_FORECAST_API_KEY?.trim() || undefined,
  airQualityBaseUrl: base(env.VITE_AIR_QUALITY_BASE_URL, 'https://air-quality-api.open-meteo.com/v1'),
  /** Terrarium-encoded elevation tiles (AWS Open Data Terrain Tiles by default; any z/x/y PNG source works). */
  terrainTilesUrl: env.VITE_TERRAIN_TILES_URL?.trim() || 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
  /** Static stops index (built weekly from OpenStreetMap); same-origin by default. */
  stopsIndexUrl: base(env.VITE_STOPS_INDEX_URL, `${import.meta.env.BASE_URL}stops`),
  /** Tried in order: public Overpass servers run at capacity at busy times, so a mirror backs up the main one. */
  overpassUrls: (env.VITE_OVERPASS_URL?.trim() || 'https://overpass-api.de/api/interpreter,https://overpass.private.coffee/api/interpreter')
    .split(',')
    .map((u) => base(u, ''))
    .filter(Boolean),
  placesBaseUrl: base(env.VITE_PLACES_BASE_URL, 'https://photon.komoot.io'),
  wikipediaApiUrl: base(env.VITE_WIKIPEDIA_API_URL, 'https://en.wikipedia.org/w/api.php'),
  tiles: {
    light: env.VITE_TILES_LIGHT_URL?.trim()
      || 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    dark: env.VITE_TILES_DARK_URL?.trim()
      || 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri, HERE, Garmin, &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 16,
  },
  routing: {
    car: base(env.VITE_ROUTING_CAR_BASE_URL, 'https://router.project-osrm.org'),
    bike: base(env.VITE_ROUTING_BIKE_BASE_URL, 'https://routing.openstreetmap.de/routed-bike'),
    foot: base(env.VITE_ROUTING_FOOT_BASE_URL, 'https://routing.openstreetmap.de/routed-foot'),
  },
} as const;

export type RoutingProfile = keyof typeof config.routing;
