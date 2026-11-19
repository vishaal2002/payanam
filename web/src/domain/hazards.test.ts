import { describe, expect, it } from 'vitest';
import {
  cycloneTiming,
  cyclonesNear,
  etaFromReadings,
  hazardsOnRoute,
  parseCycloneGeometry,
  parseEvents,
  type CycloneGeometry,
} from './hazards';

const H = 3_600_000;
const NOW = Date.parse('2026-11-19T12:00:00Z');

/** A straight road due north along 85°E from 15°N to 17°N (about 222 km), a vertex every ~1.1 km. */
function road() {
  const path: [number, number][] = [];
  const pathKm: number[] = [];
  for (let i = 0; i <= 200; i++) {
    path.push([15 + i * 0.01, 85]);
    pathKm.push(i * 1.1119);
  }
  return { path, pathKm, distanceKm: pathKm.at(-1)! };
}

/** A square ring centred at (lng, lat), half-width `d` degrees. */
const square = (lng: number, lat: number, d: number) => [
  [lng - d, lat - d],
  [lng + d, lat - d],
  [lng + d, lat + d],
  [lng - d, lat + d],
  [lng - d, lat - d],
];

function event(type: string, id: number, alert: string, lng: number, lat: number, extra: Record<string, unknown> = {}) {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lng, lat] },
    properties: {
      eventtype: type,
      eventid: id,
      episodeid: 3,
      name: `${type} ${id}`,
      alertlevel: alert,
      iscurrent: 'true',
      fromdate: '2026-11-18T00:00:00',
      todate: '2026-11-20T00:00:00',
      severitydata: { severitytext: 'Test severity' },
      url: { report: `https://www.gdacs.org/report.aspx?eventid=${id}` },
      ...extra,
    },
  };
}

const poly = (cls: string, label: string, ring: number[][], date = '2026-11-19T12:00:00') => ({
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: [ring] },
  properties: { Class: cls, polygonlabel: label, polygondate: date },
});

describe('parseEvents', () => {
  it('keeps current events, reads GDACS dates as UTC, drops malformed and past ones', () => {
    const list = parseEvents({
      features: [
        event('TC', 1, 'Orange', 85.3, 16),
        event('FL', 2, 'Red', 80, 20, { iscurrent: 'false' }),
        event('XX', 3, 'Red', 80, 20),
        { type: 'Feature', geometry: null, properties: { eventtype: 'EQ', alertlevel: 'Red', iscurrent: 'true' } },
      ],
    });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'TC1', kind: 'cyclone', alert: 'Orange', lat: 16, lng: 85.3, episodeId: 3 });
    expect(list[0]!.fromMs).toBe(Date.parse('2026-11-18T00:00:00Z'));
    expect(parseEvents(null)).toEqual([]);
  });
});

describe('parseCycloneGeometry', () => {
  it('splits the path swath from timed zones, keeps empty timed zones as markers, keeps the forecast track and cone', () => {
    const geo = parseCycloneGeometry({
      features: [
        poly('Poly_Green', '60 km/h', square(85, 16, 1)),
        poly('Poly_Green', '20/11 00:00', square(85, 16.5, 0.5), '2026-11-20T00:00:00'),
        poly('Poly_Green', '19/11 12:00', square(85, 15.5, 0.5), '2026-11-19T12:00:00'),
        poly('Poly_Orange', '19/11 12:00', square(85, 15.5, 0), '2026-11-19T12:00:00'),
        poly('Poly_Cones', 'Uncertainty Cones', square(85, 17, 0.5)),
        { type: 'Feature', geometry: { type: 'LineString', coordinates: [[85, 15], [85, 17]] }, properties: { forecast: true } },
        { type: 'Feature', geometry: { type: 'LineString', coordinates: [[87, 12], [86, 14]] }, properties: { forecast: false } },
      ],
    });
    expect(geo.swath.map((z) => z.label)).toEqual(['60 km/h']);
    const t12 = Date.parse('2026-11-19T12:00:00Z');
    expect(geo.timed.map((z) => [z.atMs, z.band, z.rings.length])).toEqual([
      [t12, 'Green', 1],
      [t12, 'Orange', 0],
      [Date.parse('2026-11-20T00:00:00Z'), 'Green', 1],
    ]);
    expect(geo.timed[1]!.label).toBe('90 km/h');
    expect(geo.track).toHaveLength(1);
    expect(geo.cone).toHaveLength(1);
  });
});

