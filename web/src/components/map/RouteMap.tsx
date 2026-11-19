import { ArrowsInIcon, MinusIcon, PlusIcon, WindIcon } from '@phosphor-icons/react';
import L from 'leaflet';
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import { setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre parses vector tiles in a worker. Bundled by Vite (with its shared code) and served
// from this site, so it works the same in dev and in the built app.
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Place } from '../../api/places';
import type { StopKind } from '../../api/stops';
import type { PlaceOnRoute } from '../../domain/story';
import type { TimedStop } from '../../domain/supply';
import { lensLevel, type Lens } from '../../domain/lenses';
import { config } from '../../config/env';
import { loadPayanamStyle, QUIET_LABELS } from '../../map/payanamStyle';
import { RISK_LEVELS, type RiskLevel } from '../../domain/modes';
import { FACTOR_LABEL } from '../../domain/verdict';
import type { Evaluation, Plan } from '../../domain/window';
import type { PauseAdvice } from '../../domain/pause';
import { useColorScheme } from '../../hooks/useColorScheme';
import { useWindLayer, type WindStatus } from '../../hooks/useWindLayer';
import { clock, distance, rain, speed, temperature, type UnitSystem } from '../../lib/format';
import { resolveRiskColors } from '../../lib/riskStyle';
import { sfx } from '../../sound';
import { RouteAuto } from './RouteAuto';

setWorkerUrl(mapWorkerUrl);

/** Basemap label layers (OpenFreeMap positron and dark) left out, so the routes and stops read first. */

export interface MapPadding {
  topLeft: [number, number];
  bottomRight: [number, number];
}

/** A point the panel is talking about (a story line, a milestone), ringed on the map. */
export interface MapFocus {
  lat: number;
  lng: number;
}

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
  /** Landmarks from the "Along the way" story. */
  places: PlaceOnRoute[];
  /** Names for the trip's two ends, pinned beside them. */
  ends: { from: string; to: string; via?: { name: string; lat: number; lng: number }[] } | null;
  /** A suggested break being shown: a pause marker where you'd stop, with its times. */
  breakAt?: PauseAdvice | null;
  focus: MapFocus | null;
  /** Where the zoom, fit and wind controls sit (clear of the panels). */
  controls: CSSProperties;
}

/** The subcontinent, framed in whatever space the panels leave before a trip is chosen. */
const INDIA = L.latLngBounds([6.5, 68.2], [35.6, 97.4]);

/** India first: the map opens on the subcontinent unless a trip says otherwise. */
const INITIAL_VIEW = { center: [22.6, 79.2] as [number, number], zoom: 5 };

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

/** The route draws itself over this long, and the auto drives it at the same pace. */
const DRAW_S = 1.8;

