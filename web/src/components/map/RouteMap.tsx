import { ArrowsInIcon, MinusIcon, PlusIcon } from '@phosphor-icons/react';
import L from 'leaflet';
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import { setWorkerUrl, type Map as GlMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre parses vector tiles in a worker. Bundled by Vite (with its shared code) and served
// from this site, so it works the same in dev and in the built app.
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Place } from '../../api/places';
import type { StopKind } from '../../api/stops';
import type { PlaceOnRoute } from '../../domain/story';
import { longestGap, supplyKey, type Supply, type TimedStop } from '../../domain/supply';
import { lensLevel, type Lens } from '../../domain/lenses';
import { config } from '../../config/env';
import { loadPayanamStyle, PLACE_LABELS, QUIET_LABELS, watchRelief } from '../../map/payanamStyle';
import { RISK_LEVELS, type RiskLevel } from '../../domain/modes';
import { FACTOR_LABEL } from '../../domain/verdict';
import type { Evaluation, Plan } from '../../domain/window';
import type { PauseAdvice } from '../../domain/pause';
import { useColorScheme } from '../../hooks/useColorScheme';
import { useWindLayer } from '../../hooks/useWindLayer';
import { clock, distance, rain, speed, temperature, type UnitSystem } from '../../lib/format';
import { resolveRiskColors } from '../../lib/riskStyle';
import { fitOptions, fitsFreeView, prefersReducedMotion, type MapPadding } from './camera';
import { selectStops, worstStretchKm, type StopRole } from './decisiveStops';
import { MapButton, WindToggle } from './MapControls';
import { homePadding, nearestKm, pointAlong } from './routeGeometry';
import { RouteAuto } from './RouteAuto';
import { RoutePlayhead } from './RoutePlayhead';

setWorkerUrl(mapWorkerUrl);

export type { MapPadding } from './camera';

/** A point the panel is talking about (a story line, a milestone), ringed on the map. */
export interface MapFocus {
  lat: number;
  lng: number;
}

/** "Where you'll be": the mini auto on the selected route at a km. */
export interface MapPlayhead {
  /** Distance along the selected journey, km. */
  km: number;
  /** Keep it in view by panning after it (a preview). Otherwise the map pans only if it leaves the view. */
  follow?: boolean;
}

/** The hour at the playhead, for the land's tint. */
export type SkyTone = 'night' | 'dawn' | 'day' | 'dusk';

interface RouteMapProps {
  plan: Plan | null;
  evaluation: Evaluation | null;
  /** Ends of a trip being planned, shown while routes load. */
  pending: { from: Place; to: Place } | null;
  onSelectJourney: (i: number) => void;
  units: UnitSystem;
  /** Space taken by panels floating over the map. */
  padding: MapPadding;
  /** Colour the route by one family of conditions, or everything. */
  lens: Lens;
  /** Fuel, charging, hospitals, food along the selected route, checked against their hours at your ETA. */
  stops: TimedStop[];
  /** The supply read for this departure: which stops count and where the gap is. Derived from `stops` when absent. */
  supply?: Supply | null;
  /** Landmarks from the "Along the way" story. */
  places: PlaceOnRoute[];
  /** Names for the trip's two ends. Shown as pills only where the basemap doesn't already name the place. */
  ends: { from: string; to: string; via?: { name: string; lat: number; lng: number }[] } | null;
  /** A suggested break being shown: a pause marker where you'd stop, with its times. */
  breakAt?: PauseAdvice | null;
  focus: MapFocus | null;
  /** Where the zoom, fit and wind controls sit (clear of the panels). */
  controls: CSSProperties;
  /** The mini auto at a km on the selected route; null or absent hides it. */
  playhead?: MapPlayhead | null;
  /** The km under the pointer while it moves along the selected route, or null when it leaves. */
  onRouteHover?: (km: number | null) => void;
  /** Tint the land toward the hour at the playhead. Absent: no tint. */
  skyTone?: SkyTone | null;
}

/** The subcontinent, framed in whatever space the panels leave before a trip is chosen. */
const INDIA = L.latLngBounds([6.5, 68.2], [35.6, 97.4]);

/** India first: the map opens on the subcontinent unless a trip says otherwise. */
const INITIAL_VIEW = { center: [22.6, 79.2] as [number, number], zoom: 5 };

/** The route draws itself over this long, and the auto drives it at the same pace. */
const DRAW_S = 1.8;
/** Departure changes crossfade the route's colours over this long. */
const XFADE_MS = 240;
/** Ticks open into pins from this zoom. */
const PIN_ZOOM = 11;
/** The pointer counts as on the route within this many px of it. */
const HOVER_PX = 14;
const WIND_KEY = 'payanam.wind';

interface Run {
  level: RiskLevel | null;
  points: [number, number][];
  startKm: number;
  endKm: number;
}

