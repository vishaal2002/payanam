/**
 * Provider-neutral weather types. Every adapter turns its own response into these, so the risk
 * model never knows (or cares) which service answered. What a source can't measure stays null and
 * is named in `ForecastSource.missing`; nothing is filled in to look complete.
 */

/** One forecast hour at one place, in metric units. */
export interface HourConditions {
  tempC: number;
  /** Apparent ("feels like") temperature, °C: heat and humidity together. */
  feelsC: number;
  /** Sun above the horizon at this place and hour (computed locally, not from the provider). */
  isDay: boolean;
  /** Indian National AQI (estimated from hourly PM2.5/PM10). Null where no air-quality forecast. */
  aqi: number | null;
  /** Liquid rain incl. convective showers, mm in the hour. */
  rainMm: number;
  /** Snowfall, cm in the hour. */
  snowCm: number;
  windKmh: number;
  /** Null where the source has no gust forecast: wind rules then use sustained speed only. */
  gustKmh: number | null;
  /** Metres. Null where the model does not report it. */
  visibilityM: number | null;
  /** WMO weather code (the adapters map their own symbols onto it). */
  code: number;
  /** Total cloud cover, %. Null where the model does not report it. */
  cloudPct: number | null;
}

export type ProviderId = 'open-meteo' | 'met-norway';

/** Where a point's forecast came from, and how fresh and complete it is. */
export interface ForecastSource {
  provider: ProviderId;
  /** Shown to people, e.g. "Open-Meteo" or "MET Norway". */
  name: string;
  /** Licence and credit line the source requires. */
  attribution: { text: string; url: string };
  /** When this browser fetched it (epoch ms). */
  fetchedMs: number;
  /** When the provider says the forecast was last updated, if it says (epoch ms). */
  issuedMs: number | null;
  /** After this moment the source steps every 6 h, spread evenly across the hours. Null: hourly throughout. */
  hourlyUntilMs: number | null;
  /** Fields this source can't provide at this place. */
  missing: MissingField[];
}

export type MissingField = 'gusts' | 'visibility' | 'rain-snow split' | 'feels-like' | 'time zone';

export interface PointForecast {
  lat: number;
  lng: number;
  /** Hour 0 of `hours`, in epoch milliseconds (UTC). */
  startMs: number;
  /** The place's offset from UTC, s: its local clock, for opening hours. */
  utcOffsetS: number;
  hours: HourConditions[];
  /** Absent only in test fixtures; every adapter sets it. */
  source?: ForecastSource;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export interface FetchContext {
  /** Forecast days needed from now. */
  days: number;
  signal?: AbortSignal;
  /** Called as each point arrives, so a provider that fails half-way still keeps what it fetched. */
  onPoint: (point: LatLng, forecast: PointForecast) => void;
}

/** One forecast service behind the engine. */
export interface WeatherProvider {
  id: ProviderId;
  name: string;
  /** Furthest ahead it forecasts, days. */
  maxDays: number;
  /** Requests a fetch of `points` would cost against the provider's quota. */
  cost(points: LatLng[], days: number): number;
  fetch(points: LatLng[], ctx: FetchContext): Promise<void>;
}
