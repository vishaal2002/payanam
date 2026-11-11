import type { HourConditions } from '../weather/types';
import type { ModeThresholds, RiskLevel, TravelMode } from './modes';

export type Factor = 'closure' | 'wind' | 'rain' | 'snow' | 'thunder' | 'visibility' | 'ghat' | 'air' | 'heat' | 'cold' | 'dark' | 'glare';

/** What the road itself adds at a checkpoint and moment: its gradient, and whether a low sun sits dead ahead. */
export interface RoadContext {
  gradePct?: number;
  glare?: boolean;
  /** A seasonal pass here that's shut (No-go) or may be (Severe) when you arrive. */
  closure?: RiskLevel;
}

export interface Assessment {
  level: RiskLevel;
  /** The condition that set the level; null when everything is Low. */
  factor: Factor | null;
  /** Set when a wind-on-load rule raised the level. */
  loadRule: string | null;
  /** Every factor's own level, so a single lens (air, light, land...) can be shown on its own. */
  levels: Record<Factor, RiskLevel>;
}

const MPH = 1.609344;

function ascending(value: number, edges: readonly number[], inclusive: boolean): RiskLevel {
  let level = 0;
  for (const edge of edges) if (inclusive ? value >= edge : value > edge) level++;
  return level as RiskLevel;
}

function descending(value: number, edges: readonly number[], inclusive: boolean): RiskLevel {
  let level = 0;
  for (const edge of edges) if (inclusive ? value <= edge : value < edge) level++;
  return level as RiskLevel;
}

/**
 * Freight wind-on-load rules (sustained wind, load in lb, strictly greater than):
 * 45-54 mph with > 30,000 lb is No-go; 35-44 mph with > 40,000 lb is Severe.
 */
export function loadRule(windKmh: number, loadLbs: number): { level: RiskLevel; rule: string } | null {
  if (windKmh >= 55 * MPH) return null; // already No-go for any load
  if (windKmh >= 45 * MPH && loadLbs > 30_000) {
    return { level: 4, rule: '45-54 mph wind with a load over 30,000 lb' };
  }
  if (windKmh >= 35 * MPH && windKmh < 45 * MPH && loadLbs > 40_000) {
    return { level: 3, rule: '35-44 mph wind with a load over 40,000 lb' };
  }
  return null;
}

/**
 * Hill and ghat roads: gradient on its own is fine, but wet gradients are where vehicles slide and
 * slopes slip. Loaded trucks also get a caution for long steep descents.
 */
export function ghatLevel(gradePct: number, rainMm: number, heavy: boolean): RiskLevel {
  const g = Math.abs(gradePct);
  const steep = g >= 5;
  const hilly = g >= 3;
  if (steep && rainMm > 8) return 3;
  if (steep && rainMm > 2) return 2;
  if (hilly && rainMm > 2) return 1;
  if (steep && heavy) return 1;
  return 0;
}

function isThunder(code: number): boolean {
  return code === 95 || code === 96 || code === 99;
}

export function assess(
  c: HourConditions,
  t: ModeThresholds,
  loadLbs?: number,
  road: RoadContext = {},
): Assessment {
  // No gust forecast (some sources don't have one): sustained wind alone, never an invented gust.
  const wind = t.gustWeight && c.gustKmh !== null ? Math.max(c.windKmh, c.gustKmh * t.gustWeight) : c.windKmh;
  let windLevel = ascending(wind, t.wind, true);
  let rule: string | null = null;
  if (loadLbs !== undefined) {
    const escalation = loadRule(c.windKmh, loadLbs);
    if (escalation && escalation.level > windLevel) {
      windLevel = escalation.level;
      rule = escalation.rule;
    }
  }

  // Closure first: when a shut pass ties with weather at No-go, the pass is the reason to report.
  const levels: Record<Factor, RiskLevel> = {
    closure: road.closure ?? 0,
    wind: windLevel,
    rain: ascending(c.rainMm, t.rain, false),
    snow: ascending(c.snowCm, t.snow, false),
    thunder: isThunder(c.code) ? t.thunder : 0,
    visibility: t.visibility && c.visibilityM !== null ? descending(c.visibilityM, t.visibility, false) : 0,
    ghat: ghatLevel(road.gradePct ?? 0, c.rainMm, loadLbs !== undefined),
    air: t.air && c.aqi !== null ? ascending(c.aqi, t.air, false) : 0,
    heat: t.heat ? ascending(c.feelsC, t.heat, true) : 0,
    cold: t.cold ? descending(c.tempC, t.cold, true) : 0,
    dark: c.isDay ? 0 : t.dark,
    glare: road.glare && t.glare ? t.glare : 0,
  };

  // Key order breaks ties: the first factor at the worst level is reported.
  let level: RiskLevel = 0;
  let factor: Factor | null = null;
  for (const f of Object.keys(levels) as Factor[]) {
    if (levels[f] > level) {
      level = levels[f];
      factor = f;
    }
  }
  return { level, factor, loadRule: factor === 'wind' ? rule : null, levels };
}

export function assessForMode(c: HourConditions, mode: TravelMode, loadLbs: number, road: RoadContext = {}): Assessment {
  return assess(c, mode.thresholds, mode.usesLoad ? loadLbs : undefined, road);
}