/** Animate an SVG polyline drawing itself from `start` to `end` (fractions of the whole trip). */
function drawOn(line: L.Polyline, start: number, end: number) {
  const el = line.getElement() as SVGPathElement | undefined;
  if (!el) return;
  el.setAttribute('pathLength', '1');
  el.classList.add('lw-draw');
  el.style.setProperty('--delay', `${start * DRAW_S}s`);
  el.style.setProperty('--d', `${Math.max(0.05, (end - start) * DRAW_S)}s`);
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

export function RouteMap({ plan, evaluation, pending, onSelectJourney, units, padding, lens, stops, places, ends, focus, controls, breakAt = null }: Readonly<RouteMapProps>) {
  const el = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const tiles = useRef<L.Layer | null>(null);
  const routesLayer = useRef<L.LayerGroup | null>(null);
  const stopsLayer = useRef<L.LayerGroup | null>(null);
  const placesLayer = useRef<L.LayerGroup | null>(null);
  const focusMarker = useRef<L.Marker | null>(null);
  const fittedFor = useRef<Plan | null>(null);
  const drawnFor = useRef<Plan | null>(null);
  // The route the auto is driving: set when a new plan's route draws itself.
  const [drive, setDrive] = useState<{ key: number; path: [number, number][] } | null>(null);
  const scheme = useColorScheme();
  const onSelect = useRef(onSelectJourney);
  const [windOn, setWindOn] = useState(true);
  const windStatus = useWindLayer(map, windOn, plan ? 0.5 : 0.95);

  useEffect(() => {
    onSelect.current = onSelectJourney;
  }, [onSelectJourney]);

  useEffect(() => {
    if (!el.current) return;
    const view = INITIAL_VIEW;
    const m = L.map(el.current, { zoomControl: false, attributionControl: true, worldCopyJump: true, minZoom: 2, zoomSnap: 0.25 })
      .setView(view.center, view.zoom);
    m.attributionControl.setPrefix(false);
    const near = () => {
      m.getContainer().classList.toggle('zoom-near', m.getZoom() >= 10);
      m.getContainer().classList.toggle('zoom-mid', m.getZoom() >= 8);
    };
    m.on('zoomend', near);
    near();
    routesLayer.current = L.layerGroup().addTo(m);
    stopsLayer.current = L.layerGroup().addTo(m);
    placesLayer.current = L.layerGroup().addTo(m);
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);
    // Leaflet must exist before the wind layer and routes can attach to it.
    setMap(m);
    return () => {
      ro.disconnect();
      m.remove();
    };
  }, []);

  useEffect(() => {
    if (!map) return;
    tiles.current?.remove();
    const raster = config.tiles.raster[scheme];
    if (raster) {
      tiles.current = L.tileLayer(raster, { attribution: config.tiles.attribution, maxZoom: config.tiles.maxZoom }).addTo(map);
      return;
    }
    // Leaflet reads a layer's credit from options.attribution; MapLibre's own control stays off.
    let gone = false;
    void loadPayanamStyle(scheme).then((style) => {
      if (gone) return;
      try {
        const gl = maplibreGL({ style, attributionControl: false, attribution: config.tiles.attribution } as L.LeafletMaplibreGLOptions);
        tiles.current = gl.addTo(map);
        // Regions and suburbs crowd the map under the routes: keep countries, cities and towns.
        const lib = gl.getMaplibreMap();
        lib.on('styledata', () => {
          for (const id of QUIET_LABELS) if (lib.getLayer(id)) lib.setLayoutProperty(id, 'visibility', 'none');
        });
      } catch {
        /* No WebGL: the plan still works, the basemap just doesn't draw. */
      }
    });
    return () => {
      gone = true;
    };
  }, [map, scheme]);

  // No trip yet: frame India in the space beside the hero.
  useEffect(() => {
    if (!map || plan || pending) return;
    map.flyToBounds(INDIA, { paddingTopLeft: padding.topLeft, paddingBottomRight: padding.bottomRight, duration: 1.1 });
  }, [map, plan, pending, padding]);

  // While routing: the two ends and a marching line between them.
  useEffect(() => {
    const layer = routesLayer.current;
    if (!map || !layer || !pending || plan) return;
    layer.clearLayers();
    const brand = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim();
    const a: [number, number] = [pending.from.lat, pending.from.lng];
    const b: [number, number] = [pending.to.lat, pending.to.lng];
    // Draw once the camera has arrived: Leaflet scales vector layers through a zoom animation.
    const draw = () => {
      layer.clearLayers();
      L.polyline([a, b], { color: brand, weight: 3.5, opacity: 0.95, className: 'lw-pending', interactive: false }).addTo(layer);
      for (const p of [a, b]) {
        L.circleMarker(p, { radius: 6, color: brand, weight: 2, fillColor: brand, fillOpacity: 0.35, className: 'lw-pulse', interactive: false }).addTo(layer);
        L.circleMarker(p, { radius: 5, color: '#fff', weight: 2, fillColor: brand, fillOpacity: 1, interactive: false }).addTo(layer);
      }
    };
    map.once('moveend', draw);
    map.flyToBounds(L.latLngBounds([a, b]), {
      paddingTopLeft: padding.topLeft,
      paddingBottomRight: padding.bottomRight,
      duration: 0.8,
      maxZoom: 12,
    });
    return () => {
      map.off('moveend', draw);
    };
  }, [map, pending, plan, padding]);

  useEffect(() => {
    const layer = routesLayer.current;
    if (!map || !layer || !plan || !evaluation) return;
    layer.clearLayers();

    const colors = resolveRiskColors();
    const css = getComputedStyle(document.documentElement);
    const ink = css.getPropertyValue('--ink').trim();
    const muted = css.getPropertyValue('--ink-3').trim();
    const panel = css.getPropertyValue('--raised').trim();
    const animate = drawnFor.current !== plan;
    drawnFor.current = plan;

    plan.journeys.forEach((j, i) => {
      if (i === evaluation.journeyIndex) return;
      L.polyline(j.path, { color: muted, weight: 5, opacity: 0.45, dashArray: '1 9', lineCap: 'round', className: 'lw-alt' })
        .on('click', () => onSelect.current(i))
        .bindTooltip(`<b>${safe(j.summary || 'Alternative')}</b><br/>Click to compare`, { className: 'lw-tip', sticky: true })
        .addTo(layer);
    });

    const selected = plan.journeys[evaluation.journeyIndex]!;
    if (animate) setDrive({ key: plan.createdMs, path: selected.path });
    const casing = L.polyline(selected.path, { color: ink, weight: 10, opacity: 0.92, interactive: false, className: 'lw-route' }).addTo(layer);
    if (animate) drawOn(casing, 0, 1);
    for (const run of riskRuns(plan, evaluation, lens)) {
      const line = L.polyline(run.points, { color: colors[run.level ?? 'x'], weight: 6, opacity: 1, interactive: false }).addTo(layer);
      if (animate) drawOn(line, run.startKm / selected.distanceKm, run.endKm / selected.distanceKm);
    }

    const fade = (m: L.CircleMarker, delay: number) => {
      if (!animate) return;
      const node = m.getElement() as SVGElement | undefined;
      node?.classList.add('lw-fade-in');
      node?.style.setProperty('--delay', `${delay}s`);
    };

    for (const r of evaluation.readings) {
      const a = r.assessment;
      const c = r.conditions;
      const tip = c && a
        ? `<b>${clock(r.etaMs, plan.createdMs)}</b> · ${distance(r.checkpoint.km, units)}<br/>${temperature(c.tempC, units)}, wind ${speed(c.windKmh, units)}${c.gustKmh === null ? '' : ` (gusts ${speed(c.gustKmh, units)})`}, rain ${rain(c.rainMm, units)}<br/><b style="color:${colors[a.level]}">${RISK_LEVELS[a.level]}</b>${a.factor && a.level ? ` · ${a.loadRule ?? FACTOR_LABEL[a.factor]}` : ''}`
        : `${distance(r.checkpoint.km, units)} · beyond the forecast`;
      const m = L.circleMarker([r.checkpoint.lat, r.checkpoint.lng], {
        radius: 3.5,
        color: panel,
        weight: 1.5,
        className: 'lw-cp',
        fillColor: colors[lensLevel(a, lens) ?? 'x'],
        fillOpacity: 1,
      })
        .bindTooltip(tip, { className: 'lw-tip', direction: 'top', offset: [0, -4] })
        .addTo(layer);
      fade(m, (r.checkpoint.km / selected.distanceKm) * DRAW_S);
    }

    for (const s of selected.stops) {
      const at = selected.checkpoints.reduce((best, cp) => (Math.abs(cp.km - s.km) < Math.abs(best.km - s.km) ? cp : best));
      const m = L.circleMarker([at.lat, at.lng], { radius: 6, color: ink, weight: 2, fillColor: panel, fillOpacity: 1 })
        .bindTooltip(
          `${s.kind === 'rest' ? '10-hour rest' : '30-minute break'} · ${clock(evaluation.departMs + s.startS * 1000, plan.createdMs)}`,
          { className: 'lw-tip', direction: 'top' },
        )
        .addTo(layer);
      fade(m, DRAW_S);
    }

    // The ends: a pulli ring where you leave, a milestone where you arrive, each with its name.
    const tips = [ends?.from ?? 'Start', ends?.to ?? 'Destination'];
    const endPts: [number, number][] = [selected.path[0]!, selected.path[selected.path.length - 1]!];
    endPts.forEach((p, i) =>
      L.marker(p, {
        icon: L.divIcon({ className: `lw-end ${i === 0 ? 'lw-end-start' : 'lw-end-dest'}${animate ? ' lw-in' : ''}`, html: '<span></span>', iconSize: [22, 22], iconAnchor: i === 0 ? [11, 11] : [11, 20] }),
        keyboard: false,
        zIndexOffset: 1000,
      })
        .bindTooltip(safe(tips[i]!), { className: 'lw-label', permanent: true, direction: 'top', offset: i === 0 ? [0, -10] : [0, -22] })
        .addTo(layer),
    );

    // Stops on the way: a small ring and the place's name.
    for (const v of ends?.via ?? []) {
      L.marker([v.lat, v.lng], {
        icon: L.divIcon({ className: `lw-end lw-end-via${animate ? ' lw-in' : ''}`, html: '<span></span>', iconSize: [16, 16], iconAnchor: [8, 8] }),
        keyboard: false,
        zIndexOffset: 900,
      })
        .bindTooltip(safe(v.name), { className: 'lw-label', permanent: true, direction: 'top', offset: [0, -8] })
        .addTo(layer);
    }

    // The suggested break: a pause sign where you'd pull over, labelled with when.
    if (breakAt) {
      const p = breakAt.stop ?? breakAt.at;
      L.marker([p.lat, p.lng], {
        icon: L.divIcon({ className: 'lw-break', html: '<span></span>', iconSize: [26, 26], iconAnchor: [13, 13] }),
        keyboard: false,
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

    if (fittedFor.current !== plan) {
      fittedFor.current = plan;
      map.flyToBounds(L.latLngBounds(plan.journeys.flatMap((j) => j.path)), {
        paddingTopLeft: padding.topLeft,
        paddingBottomRight: padding.bottomRight,
        duration: 0.9,
      });
    }
  }, [map, plan, evaluation, units, scheme, padding, lens, ends, breakAt]);

  // Support stops: small lettered markers, only from a zoom where they can be told apart.
  useEffect(() => {
    const layer = stopsLayer.current;
    if (!map || !layer) return;
    layer.clearLayers();
    if (!plan) return;
    for (const s of stops) {
      const st = STOP_STYLE[s.kind];
      const when = clock(s.etaMs, plan.createdMs);
      const hours = s.open === true ? `Open when you pass, ${when}` : s.open === false ? `Shut when you pass, ${when}` : `Hours not listed · you pass ${when}`;
      L.marker([s.lat, s.lng], {
        icon: L.divIcon({ className: `lw-stop lw-stop-${s.kind}${s.open === false ? ' lw-stop-shut' : ''}`, html: st.letter, iconSize: [16, 16] }),
        keyboard: false,
      })
        .bindTooltip(`<b>${st.title}</b>${s.name ? ` · ${s.name.replace(/[<>&]/g, '')}` : ''}<br/>${distance(s.km, units)} along the route<br/>${hours}`, {
          className: 'lw-tip',
          direction: 'top',
        })
        .addTo(layer);
    }
  }, [map, plan, stops, units]);

  // Story landmarks: small diamonds that pop in along the road, one after another.
  useEffect(() => {
    const layer = placesLayer.current;
    if (!map || !layer) return;
    layer.clearLayers();
    if (!plan) return;
    places.forEach((p, i) => {
      L.marker([p.lat, p.lng], {
        icon: L.divIcon({ className: 'lw-place', html: `<span style="--i:${i}"></span>`, iconSize: [14, 14], iconAnchor: [7, 13] }),
        keyboard: false,
      })
        .bindTooltip(`<b>${safe(p.title)}</b>${p.description ? `<br/>${safe(p.description)}` : ''}<br/>${distance(p.km, units)} along the route`, {
          className: 'lw-tip',
          direction: 'top',
        })
        .addTo(layer);
    });
  }, [map, plan, places, units]);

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
    if (!inner.contains(ll)) map.panTo(ll, { duration: 0.6 });
  }, [map, focus]);

  const fit = () => {
    if (!map || !plan) return;
    map.flyToBounds(L.latLngBounds(plan.journeys.flatMap((j) => j.path)), {
      paddingTopLeft: padding.topLeft,
      paddingBottomRight: padding.bottomRight,
      duration: 0.9,
    });
  };

  return (
    <div className="relative h-full w-full isolate">
      <div ref={el} className="h-full w-full" role="region" aria-label="Route map" />
      {map && drive && <RouteAuto key={drive.key} map={map} path={drive.path} seconds={DRAW_S} />}
      {/* Depth: the land falls away at the edges, under every panel. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 z-[450] shadow-[inset_0_0_140px_10px_rgb(var(--scrim)/0.55)]" />
      <div className="absolute z-[800] flex flex-col items-end gap-2" style={controls}>
        <WindChip on={windOn} status={windStatus} onToggle={() => setWindOn((w) => !w)} />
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

function MapButton({ label, onClick, children, className = 'grid' }: Readonly<{ label: string; onClick: () => void; children: ReactNode; className?: string }>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => {
        sfx.tap();
        onClick();
      }}
      className={`press size-11 place-items-center text-ink-2 hover:bg-line-2/70 hover:text-ink [&+&]:border-t [&+&]:border-line-2 ${className}`}
    >
      {children}
    </button>
  );
}

const WIND_TEXT: Record<WindStatus, string> = {
  off: 'Wind off',
  loading: 'Reading wind…',
  live: 'Wind now',
  error: 'Wind unavailable',
};

function WindChip({ on, status, onToggle }: { on: boolean; status: WindStatus; onToggle: () => void }) {
  return (
    <div className="glass flex items-center gap-3 rounded-full p-1 pr-1">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={() => {
          sfx.tap();
          onToggle();
        }}
        title="Current wind from the Open-Meteo model (a model analysis, not station observations)"
        className={`press flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium ${on ? 'bg-ink text-bg' : 'text-ink-2 hover:bg-line-2'}`}
      >
        <WindIcon size={14} weight={on ? 'bold' : 'regular'} />
        {WIND_TEXT[on ? status : 'off']}
        {on && status === 'live' && <span className="size-1.5 animate-pulse rounded-full bg-risk-0" aria-hidden />}
      </button>
      {on && status === 'live' && (
        <div className="hidden items-center gap-1.5 pr-2.5 sm:flex" aria-label="Wind speed legend: calm to gale">
          <span className="font-mono text-[10px] text-ink-3">calm</span>
          <span
            className="h-1.5 w-16 rounded-full"
            style={{ background: 'linear-gradient(90deg, var(--ink-3), var(--risk-0), var(--risk-1), var(--risk-2), var(--risk-3))' }}
          />
          <span className="font-mono text-[10px] text-ink-3">gale</span>
        </div>
      )}
    </div>
  );
}
