import L from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import { fetchCurrentWind } from '../api/wind';
import { subscribeTheme } from '../lib/theme';
import { isAbort } from '../lib/http';
import { buildField, contains, gridPoints, sampleField, type Bounds, type WindField } from '../lib/windField';

export type WindStatus = 'off' | 'loading' | 'live' | 'error';

// Each sample is one metered forecast call, and the field is interpolated between them, so a coarse
// grid looks the same: 7 x 4 = 28 calls per fetch.
const NX = 7;
const NY = 4;
/** Current wind updates every 15 minutes: a field fetched in that time is reused for any view it covers. */
const FRESH_MS = 15 * 60_000;
const recent: { bounds: Bounds; zoom: number; field: WindField; at: number }[] = [];
/** Pixel cell for the screen-space velocity grid. */
const CELL = 8;
/** Pixels per frame per km/h: a visual scale, not a physical one. */
const SPEED_SCALE = 0.032;
const MAX_AGE = 45;
/** Particles step at 30 fps (each step twice as long as at 60, so they cover the same ground). */
const FRAME_MS = 1000 / 30;
const STEP = 2;
/** With no one touching the map for this long, the particles settle into still streamlines. */
const IDLE_MS = 20_000;
/** Speed bands (km/h) and the palette entry each one uses. */
const BANDS: [number, string][] = [
  [12, '--ink-3'],
  [25, '--risk-0'],
  [40, '--risk-1'],
  [55, '--risk-2'],
  [Infinity, '--risk-3'],
];

function viewBounds(map: L.Map, pad: number): Bounds {
  const b = map.getBounds().pad(pad);
  return {
    south: Math.max(-80, b.getSouth()),
    north: Math.min(80, b.getNorth()),
    west: b.getWest(),
    east: b.getEast(),
  };
}

/**
 * Animated particles following the wind right now, drawn on a canvas in its own Leaflet pane
 * under the routes. Nothing is fetched until it's switched on; then one small batched request per
 * settled view. It runs at 30 fps, pauses while the map moves, and stills itself after 20 s without
 * interaction or while the page is hidden.
 */
