import L from 'leaflet';
import { useMotionValue } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MiniAuto } from '../brand/MiniAuto';
import { freeRect, prefersReducedMotion, type MapPadding } from './camera';
import { approach, autoPose, pointAlong } from './routeGeometry';

const W = 40;
/** The drawing is 220 by 150 with the road at y = 146. */
const H = Math.round((W * 150) / 220);
/** How far either side of the auto to read the road's heading, in screen px. */
const LOOK_PX = 14;
/** Following: the auto may wander this share of the free view from its centre before the camera chases. */
const DEADZONE = 0.28;

interface RoutePlayheadProps {
  map: L.Map;
  path: readonly [number, number][];
  pathKm: readonly number[];
  km: number;
  /** Keep the auto in view by panning after it (no zoom change). */
  follow: boolean;
  padding: MapPadding;
}

/** Screen px per km at a latitude and zoom (Web Mercator). */
function pxPerKm(lat: number, zoom: number): number {
  const metresPerPx = (40_075_016.686 * Math.cos((lat * Math.PI) / 180)) / 2 ** (zoom + 8);
  return 1000 / metresPerPx;
}

/**
 * "Where you'll be": the mini auto parked on the selected route at a km, nose along the road. It
 * drives between updates along the line (not across corners), and keeps itself in view.
 */
export function RoutePlayhead({ map, path, pathKm, km, follow, padding }: Readonly<RoutePlayheadProps>) {
  const [host] = useState(() => document.createElement('span'));
  const tiltEl = useRef<HTMLSpanElement>(null);
  const travel = useMotionValue(0);
  const [flip, setFlip] = useState(false);
  const marker = useRef<L.Marker | null>(null);
  const shown = useRef<number | null>(null);
  const target = useRef(km);
  const live = useRef({ follow, padding, path, pathKm });
  const kick = useRef<() => void>(() => undefined);

  useEffect(() => {
    live.current = { follow, padding, path, pathKm };
  }, [follow, padding, path, pathKm]);

  useEffect(() => {
    const m = L.marker(pointAlong(path, pathKm, target.current), {
      icon: L.divIcon({ className: 'lw-playhead', html: host, iconSize: [W, H], iconAnchor: [W / 2, H - 1] }),
      interactive: false,
      keyboard: false,
      zIndexOffset: 1400,
    }).addTo(map);
    marker.current = m;
    shown.current = null;

    let raf = 0;
    let last = 0;
    let tilt = 0;
    let facing = false;
    let dragging = false;
    const onDragStart = () => {
      dragging = true;
    };
    const onDragEnd = () => {
      dragging = false;
    };
    map.on('dragstart', onDragStart);
    map.on('dragend', onDragEnd);

    const place = (at: number, dt: number, reduce: boolean) => {
      const { path: p, pathKm: pk } = live.current;
      const ll = pointAlong(p, pk, at);
      m.setLatLng(ll);
      const d = LOOK_PX / pxPerKm(ll[0], map.getZoom());
      const a = map.latLngToLayerPoint(pointAlong(p, pk, at - d));
      const b = map.latLngToLayerPoint(pointAlong(p, pk, at + d));
      const pose = autoPose(b.x - a.x, b.y - a.y, facing);
      if (pose.flip !== facing) {
        facing = pose.flip;
        setFlip(facing);
      }
      tilt = reduce ? pose.tilt : approach(tilt, pose.tilt, dt, 90);
      if (tiltEl.current) tiltEl.current.style.transform = `rotate(${tilt.toFixed(2)}deg)`;
      return ll;
    };

    /** Pan so the auto is back inside the dead zone; returns whether the camera still has ground to cover. */
    const chase = (ll: [number, number], reduce: boolean): boolean => {
      if (dragging) return false;
      const r = freeRect(map, live.current.padding);
      const p = map.latLngToContainerPoint(ll);
      const c = r.getCenter();
      const size = r.getSize();
      const hx = (size.x * DEADZONE) / 2;
      const hy = (size.y * DEADZONE) / 2;
      const dx = p.x < c.x - hx ? p.x - (c.x - hx) : p.x > c.x + hx ? p.x - (c.x + hx) : 0;
      const dy = p.y < c.y - hy ? p.y - (c.y - hy) : p.y > c.y + hy ? p.y - (c.y + hy) : 0;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return false;
      const k = reduce ? 1 : 0.14;
      map.panBy([dx * k, dy * k], { animate: false });
      return !reduce;
    };

    /** Not following: only bring it back when it has left the free view, centred, in one move. */
    const reveal = (ll: [number, number], reduce: boolean) => {
      const r = freeRect(map, live.current.padding).pad(-0.04);
      const p = map.latLngToContainerPoint(ll);
      if (r.contains(p)) return;
      const c = r.getCenter();
      map.panBy([p.x - c.x, p.y - c.y], { animate: !reduce, duration: 0.5 });
    };

    const step = (now: number) => {
      raf = 0;
      const reduce = prefersReducedMotion();
      const dt = last ? Math.min(64, now - last) : 16;
      last = now;
      const from = shown.current ?? target.current;
      const next = reduce ? target.current : approach(from, target.current, dt, 140);
      const before = map.latLngToLayerPoint(pointAlong(live.current.path, live.current.pathKm, from));
      const ll = place(next, dt, reduce);
      const after = map.latLngToLayerPoint(ll);
      travel.set(travel.get() + Math.sign(next - from) * before.distanceTo(after));
      shown.current = next;
      const chasing = live.current.follow ? chase(ll, reduce) : false;
      if (next !== target.current || chasing) raf = requestAnimationFrame(step);
      else last = 0;
    };

    kick.current = () => {
      if (!raf) raf = requestAnimationFrame(step);
      if (!live.current.follow) {
        const ll = pointAlong(live.current.path, live.current.pathKm, target.current);
        reveal(ll, prefersReducedMotion());
      }
    };
    // Zooming changes how the road leans on screen.
    const repose = () => {
      if (shown.current !== null) place(shown.current, 16, true);
    };
    map.on('zoomend', repose);
    kick.current();

    return () => {
      cancelAnimationFrame(raf);
      map.off('dragstart', onDragStart);
      map.off('dragend', onDragEnd);
      map.off('zoomend', repose);
      m.remove();
      marker.current = null;
      kick.current = () => undefined;
    };
    // Made once per map and route: km, follow and padding are fed through refs.
  }, [map, host, path, pathKm, travel]);

  useEffect(() => {
    target.current = km;
    kick.current();
  }, [km, follow]);

  return createPortal(
    <span className="lw-playhead-body">
      <span ref={tiltEl} className="lw-playhead-tilt">
        <MiniAuto width={W} travel={travel} flip={flip} />
      </span>
      <i className="lw-playhead-dot" />
    </span>,
    host,
  );
}
