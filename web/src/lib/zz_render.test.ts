import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { kolamGeometry } from './kolam';

const OUT = '/private/tmp/claude-502/-Users-vishaalkarthik-Documents-payanam/58be4bb6-63d4-4bec-aef7-a613c3df1cfd/scratchpad/kolam';
const base = { climbM: 0, passes: 0, nightShare: 0.2, bestMonths: null };
const cases = [
  { name: 'short', t: { ...base, km: 40, ghats: 0, rivers: 0, borders: 0, supplyGapKm: null } },
  { name: 'pune', t: { ...base, km: 150, ghats: 2, rivers: 1, borders: 0, supplyGapKm: null } },
  { name: 'blr', t: { ...base, km: 350, ghats: 1, rivers: 3, borders: 1, supplyGapKm: 70 } },
  { name: 'leh', t: { ...base, km: 480, ghats: 6, rivers: 4, borders: 1, supplyGapKm: 200 } },
  { name: 'long', t: { ...base, km: 2000, ghats: 3, rivers: 6, borders: 4, supplyGapKm: 130 } },
  { name: 'long2', t: { ...base, km: 2000, ghats: 3, rivers: 6, borders: 4, supplyGapKm: 130 }, seed: 'other' },
];
it('renders', () => {
  const tiles: string[] = [];
  cases.forEach((c, k) => {
    const g = kolamGeometry(c.t, c.seed ?? c.name);
    const color = (kind: string) => ({ ghat: '#e0a020', river: '#2a6fdb', border: '#c03' } as Record<string, string>)[kind] ?? '#999';
    const acc = g.accents.map((a) => `<circle cx="${a.x}" cy="${a.y}" r="1.6" fill="${color(a.kind)}"/>`).join('');
    const dots = g.dots.map((d) => `<circle cx="${d.x}" cy="${d.y}" r="1.1" fill="#222"/>`).join('');
    tiles.push(`<g transform="translate(${(k % 2) * 110} ${Math.floor(k / 2) * 110})"><rect width="100" height="100" fill="#f3efe6"/><path d="${g.frame}" fill="none" stroke="#bbb" stroke-width="0.8"/><path d="${g.path}" fill="none" stroke="#1d2a5a" stroke-width="0.9" stroke-linejoin="round"/>${dots}${acc}<text x="3" y="99" font-size="4">${c.name} ${g.cols} len ${Math.round(g.length)}</text></g>`);
  });
  writeFileSync(`${OUT}/all.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 330" width="880" height="1320">${tiles.join('')}</svg>`);
});
