import { describe, expect, it } from 'vitest';
import { buildTiles, decodeStop, encodeStop, stopFromFeature, tileKey } from './stopsIndex';

const point = (id: number, lng: number, lat: number, tags: Record<string, string>, type = 'node') => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [lng, lat] },
  properties: { '@type': type, '@id': id, ...tags },
});

describe('stops index', () => {
  it('reads osmium features: nodes, areas, names, hours', () => {
    expect(stopFromFeature(point(7, 77.59, 12.97, { amenity: 'fuel', brand: 'Indian Oil', opening_hours: '24/7' }))).toEqual({
      id: 7, kind: 'fuel', name: 'Indian Oil', lat: 12.97, lng: 77.59, hours: '24/7',
    });
    const area = {
      geometry: { type: 'MultiPolygon', coordinates: [[[[77, 12], [77.002, 12], [77.002, 12.002], [77, 12.002], [77, 12]]]] },
      properties: { '@type': 'way', '@id': 42, amenity: 'hospital', name: 'District Hospital' },
    };
    const h = stopFromFeature(area)!;
    expect(h).toMatchObject({ id: -42, kind: 'hospital', name: 'District Hospital', hours: null });
    expect(h.lat).toBeCloseTo(12.001, 6);
    expect(stopFromFeature(point(8, 77, 12, { amenity: 'bench' }))).toBeNull();
  });

  it('round-trips a stop to about a metre', () => {
    const s = { id: 1, kind: 'ev' as const, name: 'Tata Power', lat: 13.082681, lng: 80.270718, hours: null };
    const back = decodeStop(encodeStop(s))!;
    expect(back.kind).toBe('ev');
    expect(back.lat).toBeCloseTo(s.lat, 5);
    expect(back.hours).toBeNull();
  });

  it('tiles by layer and degree, dedupes, and measures coverage', () => {
    const stops = [
      stopFromFeature(point(1, 77.5, 12.9, { amenity: 'fuel' }))!,
      stopFromFeature(point(1, 77.5, 12.9, { amenity: 'fuel' }))!,
      stopFromFeature(point(2, 80.2, 13.1, { amenity: 'restaurant', name: 'Saravana Bhavan' }))!,
    ];
    const { tiles, bbox, counts } = buildTiles(stops);
    expect([...tiles.keys()].sort()).toEqual(['core/12_77', 'food/13_80']);
    expect(counts).toMatchObject({ fuel: 1, food: 1 });
    expect(bbox).toEqual([12.9, 77.5, 13.1, 80.2]);
    expect(tileKey(-0.5, -0.5)).toBe('-1_-1');
  });
});