/** Split the selected route into runs that share a checkpoint's risk level. */
function riskRuns(plan: Plan, e: Evaluation, lens: Lens): Run[] {
  const j = plan.journeys[e.journeyIndex]!;
  const cps = j.checkpoints;
  const bounds = cps.map((cp, i) => (i < cps.length - 1 ? (cp.km + cps[i + 1]!.km) / 2 : Infinity));
  const runs: Run[] = [];
  let ci = 0;
  for (let v = 0; v < j.path.length; v++) {
    while (j.pathKm[v]! > bounds[ci]! && ci < cps.length - 1) ci++;
    const level = lensLevel(e.readings[ci]?.assessment ?? null, lens);
    const km = j.pathKm[v]!;
    const last = runs[runs.length - 1];
    if (last && last.level === level) {
      last.points.push(j.path[v]!);
      last.endKm = km;
    } else {
      const join = last?.points[last.points.length - 1];
      runs.push({ level, points: join ? [join, j.path[v]!] : [j.path[v]!], startKm: last?.endKm ?? 0, endKm: km });
    }
  }
  return runs;
}

const routeBounds = (plan: Plan) => L.latLngBounds(plan.journeys.flatMap((j) => j.path));

/** The draw-in in progress for a plan: when it began, and whether it animates at all. */
interface DrawClock {
  plan: Plan | null;
  startMs: number;
  animate: boolean;
}

/** Seconds until the drawing line reaches `frac` of the trip; null when nothing is drawing. */
function drawDelay(c: DrawClock, plan: Plan, frac: number): number | null {
  if (c.plan !== plan || !c.animate) return null;
  const elapsed = (performance.now() - c.startMs) / 1000;
  return elapsed > DRAW_S + 0.5 ? null : frac * DRAW_S - elapsed;
}

/** Animate an SVG polyline drawing itself from `start` to `end` (fractions), `offset` s into the draw. */
function drawOn(line: L.Polyline, start: number, end: number, offset: number) {
  const el = line.getElement() as SVGPathElement | undefined;
  if (!el) return;
  el.setAttribute('pathLength', '1');
  el.classList.add('lw-draw');
  // A negative delay starts the stroke part-drawn, so late layers join the line where it is.
  el.style.setProperty('--delay', `${start * DRAW_S - offset}s`);
  el.style.setProperty('--d', `${Math.max(0.05, (end - start) * DRAW_S)}s`);
}

/** Fade an element in as the line reaches it. */
function appearAt(el: Element | undefined | null, delay: number | null) {
  if (!el || delay === null || delay <= 0) return;
  el.classList.add('lw-fade-in');
  (el as HTMLElement).style.setProperty('--delay', `${delay}s`);
}

/** Interactive SVG paths take focus in some browsers: they aren't controls, so keep them out of the tab order. */
function untab(layer: L.Path) {
  const el = layer.getElement();
  el?.setAttribute('tabindex', '-1');
  el?.setAttribute('focusable', 'false');
}

const safe = (t: string) => t.replace(/[<>&"]/g, '');

const STOP_STYLE: Record<StopKind, { letter: string; title: string }> = {
  fuel: { letter: 'F', title: 'Fuel' },
  ev: { letter: 'E', title: 'EV charging' },
  ev2w: { letter: 'E', title: 'Scooter charging or battery swap' },
  hospital: { letter: 'H', title: 'Hospital' },
  food: { letter: 'D', title: 'Food' },
  toilets: { letter: 'T', title: 'Toilets' },
};

const SUPPLY_WORD: Record<Supply['key'], string> = { fuel: 'fuel', ev: 'charger', food: 'food' };

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z ]/g, '')
    .trim();

/**
 * Whether the basemap already prints this place's name near the point (so a pill would say it twice).
 * Null when the basemap can't be asked (no vector map, or it hasn't loaded).
 */
function basemapNames(gl: GlMap | null, lat: number, lng: number, name: string): boolean | null {
  if (!gl?.isStyleLoaded()) return null;
  const want = norm(name);
  if (want.length < 3) return false;
  const p = gl.project([lng, lat]);
  const layers = PLACE_LABELS.filter((id) => gl.getLayer(id));
  if (!layers.length) return null;
  const found = gl.queryRenderedFeatures(
    [
      [p.x - 60, p.y - 60],
      [p.x + 60, p.y + 60],
    ],
    { layers },
  );
  return found.some((f) =>
    ['name', 'name:latin', 'name_en', 'name:en', 'name_int'].some((k) => {
      const v = f.properties?.[k];
      if (typeof v !== 'string') return false;
      const got = norm(v);
      return got.length >= 3 && (got === want || got.includes(want) || want.includes(got));
    }),
  );
}

