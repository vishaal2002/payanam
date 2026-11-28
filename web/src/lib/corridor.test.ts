import { describe, expect, it } from 'vitest';
import { tilesAlong } from './corridor';
import { tintStyle, type MapStyle } from '../map/payanamStyle';

describe('corridor tiles', () => {
  it('covers the tiles a route crosses, without repeating one', () => {
    const urls = tilesAlong(
      [
        [28.61, 77.21],
        [26.91, 75.79],
      ],
      'https://tiles.example/{z}/{x}/{y}.pbf',
      { zooms: [6], max: 50 },
    );
    expect(urls.length).toBeGreaterThan(1);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls.every((u) => u.startsWith('https://tiles.example/6/'))).toBe(true);
  });

  it('stops at the cap', () => {
    const urls = tilesAlong(
      [
        [8, 68],
        [35, 97],
      ],
      'https://tiles.example/{z}/{x}/{y}.pbf',
      { zooms: [6, 8, 10, 12], max: 12 },
    );
    expect(urls).toHaveLength(12);
  });
});

describe('payanam map style', () => {
  const style: MapStyle = {
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#fff' } },
      { id: 'highway_motorway_inner', type: 'line', paint: { 'line-color': '#fff', 'line-width': 2 } },
      { id: 'highway_major_inner', type: 'line', paint: { 'line-color': '#fff' } },
      { id: 'label_city', type: 'symbol', paint: { 'text-color': '#666', 'text-halo-color': '#fff' }, layout: { 'text-field': ['get', 'name'] } },
      { id: 'highway-shield-non-us', type: 'symbol', layout: { 'text-field': ['get', 'ref'] } },
      { id: 'highway_motorway_casing', type: 'line', paint: { 'line-color': '#fff' } },
    ],
  };

  it('paints the land sage, the roads stone, and national highways with a milestone-yellow edge', () => {
    const tinted = tintStyle(style, 'light');
    expect(tinted.layers[0]!.paint!['background-color']).toBe('#e6e8e3');
    expect(tinted.layers[1]!.paint!['line-color']).toBe('#f2f3ef');
    expect(tinted.layers[1]!.paint!['line-width']).toBe(2);
    const edge = tinted.layers[5]!.paint!['line-color'] as unknown[];
    expect(edge).toContain('#d8cfae');
    // Roads never wear a risk hue: the low-risk green belongs to the route.
    expect(JSON.stringify(tinted)).not.toContain('#1f6b32');
    expect(tinted.layers[3]!.paint!['text-color']).toBe('#101315');
    expect(JSON.stringify(tinted.layers[3]!.layout!['text-field'])).toContain('name:ta');
    expect(JSON.stringify(tinted.layers[4]!.layout!['text-field'])).toContain('ref');
  });
});
