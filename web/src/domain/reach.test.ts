import { describe, expect, it } from 'vitest';
import { reachOf, reachSentence } from './reach';

const path = (...pts: [number, number][]) => ({ path: pts });

describe('honest edges: does the road reach the place?', () => {
  const chennai = { lat: 13.0827, lng: 80.2707 };
  const colombo = { lat: 6.9271, lng: 79.8612 };

  it('says no road reaches an island when the route stops at the coast', () => {
    // The engine snaps Colombo to the end of the road at Dhanushkodi, across the Palk Strait.
    const r = reachOf({ from: chennai, to: colombo }, path([13.08, 80.27], [10.77, 79.84], [9.28, 79.31], [9.1769, 79.4183]));
    expect(r.ok).toBe(false);
    expect(r.startGapKm).toBeLessThan(1);
    expect(r.endGapKm).toBeGreaterThan(200);
    expect(r.roadEnd).toEqual({ lat: 9.1769, lng: 79.4183 });
    const line = reachSentence('Colombo', r.endGapKm, 'Dhanushkodi', 'metric');
    expect(line).toMatch(/^No road reaches Colombo\. The road ends [\d,]+ km short, near Dhanushkodi\.$/);
    expect(line).not.toMatch(/[–—]/);
  });

  it('accepts a normal trip whose ends sit a few km from the city centres', () => {
    const mumbai = { lat: 19.076, lng: 72.8777 };
    const pune = { lat: 18.5204, lng: 73.8567 };
    const r = reachOf({ from: mumbai, to: pune }, path([19.06, 72.89], [18.75, 73.4], [18.55, 73.88]));
    expect(r.ok).toBe(true);
    expect(r.endGapKm).toBeGreaterThan(2);
    expect(r.endGapKm).toBeLessThan(8);
  });

  it('allows a few km on a short trip, but not a gap that is most of it', () => {
    const from = { lat: 12.9, lng: 77.5 };
    const to = { lat: 12.9, lng: 77.8 }; // about 33 km east
    // Ends 6 km short: normal for a park or a town centre, even though it's 18% of the trip.
    expect(reachOf({ from, to }, path([12.9, 77.5], [12.9, 77.745])).ok).toBe(true);
    // Ends 13 km short: over the normal allowance and over 10% of the trip.
    expect(reachOf({ from, to }, path([12.9, 77.5], [12.9, 77.68])).ok).toBe(false);
  });

  it('never accepts more than 25 km, however long the trip', () => {
    const from = { lat: 20, lng: 72 };
    const to = { lat: 20, lng: 82 }; // about 1,040 km
    expect(reachOf({ from, to }, path([20, 72], [20, 81.8])).ok).toBe(true); // 21 km short
    expect(reachOf({ from, to }, path([20, 72], [20, 81.7])).ok).toBe(false); // 31 km short
  });

  it('checks the start too, and words it as the road starting away from the place', () => {
    const portBlair = { lat: 11.6234, lng: 92.7265 };
    const chennai = { lat: 13.0827, lng: 80.2707 };
    const r = reachOf({ from: portBlair, to: chennai }, path([16.8, 96.15], [13.08, 80.27]));
    expect(r.ok).toBe(false);
    expect(r.startGapKm).toBeGreaterThan(500);
    expect(reachSentence('Port Blair', r.startGapKm, null, 'metric', 'start')).toMatch(/^No road leaves Port Blair\. The nearest road starts [\d,]+ km away\.$/);
  });
});