export function useWindLayer(map: L.Map | null, enabled: boolean, opacity: number): WindStatus {
  const [status, setStatus] = useState<WindStatus>('off');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const opacityRef = useRef(opacity);

  useEffect(() => {
    opacityRef.current = opacity;
    if (canvasRef.current) canvasRef.current.style.opacity = String(opacity);
  }, [opacity]);

  useEffect(() => {
    if (!map || !enabled) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const pane = map.getPane('wind') ?? map.createPane('wind');
    pane.style.zIndex = '350';
    pane.style.pointerEvents = 'none';
    const canvas = L.DomUtil.create('canvas', 'lw-wind', pane);
    canvas.style.opacity = String(opacityRef.current);
    canvasRef.current = canvas;
    const ctx = canvas.getContext('2d')!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    let field: WindField | null = null;
    let fetched: { bounds: Bounds; zoom: number } | null = null;
    let grid: Float32Array | null = null; // [vx, vy, speed] per cell
    let gw = 0;
    let gh = 0;
    let particles: { x: number; y: number; age: number }[] = [];
    let moving = false;
    let frame = 0;
    let lastFrame = 0;
    let lastTouch = performance.now();
    let paused = false;
    let ctrl: AbortController | null = null;
    let debounce = 0;
    const colors = () => {
      const css = getComputedStyle(document.documentElement);
      return BANDS.map(([, v]) => css.getPropertyValue(v).trim());
    };
    let palette = colors();

    const size = () => map.getSize();

    const rebuild = () => {
      const { x: w, y: h } = size();
      L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      palette = colors();
      if (!field) return;
      gw = Math.ceil(w / CELL) + 1;
      gh = Math.ceil(h / CELL) + 1;
      grid = new Float32Array(gw * gh * 3);
      for (let gy = 0; gy < gh; gy++) {
        for (let gx = 0; gx < gw; gx++) {
          const ll = map.containerPointToLatLng([gx * CELL, gy * CELL]);
          const uv = sampleField(field, ll.lat, ll.lng);
          const k = (gy * gw + gx) * 3;
          if (!uv) {
            grid[k + 2] = -1;
            continue;
          }
          grid[k] = uv[0] * SPEED_SCALE;
          grid[k + 1] = -uv[1] * SPEED_SCALE; // north is up the screen
          grid[k + 2] = Math.hypot(uv[0], uv[1]);
        }
      }
      const count = Math.min(2400, Math.round((w * h) / 420));
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        age: Math.floor(Math.random() * MAX_AGE),
      }));
      if (reduced || paused) drawStatic();
    };

    const velocity = (x: number, y: number) => {
      if (!grid) return null;
      const gx = Math.round(x / CELL);
      const gy = Math.round(y / CELL);
      if (gx < 0 || gy < 0 || gx >= gw || gy >= gh) return null;
      const k = (gy * gw + gx) * 3;
      return grid[k + 2]! < 0 ? null : grid.subarray(k, k + 3);
    };

    const band = (speed: number) => BANDS.findIndex(([max]) => speed < max);

    /** Reduced motion: still streamlines instead of moving particles. */
    function drawStatic() {
      const { x: w, y: h } = size();
      ctx.clearRect(0, 0, w, h);
      ctx.lineWidth = 1.1;
      ctx.globalAlpha = 0.55;
      for (const p of particles.slice(0, 700)) {
        let { x, y } = p;
        const v0 = velocity(x, y);
        if (!v0) continue;
        ctx.strokeStyle = palette[band(v0[2]!)]!;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let s = 0; s < 22; s++) {
          const v = velocity(x, y);
          if (!v) break;
          x += v[0]! * 3;
          y += v[1]! * 3;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    const tick = (now: number) => {
      if (document.hidden || now - lastTouch > IDLE_MS) {
        pause();
        return;
      }
      frame = requestAnimationFrame(tick);
      if (moving || !grid || now - lastFrame < FRAME_MS - 2) return;
      lastFrame = now;
      const { x: w, y: h } = size();
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = 'rgba(0,0,0,0.85)';
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
      ctx.lineWidth = 1.25;
      ctx.lineCap = 'round';
      const paths = BANDS.map(() => new Path2D());
      for (const p of particles) {
        const v = p.age < MAX_AGE ? velocity(p.x, p.y) : null;
        if (!v) {
          p.x = Math.random() * w;
          p.y = Math.random() * h;
          p.age = 0;
          continue;
        }
        const nx = p.x + v[0]! * STEP;
        const ny = p.y + v[1]! * STEP;
        const path = paths[band(v[2]!)]!;
        path.moveTo(p.x, p.y);
        path.lineTo(nx, ny);
        p.x = nx;
        p.y = ny;
        p.age++;
      }
      paths.forEach((path, i) => {
        ctx.strokeStyle = palette[i]!;
        ctx.stroke(path);
      });
    };

    /** Still streamlines in place of moving particles, until the map is touched again. */
    function pause() {
      if (paused) return;
      paused = true;
      cancelAnimationFrame(frame);
      frame = 0;
      if (grid) drawStatic();
    }
    const wake = () => {
      lastTouch = performance.now();
      if (reduced || !paused || document.hidden) return;
      paused = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      frame = requestAnimationFrame(tick);
    };
    const onVisibility = () => (document.hidden ? pause() : wake());

    const load = () => {
      const view = viewBounds(map, 0);
      const zoom = map.getZoom();
      if (fetched && contains(fetched.bounds, view) && Math.abs(fetched.zoom - zoom) < 1.5) {
        rebuild();
        return;
      }
      // Seen this part of the map lately (back to the overview, another route nearby)? No request.
      const now = Date.now();
      const hit = recent.find((r) => now - r.at < FRESH_MS && contains(r.bounds, view) && Math.abs(r.zoom - zoom) < 1.5);
      if (hit) {
        field = hit.field;
        fetched = { bounds: hit.bounds, zoom: hit.zoom };
        setStatus('live');
        rebuild();
        return;
      }
      // Fetch well past the edges, so ordinary panning stays inside what's already loaded.
      const target = viewBounds(map, 0.5);
      ctrl?.abort();
      ctrl = new AbortController();
      setStatus('loading');
      fetchCurrentWind(gridPoints(target, NX, NY), ctrl.signal)
        .then((samples) => {
          field = buildField(target, NX, NY, samples);
          fetched = { bounds: target, zoom };
          recent.unshift({ bounds: target, zoom, field, at: Date.now() });
          recent.length = Math.min(recent.length, 6);
          setStatus('live');
          rebuild();
        })
        .catch((err) => {
          if (!isAbort(err)) setStatus('error');
        });
    };

    const onMoveStart = () => {
      moving = true;
      wake();
    };
    const onZoomStart = () => {
      moving = true;
      wake();
      canvas.style.opacity = '0';
    };
    const onMoveEnd = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      moving = false;
      canvas.style.opacity = String(opacityRef.current);
      rebuild();
      window.clearTimeout(debounce);
      debounce = window.setTimeout(load, 450);
    };

    map.on('movestart', onMoveStart);
    map.on('zoomstart', onZoomStart);
    map.on('moveend', onMoveEnd);
    map.on('resize', onMoveEnd);
    map.on('mousemove', wake);
    map.getContainer().addEventListener('pointerdown', wake);
    document.addEventListener('visibilitychange', onVisibility);
    // Appearance can change from the system or from settings: re-read the palette either way.
    const offScheme = subscribeTheme(() => {
      palette = colors();
    });

    rebuild();
    load();
    if (!reduced) frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(debounce);
      ctrl?.abort();
      map.off('movestart', onMoveStart);
      map.off('zoomstart', onZoomStart);
      map.off('moveend', onMoveEnd);
      map.off('resize', onMoveEnd);
      map.off('mousemove', wake);
      map.getContainer().removeEventListener('pointerdown', wake);
      document.removeEventListener('visibilitychange', onVisibility);
      offScheme();
      canvas.remove();
      canvasRef.current = null;
      setStatus('off');
    };
  }, [map, enabled]);

  return enabled ? status : 'off';
}