describe('hazardsOnRoute', () => {
  const j = road();
  const tc = parseEvents({ features: [event('TC', 10, 'Orange', 86, 16)] });

  it('marks the stretch inside the strongest wind zone the road crosses', () => {
    const geo: CycloneGeometry = parseCycloneGeometry({
      features: [poly('Poly_Green', '60 km/h', square(85, 16, 0.5)), poly('Poly_Orange', '90 km/h', square(85, 16, 0.2))],
    });
    const [h] = hazardsOnRoute(j, tc, new Map([['TC10', geo]]), NOW);
    expect(h).toMatchObject({ kind: 'cyclone', onRoute: true, level: 3, band: { alert: 'Orange', label: '90 km/h' }, distanceKm: 0 });
    // Green zone spans 15.5 to 16.5 N: about km 55 to km 167.
    expect(h!.fromKm).toBeGreaterThan(50);
    expect(h!.fromKm).toBeLessThan(60);
    expect(h!.toKm).toBeGreaterThan(160);
    expect(h!.toKm).toBeLessThan(170);
  });

  it('reports a storm whose forecast track passes close but whose zones miss, at a low level', () => {
    const geo = parseCycloneGeometry({
      features: [
        poly('Poly_Green', '60 km/h', square(86.5, 16, 0.3)),
        { type: 'Feature', geometry: { type: 'LineString', coordinates: [[86, 14], [86, 18]] }, properties: { forecast: true } },
      ],
    });
    const [h] = hazardsOnRoute(j, tc, new Map([['TC10', geo]]), NOW);
    expect(h).toMatchObject({ onRoute: false, level: 1 });
    expect(h!.distanceKm).toBeGreaterThan(100);
    expect(h!.distanceKm).toBeLessThan(110);
  });

  it('drops a storm whose track stays far away', () => {
    const far = parseCycloneGeometry({
      features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: [[89, 14], [89, 18]] }, properties: { forecast: true } }],
    });
    expect(hazardsOnRoute(j, tc, new Map([['TC10', far]]), NOW)).toEqual([]);
  });

  it("says so when a storm's zones couldn't be read, using the distance from its centre", () => {
    const [h] = hazardsOnRoute(j, tc, new Map([['TC10', null]]), NOW);
    expect(h).toMatchObject({ zonesUnread: true, onRoute: false, level: 2 });
    expect(h!.distanceKm).toBeGreaterThan(100);
  });

  it('applies each kind its own distance and alert rule, most serious first', () => {
    const events = parseEvents({
      features: [
        event('FL', 1, 'Red', 85.3, 16), // ~32 km away: counts
        event('FL', 2, 'Green', 85.1, 16), // green flood: ignored
        event('WF', 3, 'Green', 85.1, 15.5), // ~11 km: counts
        event('WF', 4, 'Green', 85.5, 15.5), // ~54 km: too far for a fire
        event('EQ', 5, 'Orange', 85.5, 16.5, { fromdate: '2026-11-10T00:00:00' }), // too old
        event('EQ', 6, 'Orange', 85.5, 16.5, { fromdate: '2026-11-18T06:00:00' }), // counts
        event('DR', 7, 'Red', 85, 16), // drought: never
      ],
    });
    const list = hazardsOnRoute(j, events, new Map(), NOW);
    expect(list.map((h) => h.id)).toEqual(['FL1', 'EQ6', 'WF3']);
    expect(list[0]).toMatchObject({ level: 3, onRoute: true });
    expect(list[2]!.fromKm).toBeLessThan(list[2]!.toKm);
  });

  it('ignores cyclones nobody fetched zones for, and picks the ones near enough to fetch', () => {
    const events = parseEvents({ features: [event('TC', 10, 'Orange', 86, 16), event('TC', 11, 'Red', 120, 16)] });
    expect(hazardsOnRoute(j, events, new Map(), NOW)).toEqual([]);
    expect(cyclonesNear(j, events).map((e) => e.id)).toEqual(['TC10']);
  });
});

