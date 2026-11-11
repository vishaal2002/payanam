import type { RiskLevel } from './modes';
import type { Assessment, Factor } from './risk';

/** Ways to read the same trip: everything at once, or one family of conditions. */
export type Lens = 'all' | 'sky' | 'air' | 'light' | 'heat' | 'land';

export const LENSES: { id: Lens; label: string; factors: Factor[] }[] = [
  { id: 'all', label: 'Everything', factors: [] },
  { id: 'sky', label: 'Sky', factors: ['wind', 'rain', 'snow', 'thunder', 'visibility'] },
  { id: 'air', label: 'Air', factors: ['air'] },
  { id: 'light', label: 'Light', factors: ['dark', 'glare'] },
  { id: 'heat', label: 'Heat', factors: ['heat', 'cold'] },
  { id: 'land', label: 'Land', factors: ['ghat', 'closure'] },
];

const BY_ID = Object.fromEntries(LENSES.map((l) => [l.id, l])) as Record<Lens, (typeof LENSES)[number]>;

export function lensLevel(a: Assessment | null, lens: Lens): RiskLevel | null {
  if (!a) return null;
  if (lens === 'all') return a.level;
  return BY_ID[lens].factors.reduce<RiskLevel>((max, f) => (a.levels[f] > max ? a.levels[f] : max), 0);
}
