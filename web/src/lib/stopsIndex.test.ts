import { describe, expect, it } from 'vitest';
import { buildTiles, chargerKind, decodeStop, encodeStop, stopFromFeature, tileKey } from './stopsIndex';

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

  it('tells car chargers from scooter charging and battery swaps', () => {
    expect(chargerKind({ name: 'Tata Power EZ Charge' })).toBe('ev');
    expect(chargerKind({ name: 'Statiq', 'socket:type2_combo': '2' })).toBe('ev');
    for (const name of ['Ather Grid', 'Honda e:swap', 'Sun Mobility', 'Yuma', 'Vida charging station', 'Ola Hypercharger', 'Battery Smart']) {
      expect(chargerKind({ name })).toBe('ev2w');
    }
    expect(chargerKind({ operator: 'Bounce Infinity' })).toBe('ev2w');
    // Tags win over names, and a place name that merely contains a network's letters doesn't count.
    expect(chargerKind({ name: 'Ather Grid', motorcar: 'yes' })).toBe('ev');
    expect(chargerKind({ name: 'BESCOM', motorcar: 'no' })).toBe('ev2w');
    expect(chargerKind({ name: 'KSEB', scooter: 'yes' })).toBe('ev2w');
    expect(chargerKind({ name: 'Vidarbha EV Hub' })).toBe('ev');
    // The index carries no tags, so older tiles are split by name when read.
    expect(decodeStop([1, 1297000, 7759000, 'e', 'Sun Mobility', ''])?.kind).toBe('ev2w');
    expect(decodeStop([2, 1297000, 7759000, 'e', 'ChargeZone', ''])?.kind).toBe('ev');
    expect(stopFromFeature(point(9, 77.59, 12.97, { amenity: 'charging_station', name: 'Ather Grid' }))?.kind).toBe('ev2w');
  });
});