/** Keep a tooltip inside the map: Leaflet places it above its marker even at the very edge. */
function clampTooltip(map: L.Map, tooltip: L.Tooltip) {
  const el = tooltip.getElement();
  if (!el) return;
  el.style.marginLeft = '';
  el.style.marginTop = '';
  const box = el.getBoundingClientRect();
  const frame = map.getContainer().getBoundingClientRect();
  const inset = 10;
  const left = Math.max(frame.left, 0) + inset;
  const right = Math.min(frame.right, window.innerWidth) - inset;
  const top = Math.max(frame.top, 0) + inset;
  let dx = 0;
  if (box.left < left) dx = left - box.left;
  else if (box.right > right) dx = right - box.right;
  const dy = box.top < top ? top - box.top : 0;
  if (dx) el.style.marginLeft = `${dx}px`;
  if (dy) el.style.marginTop = `${dy}px`;
}

function readWind(): boolean {
  try {
    return localStorage.getItem(WIND_KEY) === 'on';
  } catch {
    return false;
  }
}

/** Land tints by hour, mixed into the basemap's background. Subtle on purpose: the sky is never a risk colour. */
const SKY: Record<'light' | 'dark', Record<SkyTone, string>> = {
  light: { night: '#d9dde0', dawn: '#e9e6df', day: '#e6e8e3', dusk: '#e8e2dc' },
  dark: { night: '#090c11', dawn: '#13141a', day: '#0d1117', dusk: '#14121a' },
};

