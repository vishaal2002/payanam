import { WindIcon } from '@phosphor-icons/react';
import L from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import type { Place } from '../../api/places';
import type { StopKind } from '../../api/stops';
import type { PlaceOnRoute } from '../../domain/story';
import type { TimedStop } from '../../domain/supply';
import { lensLevel, type Lens } from '../../domain/lenses';
import { config } from '../../config/env';
import { RISK_LEVELS, type RiskLevel } from '../../domain/modes';
import { FACTOR_LABEL } from '../../domain/verdict';
import type { Evaluation, Plan } from '../../domain/window';
import { useColorScheme } from '../../hooks/useColorScheme';
import { useWindLayer, type WindStatus } from '../../hooks/useWindLayer';
import { clock, distance, rain, speed, temperature, type UnitSystem } from '../../lib/format';
import { resolveRiskColors } from '../../lib/riskStyle';

export interface MapPadding {
  topLeft: [number, number];
  bottomRight: [number, number];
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
}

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

const DRAW_S = 1.4;

/** Animate an SVG polyline drawing itself from `start` to `end` (fractions of the whole trip). */
function drawOn(line: L.Polyline, start: number, end: number) {
  const el = line.getElement() as SVGPathElement | undefined;
  if (!el) return;
  el.setAttribute('pathLength', '1');
  el.classList.add('lw-draw');
  el.style.setProperty('--delay', `${start * DRAW_S}s`);
  el.style.setProperty('--d', `${Math.max(0.05, (end - start) * DRAW_S)}s`);
}

const STOP_STYLE: Record<StopKind, { letter: string; title: string }> = {
  fuel: { letter: 'F', title: 'Fuel' },
  ev: { letter: 'E', title: 'EV charging' },
  hospital: { letter: 'H', title: 'Hospital' },
  food: { letter: 'D', title: 'Food' },
  toilets: { letter: 'T', title: 'Toilets' },
};

