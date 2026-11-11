import { describe, expect, it } from 'vitest';
import type { Journey } from './journey';
import { DEADLINE_SPARE_MS, recommend, type Evaluation } from './window';
import { tripFromSearch, tripToSearch, type TripRequest } from '../lib/trip';

const H = 3_600_000;
/** One route, 3 h long, leaving on the hour: worst level by departure hour. */
function window(worst: number[]): { evaluations: Evaluation[][]; journeys: Journey[] } {
  const row = worst.map(
    (w, offset) =>
      ({
        journeyIndex: 0,
        offset,
        departMs: offset * H,
        arriveMs: offset * H + 3 * H,
        worst: w,
        kmByLevel: [0, 0, 0, 0, 0],
        avgLevel: w,
      }) as unknown as Evaluation,
  );
  return { evaluations: [row], journeys: [{ totalS: 3 * 3600 } as Journey] };
}

describe('arrive by', () => {
  it('leaves as late as the deadline allows, among the calmest departures that make it', () => {
    const { evaluations, journeys } = window([1, 0, 0, 0, 2, 0]);
    // Must arrive by 06:00: departures 0..3 make it (3 h trip); 1..3 are calm; 3 arrives exactly at 06:00 (no spare).
    expect(recommend(evaluations, journeys, 6 * H)).toEqual({ journeyIndex: 0, offset: 2 });
    expect(recommend(evaluations, journeys, 6 * H + DEADLINE_SPARE_MS)).toEqual({ journeyIndex: 0, offset: 3 });
  });

  it('takes the milder weather it can still make, even if a calmer hour comes later', () => {
    const { evaluations, journeys } = window([2, 1, 3, 3, 0]);
    expect(recommend(evaluations, journeys, 5 * H)).toEqual({ journeyIndex: 0, offset: 1 });
    // Without the deadline, the calm departure at 4 wins.
    expect(recommend(evaluations, journeys)).toEqual({ journeyIndex: 0, offset: 4 });
  });

  it('falls back to the usual pick when nothing arrives in time', () => {
    const { evaluations, journeys } = window([2, 0]);
    expect(recommend(evaluations, journeys, 2 * H)).toEqual(recommend(evaluations, journeys));
  });
});

describe('trip links', () => {
  const place = (name: string, lat: number, lng: number) => ({ id: name, name, detail: 'India', lat, lng });
  const trip: TripRequest = {
    from: place('Chennai', 13.0827, 80.2707),
    to: place('Bengaluru', 12.9716, 77.5946),
    via: [place('Vellore', 12.9165, 79.1325), place('Krishnagiri', 12.5266, 78.2141)],
    mode: 'car',
    loadLbs: 38_000,
    arriveBy: Date.UTC(2026, 10, 12, 12, 30),
    evRangeKm: 320,
  };

  it('round-trips stops on the way, the deadline and electric range', () => {
    const back = tripFromSearch(tripToSearch(trip))!;
    expect(back.via?.map((v) => v.name)).toEqual(['Vellore', 'Krishnagiri']);
    expect(back.arriveBy).toBe(trip.arriveBy);
    expect(back.evRangeKm).toBe(320);
  });

  it('drops electric range for modes that can’t be electric, and keeps old links working', () => {
    expect(tripFromSearch(tripToSearch({ ...trip, mode: 'truck' }))!.evRangeKm).toBeNull();
    const old = tripFromSearch('?from=13.08270~80.27070~Chennai~India&to=12.97160~77.59460~Bengaluru~India&mode=car')!;
    expect(old.via).toEqual([]);
    expect(old.arriveBy).toBeNull();
    expect(old.evRangeKm).toBeNull();
  });
});
