import type { RiskLevel } from '../domain/modes';

/** CSS variable for a level, usable in inline styles, SVG fills and canvas (after resolving). */
export const riskVar = (level: RiskLevel | null) => `var(--risk-${level ?? 'x'})`;

/**
 * How strongly each level is painted in fields of colour (chart, strip): quiet when it's fine, loud
 * when it isn't, so the one severe hour stands out from a sea of moderate. Index = level; 5 = no data.
 */
export const RISK_INTENSITY = {
  light: [0.16, 0.3, 0.56, 0.78, 0.92, 0.1],
  dark: [0.2, 0.34, 0.6, 0.8, 0.92, 0.12],
} as const;

/** Mix two #rrggbb colours: t = 1 is all `a`. Opaque results let adjacent cells meet without seams. */
export function mixHex(a: string, b: string, t: number): string {
  const p = (h: string) => {
    const v = h.replace('#', '');
    const full = v.length === 3 ? [...v].map((c) => c + c).join('') : v;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  };
  const [x, y] = [p(a), p(b)];
  return `#${x.map((c, i) => Math.round(c * t + y[i]! * (1 - t)).toString(16).padStart(2, '0')).join('')}`;
}

/** Resolve the risk palette to concrete colours (canvas and Leaflet can't read CSS variables). */
export function resolveRiskColors(): Record<RiskLevel | 'x', string> {
  const s = getComputedStyle(document.documentElement);
  const get = (k: string) => s.getPropertyValue(`--risk-${k}`).trim();
  return { 0: get('0'), 1: get('1'), 2: get('2'), 3: get('3'), 4: get('4'), x: get('x') };
}
