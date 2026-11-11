/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_FORECAST_BASE_URL?: string;
  readonly VITE_FORECAST_API_KEY?: string;
  readonly VITE_AIR_QUALITY_BASE_URL?: string;
  /** Weather providers in fallback order, comma-separated: open-meteo, met-norway. */
  readonly VITE_WEATHER_PROVIDERS?: string;
  readonly VITE_MET_NORWAY_BASE_URL?: string;
  readonly VITE_OVERPASS_URL?: string;
  readonly VITE_STOPS_INDEX_URL?: string;
  readonly VITE_TERRAIN_TILES_URL?: string;
  readonly VITE_WIKIPEDIA_API_URL?: string;
  readonly VITE_PLACES_BASE_URL?: string;
  readonly VITE_ROUTING_CAR_BASE_URL?: string;
  readonly VITE_ROUTING_BIKE_BASE_URL?: string;
  readonly VITE_ROUTING_FOOT_BASE_URL?: string;
  readonly VITE_MAP_STYLE_LIGHT_URL?: string;
  readonly VITE_MAP_STYLE_DARK_URL?: string;
  readonly VITE_TILES_LIGHT_URL?: string;
  readonly VITE_TILES_DARK_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
