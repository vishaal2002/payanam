/** Camera helpers: the free part of the map beside the panels, and moves that respect reduced motion. */
import L from 'leaflet';

export interface MapPadding {
  topLeft: [number, number];
  bottomRight: [number, number];
}

const REDUCE = '(prefers-reduced-motion: reduce)';

/** Read at the moment of the move, so a change in system settings applies to the next flight. */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia(REDUCE).matches;
}

/** The part of the map container (px) not covered by panels, never smaller than a third of each side. */
export function freeRect(map: L.Map, padding: MapPadding): L.Bounds {
  const size = map.getSize();
  const span = (total: number, a: number, b: number): [number, number] => {
    if (total - a - b >= total / 3) return [a, total - b];
    const k = (total * (2 / 3)) / (a + b || 1);
    return [a * k, total - b * k];
  };
  const [x0, x1] = span(size.x, padding.topLeft[0], padding.bottomRight[0]);
  const [y0, y1] = span(size.y, padding.topLeft[1], padding.bottomRight[1]);
  return L.bounds([x0, y0], [x1, y1]);
}

/** Leaflet fit options for a padding, with the flight turned off under reduced motion. */
export function fitOptions(padding: MapPadding, duration: number): L.FitBoundsOptions {
  return { paddingTopLeft: padding.topLeft, paddingBottomRight: padding.bottomRight, duration, animate: !prefersReducedMotion() };
}

/** Whether a lat/lng box sits fully inside the free part of the map. */
export function fitsFreeView(map: L.Map, padding: MapPadding, bounds: L.LatLngBounds): boolean {
  const r = freeRect(map, padding);
  return r.contains(map.latLngToContainerPoint(bounds.getNorthWest())) && r.contains(map.latLngToContainerPoint(bounds.getSouthEast()));
}
