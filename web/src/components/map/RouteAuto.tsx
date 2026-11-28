import L from 'leaflet';
import { useMotionValue, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { sfx } from '../../sound';
import { MiniAuto } from '../brand/MiniAuto';

const W = 46;
/** The drawing is 220 by 150 with the road at y = 146. */
const H = Math.round((W * 150) / 220);
/** How far back to look when deciding which way it faces, in px, so a zigzag doesn't make it flicker. */
const LOOK_BACK_PX = 26;

interface RouteAutoProps {
  map: L.Map;
  /** The route, [lat, lng]. */
  path: readonly [number, number][];
  /** How long the route takes to draw itself, in seconds: the auto keeps pace with the line. */
  seconds: number;
  /** Called once it has pulled out of sight, so the playhead can take over. */
  onDone?: () => void;
}

/**
 * The reveal's auto, on the map: when a plan arrives it drives the chosen route from start to
 * destination in step with the line drawing itself, so it looks like the auto drew it. At the end it
 * honks and pulls out of sight. Reduced motion: it doesn't appear.
 */
export function RouteAuto({ map, path, seconds, onDone }: Readonly<RouteAutoProps>) {
  const reduce = useReducedMotion();
  const travel = useMotionValue(0);
  // The marker's own element, made once: the auto is rendered into it.
  const [host] = useState(() => document.createElement('span'));
  const [flip, setFlip] = useState(false);
  const [honk, setHonk] = useState(0);
  const done = useRef(onDone);

  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  useEffect(() => {
    if (reduce || path.length < 2) return;
    // Distance along the route in screen px. Ratios don't change with zoom, so positions are
    // interpolated in lat/lng from these fractions and stay right if the camera moves mid-drive.
    const px = path.map((p) => map.latLngToLayerPoint(p));
    const cum = [0];
    for (let i = 1; i < px.length; i++) cum.push(cum[i - 1]! + px[i]!.distanceTo(px[i - 1]!));
    const total = cum[cum.length - 1]! || 1;

    const at = (d: number): { lat: number; lng: number; x: number } => {
      let lo = 0;
      let hi = cum.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (cum[mid]! <= d) lo = mid;
        else hi = mid;
      }
      const span = cum[hi]! - cum[lo]! || 1;
      const u = Math.min(1, Math.max(0, (d - cum[lo]!) / span));
      const a = path[lo]!;
      const b = path[hi]!;
      return { lat: a[0] + (b[0] - a[0]) * u, lng: a[1] + (b[1] - a[1]) * u, x: px[lo]!.x + (px[hi]!.x - px[lo]!.x) * u };
    };

    const marker = L.marker(path[0]!, {
      icon: L.divIcon({ className: 'lw-auto', html: host, iconSize: [W, H], iconAnchor: [W / 2, H - 1] }),
      interactive: false,
      keyboard: false,
      zIndexOffset: 1500,
    }).addTo(map);
    const el = marker.getElement() ?? null;

    let facing = false;
    let raf = 0;
    const timers: number[] = [];
    const start = performance.now();
    const step = (now: number) => {
      const u = Math.min(1, (now - start) / (seconds * 1000));
      const d = u * total;
      const here = at(d);
      marker.setLatLng([here.lat, here.lng]);
      travel.set(d);
      const back = at(Math.max(0, d - LOOK_BACK_PX));
      const dx = here.x - back.x;
      if (Math.abs(dx) > 3 && dx < 0 !== facing) {
        facing = dx < 0;
        setFlip(facing);
      }
      if (u < 1) {
        raf = requestAnimationFrame(step);
        return;
      }
      setHonk(1);
      sfx.horn();
      timers.push(
        window.setTimeout(() => el?.classList.add('lw-auto-out'), 1500),
        window.setTimeout(() => {
          marker.remove();
          done.current?.();
        }, 2100),
      );
    };
    raf = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(raf);
      for (const t of timers) window.clearTimeout(t);
      marker.remove();
    };
  }, [map, path, seconds, reduce, travel, host]);

  if (reduce) return null;
  return createPortal(<MiniAuto width={W} travel={travel} flip={flip} honk={honk} />, host);
}
