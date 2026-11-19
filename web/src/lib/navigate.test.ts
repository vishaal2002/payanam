import { describe, expect, it } from 'vitest';
import { appleMapsUrl, googleMapsUrl, midpoint, prefersAppleMaps } from './navigate';

const udupi = { lat: 13.3419169, lng: 74.7473232 };
const mangaluru = { lat: 12.8698247, lng: 74.8430125 };

describe('handing the trip to a navigation app', () => {
  it('builds a Google Maps directions link for the vehicle', () => {
    const url = new URL(googleMapsUrl({ from: udupi, to: mangaluru, mode: 'motorcycle' }));
    expect(url.origin + url.pathname).toBe('https://www.google.com/maps/dir/');
    expect(url.searchParams.get('api')).toBe('1');
    expect(url.searchParams.get('origin')).toBe('13.34192,74.74732');
    expect(url.searchParams.get('destination')).toBe('12.86982,74.84301');
    expect(url.searchParams.get('travelmode')).toBe('driving');
    expect(url.searchParams.has('waypoints')).toBe(false);
  });

  it('keeps the stops in order, adds the steering point only while there is room', () => {
    const via = [{ lat: 1, lng: 2 }, { lat: 3, lng: 4 }];
    const steer = { lat: 5, lng: 6 };
    const two = new URL(googleMapsUrl({ from: udupi, to: mangaluru, mode: 'car', via, steer }));
    expect(two.searchParams.get('waypoints')).toBe('1.00000,2.00000|3.00000,4.00000|5.00000,6.00000');
    const full = new URL(googleMapsUrl({ from: udupi, to: mangaluru, mode: 'car', via: [...via, { lat: 7, lng: 8 }, { lat: 9, lng: 9 }], steer }));
    expect(full.searchParams.get('waypoints')?.split('|')).toHaveLength(3);
  });

  it('walks and cycles in the right mode', () => {
    expect(new URL(googleMapsUrl({ from: udupi, to: mangaluru, mode: 'walk' })).searchParams.get('travelmode')).toBe('walking');
    expect(new URL(googleMapsUrl({ from: udupi, to: mangaluru, mode: 'bike' })).searchParams.get('travelmode')).toBe('bicycling');
    expect(new URL(appleMapsUrl({ from: udupi, to: mangaluru, mode: 'walk' })).searchParams.get('dirflg')).toBe('w');
  });

  it('knows Apple devices, and finds the middle of a road', () => {
    expect(prefersAppleMaps('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe(true);
    expect(prefersAppleMaps('Mozilla/5.0 (Linux; Android 15)')).toBe(false);
    expect(midpoint([[0, 0], [1, 1], [2, 2]])).toEqual({ lat: 1, lng: 1 });
    expect(midpoint([[0, 0]])).toBeNull();
  });
});