export function RouteMap({
  plan,
  evaluation,
  pending,
  onSelectJourney,
  units,
  padding,
  lens,
  stops,
  supply = null,
  places,
  ends,
  focus,
  controls,
  breakAt = null,
  playhead = null,
  onRouteHover,
  skyTone = null,
}: Readonly<RouteMapProps>) {
  const el = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const tiles = useRef<L.Layer | null>(null);
  const gl = useRef<GlMap | null>(null);
  const pendingLayer = useRef<L.LayerGroup | null>(null);
  const baseLayer = useRef<L.LayerGroup | null>(null);
  const markersLayer = useRef<L.LayerGroup | null>(null);
  const stopsLayer = useRef<L.LayerGroup | null>(null);
  const placesLayer = useRef<L.LayerGroup | null>(null);
  const risk = useRef<{ key: string; groups: L.LayerGroup[]; timers: number[] }>({ key: '', groups: [], timers: [] });
  const focusMarker = useRef<L.Marker | null>(null);
  const fittedFor = useRef<Plan | null>(null);
  const homeFramed = useRef(false);
  const endLabels = useRef<{ name: string; lat: number; lng: number; marker: L.Marker }[]>([]);
  const drawClock = useRef<DrawClock>({ plan: null, startMs: 0, animate: false });
  // The camera has arrived on this plan's route: drawing starts now, so it isn't lost in the flight.
  const [settled, setSettled] = useState<Plan | null>(null);
  const ready = plan !== null && settled === plan;
  // The route the auto is driving: set when a new plan's route draws itself.
  const [drive, setDrive] = useState<{ key: number; path: [number, number][] } | null>(null);
  const reduce = Boolean(useReducedMotion());
  const scheme = useColorScheme();
  const onSelect = useRef(onSelectJourney);
  const hover = useRef(onRouteHover);
  const paddingRef = useRef(padding);
  const [windOn, setWindOn] = useState(readWind);
  const windStatus = useWindLayer(map, windOn, plan ? 0.5 : 0.95);

  useEffect(() => {
    onSelect.current = onSelectJourney;
    hover.current = onRouteHover;
    paddingRef.current = padding;
  }, [onSelectJourney, onRouteHover, padding]);

  useEffect(() => {
    if (!el.current) return;
    const view = INITIAL_VIEW;
    const m = L.map(el.current, { zoomControl: false, attributionControl: true, worldCopyJump: true, minZoom: 2, zoomSnap: 0.25 })
      .setView(view.center, view.zoom);
    m.attributionControl.setPrefix(false);
    // The route's casing and its colours each get a pane (and an SVG of their own), so the colours can
    // be redrawn and crossfaded without slipping under the casing.
    for (const [name, z] of [['lwBase', 410], ['lwRisk', 420]] as const) m.createPane(name).style.zIndex = String(z);
    const zoomClasses = () => {
      const z = m.getZoom();
      const c = m.getContainer().classList;
      c.toggle('zoom-mid', z >= 8);
      c.toggle('zoom-near', z >= 10);
      c.toggle('zoom-pin', z >= PIN_ZOOM);
    };
    m.on('zoomend', zoomClasses);
    zoomClasses();
    m.on('tooltipopen', (e: L.TooltipEvent) => clampTooltip(m, e.tooltip));
    pendingLayer.current = L.layerGroup().addTo(m);
    baseLayer.current = L.layerGroup().addTo(m);
    markersLayer.current = L.layerGroup().addTo(m);
    stopsLayer.current = L.layerGroup().addTo(m);
    placesLayer.current = L.layerGroup().addTo(m);
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);
    const r = risk.current;
    // Leaflet must exist before the wind layer and routes can attach to it.
    setMap(m);
    return () => {
      ro.disconnect();
      for (const t of r.timers) window.clearTimeout(t);
      r.groups = [];
      r.key = '';
      m.remove();
    };
  }, []);

  // End pills show only where the basemap doesn't already print the name.
  const syncEndLabels = useCallback(() => {
    for (const e of endLabels.current) {
      const named = basemapNames(gl.current, e.lat, e.lng, e.name);
      e.marker.getTooltip()?.getElement()?.classList.toggle('lw-label-off', named === true);
    }
  }, []);

  useEffect(() => {
    if (!map) return;
    tiles.current?.remove();
    gl.current = null;
    const raster = config.tiles.raster[scheme];
    if (raster) {
      tiles.current = L.tileLayer(raster, { attribution: config.tiles.attribution, maxZoom: config.tiles.maxZoom }).addTo(map);
      return;
    }
    // Leaflet reads a layer's credit from options.attribution; MapLibre's own control stays off.
    let gone = false;
    let unwatch: () => void = () => undefined;
    void loadPayanamStyle(scheme).then((style) => {
      if (gone) return;
      try {
        const layer = maplibreGL({
          style,
          attributionControl: false,
          attribution: `${config.tiles.attribution} | Relief ${config.relief.attribution}`,
        } as L.LeafletMaplibreGLOptions);
        tiles.current = layer.addTo(map);
        const lib = layer.getMaplibreMap();
        gl.current = lib;
        // Regions and suburbs crowd the map under the routes: keep countries, cities and towns.
        lib.on('styledata', () => {
          for (const id of QUIET_LABELS) if (lib.getLayer(id)) lib.setLayoutProperty(id, 'visibility', 'none');
        });
        lib.on('idle', syncEndLabels);
        unwatch = watchRelief(lib, scheme);
      } catch {
        /* No WebGL: the plan still works, the basemap just doesn't draw. */
      }
    });
    return () => {
      gone = true;
      unwatch();
    };
  }, [map, scheme, syncEndLabels]);

  // The hour at the playhead, as a breath of colour in the land.
  useEffect(() => {
    const lib = gl.current;
    if (!lib || !skyTone) return;
    const apply = () => {
      if (lib.getLayer('background')) lib.setPaintProperty('background', 'background-color', SKY[scheme][skyTone]);
    };
    if (lib.isStyleLoaded()) apply();
    else lib.once('styledata', apply);
    return () => {
      // Undo: the style's own land colour comes back with the day tone.
      if (lib.getLayer('background')) lib.setPaintProperty('background', 'background-color', SKY[scheme].day);
    };
  }, [skyTone, scheme, map]);

  // No trip yet: frame India beside the hero. The first framing is instant; later ones fly.
  useEffect(() => {
    if (!map || plan || pending) return;
    const pad = homePadding(map.getSize(), padding);
    const opts = fitOptions(pad, 1.1);
    map.flyToBounds(INDIA, homeFramed.current ? opts : { ...opts, animate: false });
    homeFramed.current = true;
  }, [map, plan, pending, padding]);

  // While routing: the two ends and a marching line between them.
  useEffect(() => {
    const layer = pendingLayer.current;
    if (!map || !layer) return;
    if (!pending || plan) {
      if (!plan) layer.clearLayers();
      return;
    }
    layer.clearLayers();
    baseLayer.current?.clearLayers();
    const brand = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim();
    const a: [number, number] = [pending.from.lat, pending.from.lng];
    const b: [number, number] = [pending.to.lat, pending.to.lng];
    // Draw once the camera has arrived: Leaflet scales vector layers through a zoom animation.
    const draw = () => {
      layer.clearLayers();
      L.polyline([a, b], { pane: 'lwBase', color: brand, weight: 3.5, opacity: 0.95, className: 'lw-pending', interactive: false }).addTo(layer);
      for (const p of [a, b]) {
        L.circleMarker(p, { pane: 'lwBase', radius: 6, color: brand, weight: 2, fillColor: brand, fillOpacity: 0.35, className: 'lw-pulse', interactive: false }).addTo(layer);
        L.circleMarker(p, { pane: 'lwBase', radius: 5, color: '#fff', weight: 2, fillColor: brand, fillOpacity: 1, interactive: false }).addTo(layer);
      }
    };
    map.once('moveend', draw);
    map.flyToBounds(L.latLngBounds([a, b]), { ...fitOptions(padding, 0.8), maxZoom: 12 });
    return () => {
      map.off('moveend', draw);
    };
  }, [map, pending, plan, padding]);

  // A new plan: fly to its routes, and start drawing once the camera has settled.
  useEffect(() => {
    if (!map || !plan || fittedFor.current === plan) return;
    fittedFor.current = plan;
    const animate = !prefersReducedMotion();
    let done = false;
    const settle = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      drawClock.current = { plan, startMs: performance.now(), animate };
      setSettled(plan);
    };
    map.once('moveend', settle);
    // In case the camera had nowhere to go and no move ends.
    const timer = window.setTimeout(settle, 1600);
    map.flyToBounds(routeBounds(plan), fitOptions(paddingRef.current, 0.9));
    return () => {
      map.off('moveend', settle);
      window.clearTimeout(timer);
      // Interrupted before arriving (StrictMode, or a newer plan): let the next run fly again.
      if (!done) fittedFor.current = null;
    };
  }, [map, plan]);

  // Panels resized (the dock opened, the sheet moved): re-fit only if the route no longer fits.
  useEffect(() => {
    if (!map || !plan || !ready) return;
    const b = routeBounds(plan);
    if (!fitsFreeView(map, padding, b)) map.flyToBounds(b, fitOptions(padding, 0.6));
  }, [map, plan, ready, padding]);

  const journeyIndex = evaluation?.journeyIndex ?? 0;

  // The roads: alternatives (dotted, clickable) and the selected route's casing.
  useEffect(() => {
    const layer = baseLayer.current;
    if (!map || !layer) return;
    if (!plan) {
      if (!pending) layer.clearLayers();
      return;
    }
    if (!ready) return;
    layer.clearLayers();
    pendingLayer.current?.clearLayers();
    const css = getComputedStyle(document.documentElement);
    const ink = css.getPropertyValue('--ink').trim();
    const muted = css.getPropertyValue('--ink-3').trim();

    plan.journeys.forEach((j, i) => {
      if (i === journeyIndex) return;
      const alt = L.polyline(j.path, { pane: 'lwBase', color: muted, weight: 5, opacity: 0.45, dashArray: '1 9', lineCap: 'round', className: 'lw-alt' })
        .on('click', () => onSelect.current(i))
        .bindTooltip(`<b>${safe(j.summary || 'Alternative')}</b><br/>Click to compare`, { className: 'lw-tip', sticky: true })
        .addTo(layer);
      untab(alt);
    });

    const selected = plan.journeys[journeyIndex]!;
    const casing = L.polyline(selected.path, { pane: 'lwBase', color: ink, weight: 10, opacity: 0.92, interactive: false, className: 'lw-route' }).addTo(layer);
    const offset = drawDelay(drawClock.current, plan, 0);
    if (offset !== null) {
      drawOn(casing, 0, 1, -offset);
      if (offset > -0.2) setDrive({ key: plan.createdMs, path: selected.path });
    }
  }, [map, plan, pending, journeyIndex, ready, scheme]);

  // The selected route's colours and checkpoint dots. A new departure or lens crossfades into the old
  // colours; a new plan draws them on with the casing.
  useEffect(() => {
    const r = risk.current;
    const clear = () => {
      for (const t of r.timers) window.clearTimeout(t);
      r.timers = [];
      for (const g of r.groups) g.remove();
      r.groups = [];
      r.key = '';
    };
    if (!map) return;
    if (!plan || !evaluation) {
      clear();
      return;
    }
    if (!ready) return;
    const colors = resolveRiskColors();
    const panel = getComputedStyle(document.documentElement).getPropertyValue('--raised').trim();
    const selected = plan.journeys[evaluation.journeyIndex]!;
    const key = `${plan.createdMs}:${evaluation.journeyIndex}`;
    const offset = drawDelay(drawClock.current, plan, 0);
    const crossfade = offset === null && r.key === key && r.groups.length > 0 && !prefersReducedMotion();
    const group = L.layerGroup().addTo(map);
    const fresh: Element[] = [];

    for (const run of riskRuns(plan, evaluation, lens)) {
      const line = L.polyline(run.points, { pane: 'lwRisk', color: colors[run.level ?? 'x'], weight: 6, opacity: 1, interactive: false }).addTo(group);
      if (offset !== null) drawOn(line, run.startKm / selected.distanceKm, run.endKm / selected.distanceKm, -offset);
      else if (crossfade) fresh.push(line.getElement()!);
    }

    for (const rd of evaluation.readings) {
      const a = rd.assessment;
      const c = rd.conditions;
      const tip = c && a
        ? `<b>${clock(rd.etaMs, plan.createdMs)}</b> · ${distance(rd.checkpoint.km, units)}<br/>${temperature(c.tempC, units)}, wind ${speed(c.windKmh, units)}${c.gustKmh === null ? '' : ` (gusts ${speed(c.gustKmh, units)})`}, rain ${rain(c.rainMm, units)}<br/><b style="color:${colors[a.level]}">${RISK_LEVELS[a.level]}</b>${a.factor && a.level ? ` · ${a.loadRule ?? FACTOR_LABEL[a.factor]}` : ''}`
        : `${distance(rd.checkpoint.km, units)} · beyond the forecast`;
      const m = L.circleMarker([rd.checkpoint.lat, rd.checkpoint.lng], {
        pane: 'lwRisk',
        radius: 3.5,
        color: panel,
        weight: 1.5,
        className: 'lw-cp',
        fillColor: colors[lensLevel(a, lens) ?? 'x'],
        fillOpacity: 1,
      })
        .bindTooltip(tip, { className: 'lw-tip', direction: 'top', offset: [0, -4] })
        .addTo(group);
      untab(m);
      if (crossfade) fresh.push(m.getElement()!);
      else appearAt(m.getElement(), drawDelay(drawClock.current, plan, rd.checkpoint.km / selected.distanceKm));
    }

    for (const e of fresh) e?.classList.add('lw-xfade');
    const old = r.groups;
    r.groups = [...old, group];
    r.key = key;
    if (crossfade) {
      // The new colours fade in over the old; the old go once they're covered.
      r.timers.push(
        window.setTimeout(() => {
          for (const g of old) g.remove();
          r.groups = r.groups.filter((g) => !old.includes(g));
        }, XFADE_MS + 40),
      );
    } else {
      for (const g of old) g.remove();
      r.groups = [group];
    }
  }, [map, plan, evaluation, lens, ready, scheme, units]);

  // The ends, stops on the way, rest stops and a suggested break.
  const departMs = evaluation?.departMs ?? 0;
  useEffect(() => {
    const layer = markersLayer.current;
    if (!map || !layer) return;
    layer.clearLayers();
    endLabels.current = [];
    if (!plan || !ready) return;
    const selected = plan.journeys[journeyIndex]!;
    const css = getComputedStyle(document.documentElement);
    const ink = css.getPropertyValue('--ink').trim();
    const panel = css.getPropertyValue('--raised').trim();
    const at = (frac: number) => drawDelay(drawClock.current, plan, frac);

    for (const s of selected.stops) {
      const cp = selected.checkpoints.reduce((best, c) => (Math.abs(c.km - s.km) < Math.abs(best.km - s.km) ? c : best));
      const m = L.circleMarker([cp.lat, cp.lng], { radius: 6, color: ink, weight: 2, fillColor: panel, fillOpacity: 1 })
        .bindTooltip(`${s.kind === 'rest' ? '10-hour rest' : '30-minute break'} · ${clock(departMs + s.startS * 1000, plan.createdMs)}`, { className: 'lw-tip', direction: 'top' })
        .addTo(layer);
      untab(m);
      appearAt(m.getElement(), at(s.km / selected.distanceKm));
    }

    // The ends: a pulli ring where you leave, a milestone where you arrive. Their names show as pills
    // only where the basemap doesn't print them already.
    const names = [ends?.from ?? 'Start', ends?.to ?? 'Destination'];
    const endPts: [number, number][] = [selected.path[0]!, selected.path[selected.path.length - 1]!];
    endPts.forEach((p, i) => {
      const dest = i === 1;
      const delay = at(dest ? 1 : 0);
      const m = L.marker(p, {
        icon: L.divIcon({ className: `lw-end ${dest ? 'lw-end-dest' : 'lw-end-start'}`, html: '<span></span>', iconSize: [22, 22], iconAnchor: dest ? [11, 20] : [11, 11] }),
        keyboard: false,
        interactive: false,
        zIndexOffset: 1000,
      })
        .bindTooltip(safe(names[i]!), { className: 'lw-label', permanent: true, direction: 'top', offset: dest ? [0, -22] : [0, -10] })
        .addTo(layer);
      const node = m.getElement();
      if (dest && delay !== null && delay > 0) {
        node?.classList.add('lw-in');
        node?.style.setProperty('--delay', `${delay}s`);
      }
      appearAt(m.getTooltip()?.getElement(), delay);
      endLabels.current.push({ name: names[i]!, lat: p[0], lng: p[1], marker: m });
    });

    for (const v of ends?.via ?? []) {
      const m = L.marker([v.lat, v.lng], {
        icon: L.divIcon({ className: 'lw-end lw-end-via', html: '<span></span>', iconSize: [16, 16], iconAnchor: [8, 8] }),
        keyboard: false,
        interactive: false,
        zIndexOffset: 900,
      })
        .bindTooltip(safe(v.name), { className: 'lw-label', permanent: true, direction: 'top', offset: [0, -8] })
        .addTo(layer);
      endLabels.current.push({ name: v.name, lat: v.lat, lng: v.lng, marker: m });
    }
    syncEndLabels();

    // The suggested break: a pause sign where you'd pull over, labelled with when.
    if (breakAt) {
      // A break at a story place is pinned at the place itself, where the panel points.
      const p = breakAt.place ?? breakAt.stop ?? breakAt.at;
      L.marker([p.lat, p.lng], {
        icon: L.divIcon({ className: 'lw-break', html: '<span></span>', iconSize: [26, 26], iconAnchor: [13, 13] }),
        keyboard: false,
        interactive: false,
        zIndexOffset: 1200,
      })
        .bindTooltip(safe(`Break ${clock(breakAt.startMs, plan.createdMs)} to ${clock(breakAt.endMs, plan.createdMs)}`), {
          className: 'lw-label',
          permanent: true,
          direction: 'top',
          offset: [0, -14],
        })
        .addTo(layer);
    }
  }, [map, plan, journeyIndex, departMs, ends, breakAt, ready, syncEndLabels]);

  // Which stops earn a pin, read for this departure.
  const selection = useMemo(() => {
    if (!plan || !evaluation || !stops.length) return null;
    const journey = plan.journeys[evaluation.journeyIndex]!;
    const key = supply?.key ?? supplyKey(plan.mode.id);
    const keyStops = supply?.keyStops ?? stops.filter((s) => s.kind === key);
    const gap = supply ? supply.gap : longestGap(keyStops.filter((s) => s.open !== false), journey.distanceKm);
    const worstKm = worstStretchKm(evaluation.readings.map((r) => ({ km: r.checkpoint.km, level: r.assessment?.level ?? null })));
    return { key, ...selectStops({ stops, key, keyStops, gap, worstKm, breakStopId: breakAt?.stop?.id ?? null, distanceKm: journey.distanceKm }) };
  }, [plan, evaluation, stops, supply, breakAt]);

  // Decisive stops as pins; the rest as ticks on the route that open into pins up close or on hover.
  useEffect(() => {
    const layer = stopsLayer.current;
    if (!map || !layer) return;
    layer.clearLayers();
    if (!plan || !ready || !selection) return;
    const journey = plan.journeys[journeyIndex]!;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const hit = coarse ? 44 : 20;
    const gapKm = selection.gap ? selection.gap.toKm - selection.gap.fromKm : 0;
    const word = SUPPLY_WORD[selection.key];
    const hours = (s: TimedStop) => {
      const when = clock(s.etaMs, plan.createdMs);
      return s.open === true ? `Open when you pass, ${when}` : s.open === false ? `Shut when you pass, ${when}` : `Hours not listed · you pass ${when}`;
    };
    const tip = (s: TimedStop, lead?: string) =>
      `${lead ? `<b>${lead}</b><br/>` : ''}<b>${STOP_STYLE[s.kind].title}</b>${s.name ? ` · ${safe(s.name)}` : ''}<br/>${distance(s.km, units)} along the route<br/>${hours(s)}`;
    const leads: Record<StopRole, string> = {
      'before-gap': `Last open ${word} for ${distance(gapKm, units)}`,
      'after-gap': `First open ${word} after a ${distance(gapKm, units)} gap`,
      hospital: 'Hospital nearest the roughest stretch',
    };
    const delay = (km: number) => drawDelay(drawClock.current, plan, km / journey.distanceKm);

    for (const d of selection.decisive) {
      const s = d.stop;
      const st = STOP_STYLE[s.kind];
      const m = L.marker([s.lat, s.lng], {
        icon: L.divIcon({
          className: `lw-pin lw-pin-${d.role}`,
          html: `<span class="lw-stop lw-stop-${s.kind}${s.open === false ? ' lw-stop-shut' : ''}">${st.letter}</span>`,
          iconSize: [hit, hit],
        }),
        keyboard: false,
        zIndexOffset: 800,
      })
        .bindTooltip(tip(s, leads[d.role]), { className: 'lw-tip', direction: 'top', offset: [0, -8] })
        .addTo(layer);
      appearAt(m.getElement(), delay(s.km));
    }

    const ticks = selection.ticks.map((s) => {
      const onRoute = pointAlong(journey.path, journey.pathKm, s.km);
      const st = STOP_STYLE[s.kind];
      const m = L.marker(onRoute, {
        icon: L.divIcon({
          className: `lw-tick lw-tick-${s.kind}`,
          html: `<i class="lw-tick-dot"></i><span class="lw-stop lw-stop-${s.kind}${s.open === false ? ' lw-stop-shut' : ''}">${st.letter}</span>`,
          iconSize: [hit, hit],
        }),
        keyboard: false,
      })
        .bindTooltip(tip(s), { className: 'lw-tip', direction: 'top', offset: [0, -8] })
        .on('tooltipopen', () => m.getElement()?.classList.add('lw-tick-open'))
        .on('tooltipclose', () => m.getElement()?.classList.remove('lw-tick-open'))
        .addTo(layer);
      appearAt(m.getElement(), delay(s.km));
      return { m, onRoute, real: L.latLng(s.lat, s.lng) };
    });
    // Up close a tick becomes a pin where the stop really is; further out it sits on the road.
    const place = () => {
      const near = map.getZoom() >= PIN_ZOOM;
      for (const t of ticks) t.m.setLatLng(near ? t.real : t.onRoute);
    };
    place();
    map.on('zoomend', place);
    return () => {
      map.off('zoomend', place);
    };
  }, [map, plan, journeyIndex, selection, ready, units]);

  // Story landmarks: small milestones that rise out of the road as the line reaches them.
  useEffect(() => {
    const layer = placesLayer.current;
    if (!map || !layer) return;
    layer.clearLayers();
    if (!plan || !ready) return;
    const total = plan.journeys[journeyIndex]!.distanceKm;
    for (const p of places) {
      const wait = drawDelay(drawClock.current, plan, p.km / total);
      const m = L.marker([p.lat, p.lng], {
        icon: L.divIcon({ className: 'lw-place', html: '<span></span>', iconSize: [14, 14], iconAnchor: [7, 13] }),
        keyboard: false,
      })
        .bindTooltip(`<b>${safe(p.title)}</b>${p.description ? `<br/>${safe(p.description)}` : ''}<br/>${distance(p.km, units)} along the route`, {
          className: 'lw-tip',
          direction: 'top',
        })
        .addTo(layer);
      const span = m.getElement()?.firstElementChild as HTMLElement | null | undefined;
      span?.style.setProperty('--delay', `${Math.max(0, wait ?? 0)}s`);
    }
  }, [map, plan, journeyIndex, places, ready, units]);

  // Whatever the panel points at gets a pulsing ring; the map follows only if it's out of view.
  useEffect(() => {
    if (!map) return;
    focusMarker.current?.remove();
    focusMarker.current = null;
    if (!focus) return;
    const ll = L.latLng(focus.lat, focus.lng);
    focusMarker.current = L.marker(ll, {
      icon: L.divIcon({ className: 'lw-focus', html: '<span></span><span></span>', iconSize: [30, 30] }),
      interactive: false,
      keyboard: false,
      zIndexOffset: 2000,
    }).addTo(map);
    const inner = map.getBounds().pad(-0.12);
    if (!inner.contains(ll)) map.panTo(ll, { duration: 0.6, animate: !prefersReducedMotion() });
  }, [map, focus]);

  // The km under the pointer on the selected route, once a frame at most.
  const hovering = Boolean(onRouteHover);
  useEffect(() => {
    if (!map || !plan || !ready || !hovering) return;
    const j = plan.journeys[journeyIndex]!;
    let pts = j.path.map((p) => map.latLngToLayerPoint(p));
    const reproject = () => {
      pts = j.path.map((p) => map.latLngToLayerPoint(p));
    };
    let raf = 0;
    let at: L.LatLng | null = null;
    let last: number | null = null;
    const emit = (km: number | null) => {
      if (km === last) return;
      last = km;
      hover.current?.(km);
    };
    const onMove = (e: L.LeafletMouseEvent) => {
      at = e.latlng;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (!at) return;
        const hit = nearestKm(pts, j.pathKm, map.latLngToLayerPoint(at));
        emit(hit.dist <= HOVER_PX ? Math.round(hit.km * 10) / 10 : null);
      });
    };
    const onOut = () => {
      at = null;
      emit(null);
    };
    map.on('mousemove', onMove);
    map.on('mouseout', onOut);
    map.on('zoomend viewreset', reproject);
    return () => {
      cancelAnimationFrame(raf);
      map.off('mousemove', onMove);
      map.off('mouseout', onOut);
      map.off('zoomend viewreset', reproject);
      if (last !== null) hover.current?.(null);
    };
  }, [map, plan, journeyIndex, ready, hovering]);

  const fit = () => {
    if (!map || !plan) return;
    map.flyToBounds(routeBounds(plan), fitOptions(padding, 0.9));
  };

  const toggleWind = () => {
    setWindOn((on) => {
      try {
        localStorage.setItem(WIND_KEY, on ? 'off' : 'on');
      } catch {
        /* the choice just won't be remembered */
      }
      return !on;
    });
  };

  const selected = plan ? plan.journeys[journeyIndex] : null;
  const label = selected && ends
    ? `Map of the route from ${ends.from} to ${ends.to}, ${distance(selected.distanceKm, units)}`
    : pending
      ? `Map of the trip from ${pending.from.name} to ${pending.to.name}, finding routes`
      : 'Map of India';
  const showPlayhead = map && plan && evaluation && selected && playhead && ready && (!drive || reduce);

  return (
    <div className="relative h-full w-full isolate" role="region" aria-label={label} aria-roledescription="map">
      <div ref={el} className="h-full w-full" />
      {map && drive && <RouteAuto key={drive.key} map={map} path={drive.path} seconds={DRAW_S} onDone={() => setDrive(null)} />}
      {showPlayhead && (
        <RoutePlayhead map={map} path={selected.path} pathKm={selected.pathKm} km={playhead.km} follow={Boolean(playhead.follow)} padding={padding} />
      )}
      {/* Depth: the land falls away at the edges, under every panel. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 z-[450] shadow-[inset_0_0_140px_10px_rgb(var(--scrim)/0.55)]" />
      <div className="absolute z-[800] flex flex-col items-end gap-2" style={controls}>
        <WindToggle on={windOn} status={windStatus} onToggle={toggleWind} />
        <div className="glass flex flex-col overflow-hidden rounded-[18px]">
          {plan && (
            <MapButton label="Fit the route" onClick={fit}>
              <ArrowsInIcon size={16} weight="bold" />
            </MapButton>
          )}
          <MapButton label="Zoom in" onClick={() => map?.zoomIn()} className="hidden lg:grid">
            <PlusIcon size={16} weight="bold" />
          </MapButton>
          <MapButton label="Zoom out" onClick={() => map?.zoomOut()} className="hidden lg:grid">
            <MinusIcon size={16} weight="bold" />
          </MapButton>
        </div>
      </div>
    </div>
  );
}
