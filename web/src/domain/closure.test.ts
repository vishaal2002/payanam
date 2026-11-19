import { describe, expect, it } from 'vitest';
import { chooseRoutes, closedPassIds, orderAlong } from './closure';

/** A short road whose middle vertex sits on the summit. Coordinates are [lng, lat]. */
function over(lng: number, lat: number): [number, number][] {
  return Array.from({ length: 21 }, (_, i) => [lng - 0.05 + i * 0.005, lat]);
}

const plains: [number, number][] = [
  [77.2, 28.6],
  [75.8, 26.9],
];

const december = Date.UTC(2026, 11, 10);
const november = Date.UTC(2026, 10, 10);
const august = Date.UTC(2026, 7, 10);

describe('shut passes', () => {
  it('names a pass only when the road crosses it and the season is shut', () => {
    expect(closedPassIds(over(77.2466, 32.3719), december)).toEqual(['rohtang']);
    expect(closedPassIds(over(77.2466, 32.3719), august)).toEqual([]);
    expect(closedPassIds(plains, december)).toEqual([]);
  });

  it('keeps a route that misses a shut pass and says the other way was left out', () => {
    const shut = { id: 'over', coordinates: over(77.421, 32.758) };
    const open = { id: 'plains', coordinates: plains };
    const choice = chooseRoutes([shut, open], november);
    expect(choice.routes.map((r) => r.id)).toEqual(['plains']);
    expect(choice.avoided).toEqual([{ passId: 'baralacha' }]);
    expect(choice.retryVia).toEqual([]);
  });

  it('asks for the Atal Tunnel when every route still crosses Rohtang', () => {
    const choice = chooseRoutes([{ coordinates: over(77.2466, 32.3719) }], december);
    expect(choice.retryVia.map((d) => d.viaName)).toEqual(['Atal Tunnel']);
    expect(choice.routes).toHaveLength(1);
  });

  it('does not invent a way around a pass that has no open road', () => {
    const choice = chooseRoutes([{ coordinates: over(77.421, 32.758) }], november);
    expect(choice.retryVia).toEqual([]);
    expect(choice.routes).toHaveLength(1);
  });

  it('does not ask for a detour the route already uses', () => {
    const throughTunnel = [...over(77.2466, 32.3719), [77.2056, 32.4411] as [number, number]];
    const choice = chooseRoutes([{ coordinates: throughTunnel }], december);
    expect(choice.retryVia).toEqual([]);
  });

  it('leaves an open pass alone', () => {
    const choice = chooseRoutes([{ coordinates: over(77.2466, 32.3719) }, { coordinates: plains }], august);
    expect(choice.routes).toHaveLength(2);
    expect(choice.avoided).toEqual([]);
    expect(choice.retryVia).toEqual([]);
  });

  it('orders a detour between the ends, along the direction of the trip', () => {
    const from = { name: 'Manali', lat: 32.24, lng: 77.19 };
    const to = { name: 'Keylong', lat: 32.57, lng: 77.03 };
    const via = { name: 'Atal Tunnel', lat: 32.44, lng: 77.21 };
    expect(orderAlong(from, to, [via]).map((p) => p.name)).toEqual(['Manali', 'Atal Tunnel', 'Keylong']);
  });
});