describe('cycloneTiming', () => {
  const j = road();
  const geo = parseCycloneGeometry({
    features: [
      // At 12:00 the zone covers the south of the road; by 00:00 it has moved north.
      poly('Poly_Green', '19/11 12:00', square(85, 15.3, 0.3), '2026-11-19T12:00:00'),
      poly('Poly_Green', '20/11 00:00', square(85, 16.7, 0.3), '2026-11-20T00:00:00'),
    ],
  });
  const steady = (departMs: number) => (km: number) => departMs + (km / 60) * H;

  it('finds the first point inside a zone at the hour you pass it', () => {
    const t = cycloneTiming(geo, j, steady(NOW));
    expect(t.kind).toBe('in-zone');
    if (t.kind === 'in-zone') {
      expect(t.km).toBe(0);
      expect(t.band).toBe('Green');
      expect(t.label).toBe('60 km/h');
    }
  });

  it('reads each stretch against forecast times within six hours of when you pass it', () => {
    // Leave at 18:00: the south is reached by 19:00, six hours from the 12:00 zone that covers it.
    expect(cycloneTiming(geo, j, steady(NOW + 6 * H)).kind).toBe('in-zone');
    // Leave at 08:00 next day: no zone time within six hours of any exposed stretch, so unknown, never clear.
    expect(cycloneTiming(geo, j, steady(NOW + 20 * H)).kind).toBe('unknown');
  });

  it('is clear when the exposed stretches are reached inside the forecast times but outside the zones', () => {
    // A road that only touches the 12:00 zone in the south, driven at 00:00 when the zone has moved on.
    const southOnly = parseCycloneGeometry({
      features: [
        poly('Poly_Green', '19/11 12:00', square(85, 15.3, 0.3), '2026-11-19T12:00:00'),
        poly('Poly_Green', '20/11 12:00', square(88, 18, 0.3), '2026-11-20T12:00:00'),
      ],
    });
    expect(cycloneTiming(southOnly, j, steady(NOW + 18 * H)).kind).toBe('clear');
  });

  it('reads an empty zone as no winds of that band at that hour', () => {
    const fading = parseCycloneGeometry({
      features: [
        poly('Poly_Green', '19/11 12:00', square(85, 15.3, 0.3), '2026-11-19T12:00:00'),
        poly('Poly_Green', '20/11 12:00', square(85, 15.3, 0), '2026-11-20T12:00:00'),
      ],
    });
    // The south is passed around 08:00 next day, four hours from a time with no zone at all.
    expect(cycloneTiming(fading, j, steady(NOW + 20 * H)).kind).toBe('clear');
  });

  it('is unknown with no timed zones', () => {
    expect(cycloneTiming({ timed: [] }, j, steady(NOW)).kind).toBe('unknown');
  });
});

describe('etaFromReadings', () => {
  it('interpolates between checkpoints and clamps at the ends', () => {
    const eta = etaFromReadings([
      { checkpoint: { km: 0 }, etaMs: 0 },
      { checkpoint: { km: 100 }, etaMs: 2 * H },
    ]);
    expect(eta(50)).toBe(H);
    expect(eta(-5)).toBe(0);
    expect(eta(150)).toBe(2 * H);
    expect(etaFromReadings([])(10)).toBeNull();
  });
});