export function RouteMap({ plan, evaluation, pending, onSelectJourney, units, padding, lens, stops, places }: Readonly<RouteMapProps>) {
  const el = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const tiles = useRef<L.TileLayer | null>(null);
  const routesLayer = useRef<L.LayerGroup | null>(null);
  const stopsLayer = useRef<L.LayerGroup | null>(null);
  const placesLayer = useRef<L.LayerGroup | null>(null);
  const fittedFor = useRef<Plan | null>(null);
  const drawnFor = useRef<Plan | null>(null);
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
    const m = L.map(el.current, { zoomControl: false, attributionControl: true, worldCopyJump: true, minZoom: 2 })
      .setView(view.center, view.zoom);
    L.control.zoom({ position: 'topright' }).addTo(m);
    const near = () => m.getContainer().classList.toggle('zoom-near', m.getZoom() >= 10);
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
    tiles.current = L.tileLayer(scheme === 'dark' ? config.tiles.dark : config.tiles.light, {
      attribution: config.tiles.attribution,
      maxZoom: config.tiles.maxZoom,
    }).addTo(map);
  }, [map, scheme]);

  // While routing: the two ends and a marching line between them.
  useEffect(() => {
    const layer = routesLayer.current;
    if (!map || !layer || !pending || plan) return;
    layer.clearLayers();
    const brand = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim();
    const a: [number, number] = [pending.from.lat, pending.from.lng];
    const b: [number, number] = [pending.to.lat, pending.to.lng];
    L.polyline([a, b], { color: brand, weight: 2.5, opacity: 0.9, className: 'lw-pending', interactive: false }).addTo(layer);
    for (const p of [a, b]) {
      L.circleMarker(p, { radius: 6, color: brand, weight: 2, fillColor: brand, fillOpacity: 0.35, className: 'lw-pulse', interactive: false }).addTo(layer);
      L.circleMarker(p, { radius: 5, color: '#fff', weight: 2, fillColor: brand, fillOpacity: 1, interactive: false }).addTo(layer);
    }
    map.flyToBounds(L.latLngBounds([a, b]), {
      paddingTopLeft: padding.topLeft,
      paddingBottomRight: padding.bottomRight,
      duration: 0.8,
      maxZoom: 12,
    });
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
      L.polyline(j.path, { color: muted, weight: 5, opacity: 0.5 })
        .on('click', () => onSelect.current(i))
        .bindTooltip(`${j.summary || 'Alternative'} · click to compare`, { className: 'lw-tip', sticky: true })
        .addTo(layer);
    });

    const selected = plan.journeys[evaluation.journeyIndex]!;
    const casing = L.polyline(selected.path, { color: ink, weight: 10, opacity: 0.9, interactive: false }).addTo(layer);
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
        ? `<b>${clock(r.etaMs, plan.createdMs)}</b> · ${distance(r.checkpoint.km, units)}<br/>${temperature(c.tempC, units)}, wind ${speed(c.windKmh, units)} (gusts ${speed(c.gustKmh, units)}), rain ${rain(c.rainMm, units)}<br/><b style="color:${colors[a.level]}">${RISK_LEVELS[a.level]}</b>${a.factor && a.level ? ` · ${a.loadRule ?? FACTOR_LABEL[a.factor]}` : ''}`
        : `${distance(r.checkpoint.km, units)} · beyond the forecast`;
      const m = L.circleMarker([r.checkpoint.lat, r.checkpoint.lng], {
        radius: 3.5,
        color: panel,
        weight: 1.5,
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

    const ends: [number, number][] = [selected.path[0]!, selected.path[selected.path.length - 1]!];
    ends.forEach((p, i) =>
      L.circleMarker(p, { radius: 8, color: panel, weight: 3, fillColor: i === 0 ? ink : colors[0], fillOpacity: 1 })
        .bindTooltip(i === 0 ? 'Start' : 'Destination', { className: 'lw-tip', direction: 'top' })
        .addTo(layer),
    );

    if (fittedFor.current !== plan) {
      fittedFor.current = plan;
      map.flyToBounds(L.latLngBounds(plan.journeys.flatMap((j) => j.path)), {
        paddingTopLeft: padding.topLeft,
        paddingBottomRight: padding.bottomRight,
        duration: 0.9,
      });
    }
  }, [map, plan, evaluation, units, scheme, padding, lens]);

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
    const safe = (t: string) => t.replace(/[<>&"]/g, '');
    places.forEach((p, i) => {
      L.marker([p.lat, p.lng], {
        icon: L.divIcon({ className: 'lw-place', html: `<span style="--i:${i}"></span>`, iconSize: [14, 14] }),
        keyboard: false,
      })
        .bindTooltip(`<b>${safe(p.title)}</b>${p.description ? `<br/>${safe(p.description)}` : ''}<br/>${distance(p.km, units)} along the route`, {
          className: 'lw-tip',
          direction: 'top',
        })
        .addTo(layer);
    });
  }, [map, plan, places, units]);

  return (
    <div className="relative h-full w-full">
      <div ref={el} className="h-full w-full" role="region" aria-label="Route map" />
      <WindChip on={windOn} status={windStatus} onToggle={() => setWindOn((w) => !w)} />
    </div>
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
    <div className="glass absolute right-3 top-3 z-[500] flex items-center gap-3 rounded-2xl py-1.5 pl-1.5 pr-3">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={onToggle}
        className={`press flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-medium ${on ? 'bg-ink text-bg' : 'text-ink-2 hover:bg-line-2'}`}
      >
        <WindIcon size={14} weight={on ? 'bold' : 'regular'} />
        {WIND_TEXT[on ? status : 'off']}
        {on && status === 'live' && <span className="size-1.5 animate-pulse rounded-full bg-risk-0" aria-hidden />}
      </button>
      {on && status === 'live' && (
        <div className="hidden items-center gap-1.5 sm:flex" aria-label="Wind speed legend: calm to gale">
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
