import type { RoutingProfile } from '../config/env';

export type ModeId = 'car' | 'truck' | 'motorcycle' | 'bike' | 'walk';

/** Four ascending edges: Moderate, High, Severe, No-go. */
type Edges = readonly [number, number, number, number];

export interface ModeThresholds {
  /** km/h, value >= edge escalates (half-open bands). */
  wind: Edges;
  /** When set, gusts count as `gust * gustWeight` against the wind edges. Trucks use sustained wind only. */
  gustWeight?: number;
  /** mm/h, value > edge escalates. */
  rain: Edges;
  /** cm/h, value > edge escalates. */
  snow: Edges;
  /** Feels-like °C, value >= edge escalates. */
  heat?: Edges;
  /** Indian National AQI, value > edge escalates. Exposed travellers breathe the road. */
  air?: Edges;
  /** Level that travelling in the dark adds. */
  dark: RiskLevel;
  /** Level a low sun dead ahead adds (see `isSunGlare`). Unset: not a hazard for this mode. */
  glare?: RiskLevel;
  /** °C, descending edges, temp <= edge escalates. */
  cold?: Edges;
  /** m, descending edges, visibility < edge escalates. Model visibility is noisy, so road modes stop at Severe. */
  visibility?: Edges;
  /** Level a thunderstorm forces (WMO 95, 96, 99). */
  thunder: RiskLevel;
}

export interface TravelMode {
  id: ModeId;
  label: string;
  /** "drive", "ride", "walk": used in sentences. */
  verb: string;
  profile: RoutingProfile;
  /** Multiplier on the routing engine's duration (heavy trucks run slower than cars). */
  paceFactor: number;
  /** Closest spacing between checkpoints, km. */
  minSpacingKm: number;
  /** Grid used to share forecast points between nearby checkpoints, degrees. */
  forecastGridDeg: number;
  thresholds: ModeThresholds;
  /** Apply FMCSA hours-of-service breaks to the timeline. */
  hoursOfService?: boolean;
  /** Mode takes a load weight and applies wind-on-load rules. */
  usesLoad?: boolean;
  blurb: string;
}

export const RISK_LEVELS = ['Low', 'Moderate', 'High', 'Severe', 'No-go'] as const;
export type RiskLevel = 0 | 1 | 2 | 3 | 4;

const MPH = 1.609344;
const INCH_MM = 25.4;
const INCH_CM = 2.54;

/** The original freight rules, converted exactly so band edges land in the same place. */
export const TRUCK_THRESHOLDS: ModeThresholds = {
  wind: [25 * MPH, 35 * MPH, 45 * MPH, 55 * MPH],
  rain: [0.1 * INCH_MM, 0.25 * INCH_MM, 0.5 * INCH_MM, 1.0 * INCH_MM],
  snow: [0.5 * INCH_CM, 1.0 * INCH_CM, 2.0 * INCH_CM, 3.0 * INCH_CM],
  visibility: [1000, 400, 150, -1],
  heat: [42, 47, 52, 1e9],
  air: [300, 400, 1e9, 1e9],
  dark: 1,
  glare: 1,
  thunder: 2,
};

export const MODES: Record<ModeId, TravelMode> = {
  car: {
    id: 'car',
    label: 'Car',
    verb: 'drive',
    profile: 'car',
    paceFactor: 1,
    minSpacingKm: 8,
    forecastGridDeg: 0.1,
    thresholds: {
      wind: [50, 65, 80, 95],
      gustWeight: 0.6,
      rain: [4, 8, 16, 30],
      snow: [0.5, 1.5, 3, 5],
      visibility: [1000, 400, 150, -1],
      heat: [46, 50, 1e9, 1e9],
      air: [300, 400, 1e9, 1e9],
      dark: 1,
      glare: 1,
      thunder: 2,
    },
    blurb: 'Road trips and commutes: rain, fog, storms, ghats and night driving.',
  },
  truck: {
    id: 'truck',
    label: 'Truck',
    verb: 'haul',
    profile: 'car',
    paceFactor: 1.12,
    minSpacingKm: 16,
    forecastGridDeg: 0.1,
    thresholds: TRUCK_THRESHOLDS,
    hoursOfService: true,
    usesLoad: true,
    blurb: 'Freight. Wind-on-load rules and hours-of-service breaks built in.',
  },
  motorcycle: {
    id: 'motorcycle',
    label: 'Two-wheeler',
    verb: 'ride',
    profile: 'car',
    paceFactor: 1,
    minSpacingKm: 8,
    forecastGridDeg: 0.1,
    thresholds: {
      wind: [35, 50, 65, 80],
      gustWeight: 0.7,
      rain: [0.5, 2.5, 7.5, 15],
      snow: [0, 0, 0.2, 1],
      cold: [3, 0, -5, -15],
      heat: [38, 42, 46, 52],
      air: [100, 200, 300, 1e9],
      visibility: [1500, 500, 200, -1],
      dark: 2,
      glare: 1,
      thunder: 3,
    },
    blurb: 'Bikes and scooters: rain, heat, smog and dark roads hit harder without a roof.',
  },
  bike: {
    id: 'bike',
    label: 'Bike',
    verb: 'ride',
    profile: 'bike',
    paceFactor: 1,
    minSpacingKm: 2,
    forecastGridDeg: 0.05,
    thresholds: {
      wind: [25, 35, 50, 65],
      gustWeight: 0.7,
      rain: [0.3, 1.5, 5, 12],
      snow: [0, 0.2, 1, 3],
      cold: [2, -3, -10, -20],
      heat: [33, 38, 42, 48],
      air: [100, 200, 300, 1e9],
      visibility: [500, 200, 80, -1],
      dark: 2,
      glare: 1,
      thunder: 3,
    },
    blurb: 'Cycling: wind, heat, air quality and daylight at your pace, not a car’s.',
  },
  walk: {
    id: 'walk',
    label: 'Walk',
    verb: 'walk',
    profile: 'foot',
    paceFactor: 1,
    minSpacingKm: 0.5,
    forecastGridDeg: 0.05,
    thresholds: {
      wind: [35, 50, 65, 85],
      gustWeight: 0.6,
      rain: [1, 4, 10, 25],
      snow: [0.5, 2, 4, 6],
      cold: [-3, -10, -18, -28],
      heat: [33, 38, 42, 48],
      air: [100, 200, 300, 1e9],
      dark: 1,
      thunder: 3,
    },
    blurb: 'Walks, runs and treks: heat, storms, smog and daylight.',
  },
};

export const MODE_ORDER: ModeId[] = ['car', 'motorcycle', 'truck', 'bike', 'walk'];

export const DEFAULT_LOAD_LBS = 38_000;
