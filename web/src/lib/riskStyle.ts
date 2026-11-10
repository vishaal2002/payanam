import type { RiskLevel } from '../domain/modes';

/** CSS variable for a level, usable in inline styles, SVG fills and canvas (after resolving). */
export const riskVar = (level: RiskLevel | null) => `var(--risk-${level ?? 'x'})`;

/** Resolve the risk palette to concrete colours (canvas and Leaflet can't read CSS variables). */
export function resolveRiskColors(): Record<RiskLevel | 'x', string> {
  const s = getComputedStyle(document.documentElement);
  const get = (k: string) => s.getPropertyValue(`--risk-${k}`).trim();
  return { 0: get('0'), 1: get('1'), 2: get('2'), 3: get('3'), 4: get('4'), x: get('x') };
}
