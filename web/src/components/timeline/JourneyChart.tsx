import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { RISK_LEVELS } from '../../domain/modes';
import { kmAtTime } from '../../domain/playhead';
import { evaluate, riskField, type Pause, type Plan } from '../../domain/window';
import { useColorScheme } from '../../hooks/useColorScheme';
import { clock, dayLabel, distance, hourLabel, type UnitSystem } from '../../lib/format';
import { mixHex, resolveRiskColors, RISK_INTENSITY } from '../../lib/riskStyle';
import { chartWindow, hourAxis, type ChartZoom, type TimeWindow } from '../../lib/timeAxis';

interface JourneyChartProps {
  plan: Plan;
  journeyIndex: number;
  offset: number;
  onOffset: (offset: number) => void;
  units: UnitSystem;
  /** A suggested break being shown: the line pauses there, and everything after it runs later. */
  pause?: Pause | null;
  /** Zoom the hours to the trip (a short trip's line then has a readable lean), or show them all. */
  zoom?: ChartZoom;
  /** The km where the selected departure's line is at the hour under the pointer, for the map's playhead. */
  onHoverKm?: (km: number | null) => void;
}

const HOUR = 3_600_000;
const PAD = { l: 56, r: 12, t: 10, b: 30 };
/** A touch travels this far before it counts as a scrub or a scroll. */
const LOCK_PX = 8;
const MONO = '12px "Geist Mono Variable", ui-monospace, monospace';
const SANS_BOLD = '600 12px "Geist Variable", system-ui, sans-serif';

type Gesture = { id: number; x: number; y: number; mode: 'pending' | 'scrub' | 'scroll' };

/**
 * Time-distance view. Each cell is the forecast risk at a checkpoint for an hour; the line is
 * where you'll be. Dragging sideways along it moves the departure. On touch, an up or down swipe
 * is left to the page, so the chart never traps scrolling.
 */
export function JourneyChart({ plan, journeyIndex, offset, onOffset, units, pause = null, zoom = 'all', onHoverKm }: Readonly<JourneyChartProps>) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [hover, setHover] = useState<{ x: number; y: number; text: string } | null>(null);
  const gesture = useRef<Gesture | null>(null);
  /** The hours shown are held still while scrubbing, so the line doesn't run away from the finger. */
  const [held, setHeld] = useState<TimeWindow | null>(null);
  const scheme = useColorScheme();

  const journey = plan.journeys[journeyIndex]!;
  const coverage = Math.floor(
    (Math.min(...plan.forecasts.map((f) => f.startMs + f.hours.length * HOUR)) - plan.anchorMs) / HOUR,
  );
  const hours = Math.max(2, Math.min(coverage, plan.maxOffset + Math.ceil(journey.totalS / 3600) + 2));
  const field = useMemo(() => riskField(plan, journeyIndex, hours), [plan, journeyIndex, hours]);
  const shown = useMemo(
    () => (pause ? evaluate(plan, journeyIndex, offset, pause) : plan.evaluations[journeyIndex]![offset]!),
    [plan, journeyIndex, offset, pause],
  );
  const depH = (shown.departMs - plan.anchorMs) / HOUR;
  const tripH = (shown.arriveMs - shown.departMs) / HOUR;
  const auto = chartWindow(depH, tripH, hours, zoom);
  const { t0, t1 } = held ?? auto;

  const cps = journey.checkpoints;
  const total = journey.distanceKm;
  const rowEdges = useMemo(
    () => cps.map((cp, i) => [i === 0 ? 0 : (cps[i - 1]!.km + cp.km) / 2, i === cps.length - 1 ? total : (cp.km + cps[i + 1]!.km) / 2] as const),
    [cps, total],
  );

  /** Where you are (hours from anchor, km) for a departure offset, stops included. */
  const trajectory = (k: number, brk: Pause | null = null) => {
    const dep = (k === 0 ? plan.createdMs - plan.anchorMs : k * HOUR) / HOUR;
    const at = brk ? cps[brk.atIndex]! : null;
    // After the break, everything runs later by its length.
    const late = (km: number, elapsedS: number) => (at && (km > at.km || (km === at.km && elapsedS > at.elapsedS)) ? brk!.durationS / 3600 : 0);
    const pts = cps.map((cp) => ({ t: dep + cp.elapsedS / 3600 + late(cp.km, cp.elapsedS), km: cp.km }));
    if (at) pts.push({ t: dep + (at.elapsedS + brk!.durationS) / 3600, km: at.km });
    for (const s of journey.stops) {
      const d = at && s.km > at.km ? brk!.durationS / 3600 : 0;
      pts.push({ t: dep + s.startS / 3600 + d, km: s.km }, { t: dep + (s.startS + s.durationS) / 3600 + d, km: s.km });
    }
    return pts.sort((a, b) => a.t - b.t || a.km - b.km);
  };

  useEffect(() => {
    if (!wrap.current) return;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry!.contentRect;
      setSize({ w: Math.floor(r.width), h: Math.floor(r.height) });
    });
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  const plotW = Math.max(1, size.w - PAD.l - PAD.r);
  const plotH = Math.max(1, size.h - PAD.t - PAD.b);
  const xOf = (t: number) => PAD.l + ((t - t0) / Math.max(1e-6, t1 - t0)) * plotW;
  const yOf = (km: number) => PAD.t + (km / total) * plotH;

  useEffect(() => {
    const c = canvas.current;
    // A collapsing dock can shrink the chart to nothing for a frame: an empty canvas has nothing to draw.
    if (!c || size.w < 2 || size.h < 2) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = size.w * dpr;
    c.height = size.h * dpr;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);

    const colors = resolveRiskColors();
    const css = getComputedStyle(document.documentElement);
    const ink = css.getPropertyValue('--ink').trim();
    const ink3 = css.getPropertyValue('--ink-3').trim();
    const line = css.getPropertyValue('--line').trim();
    const brand = css.getPropertyValue('--brand').trim();

    // Risk field: each level pre-mixed into the panel colour at its own intensity (quiet when fine,
    // loud when not) and painted opaque, so neighbouring cells meet without seams.
    const panel = css.getPropertyValue('--panel').trim();
    const ramp = RISK_INTENSITY[scheme === 'dark' ? 'dark' : 'light'];
    const cell: Record<string, string> = {};
    for (const k of [0, 1, 2, 3, 4] as const) cell[k] = mixHex(colors[k], panel, ramp[k]);
    cell.x = mixHex(colors.x, panel, ramp[5]);
    const field2d = new OffscreenCanvas(c.width, c.height);
    const f = field2d.getContext('2d')!;
    f.setTransform(dpr, 0, 0, dpr, 0, 0);
    field.forEach((row, i) => {
      const [k0, k1] = rowEdges[i]!;
      const y0 = yOf(k0);
      const y1 = yOf(k1);
      row.forEach((level, h) => {
        if (h + 0.5 < t0 || h - 0.5 > t1) return;
        const x0 = xOf(Math.max(t0, h - 0.5));
        const x1 = xOf(Math.min(t1, h + 0.5));
        f.fillStyle = cell[level ?? 'x']!;
        f.fillRect(Math.floor(x0), Math.floor(y0), Math.ceil(x1 - x0) + 1, Math.ceil(y1 - y0) + 1);
      });
    });
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(field2d, 0, 0);
    ctx.restore();

    // Grid: a line at each labelled hour (heavier at midnight), labels thinned so they never collide.
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    const labels = hourAxis({
      anchorMs: plan.anchorMs,
      t0,
      t1,
      axisW: plotW,
      dayName: (ms) => dayLabel(ms, plan.createdMs),
      hourName: hourLabel,
      xOf: (t) => xOf(t) - PAD.l,
      // Zoomed in past the start: name the day at the left edge, since no midnight may fall inside.
      startLabel: t0 > 0.5 ? dayLabel(plan.anchorMs + t0 * HOUR, plan.createdMs) : undefined,
      charPx: 7.4,
    });
    for (const l of labels) {
      const x = l.x + PAD.l;
      const day = l.priority >= 2;
      ctx.strokeStyle = line;
      ctx.lineWidth = day ? 1 : 0.5;
      ctx.beginPath();
      ctx.moveTo(x, PAD.t);
      ctx.lineTo(x, PAD.t + plotH);
      ctx.stroke();
      ctx.font = day ? SANS_BOLD : MONO;
      const w = ctx.measureText(l.text).width;
      // Centred on its line, but never past either end of the plot.
      const lx = Math.min(Math.max(PAD.l, x - w / 2), PAD.l + plotW - w);
      ctx.fillStyle = day ? ink : ink3;
      ctx.fillText(l.text, lx, PAD.t + plotH + 9);
    }

    // Distance axis
    ctx.font = MONO;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ink3;
    for (const k of [0, 0.25, 0.5, 0.75, 1]) {
      ctx.fillText(distance(total * k, units, 0), PAD.l - 8, yOf(total * k));
    }

    // Everything drawn on the plot stays inside it when the hours are zoomed.
    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD.l, PAD.t - 4, plotW, plotH + 8);
    ctx.clip();

    // Now
    const nowX = xOf((plan.createdMs - plan.anchorMs) / HOUR);
    ctx.strokeStyle = ink;
    ctx.setLineDash([2, 3]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(nowX, PAD.t);
    ctx.lineTo(nowX, PAD.t + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    const drawPath = (k: number, style: string, width: number, dash: number[] = [], brk: Pause | null = null) => {
      const pts = trajectory(k, brk);
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(xOf(p.t), yOf(p.km)) : ctx.moveTo(xOf(p.t), yOf(p.km))));
      ctx.stroke();
      ctx.setLineDash([]);
    };

    const rec = plan.recommended;
    if (rec.journeyIndex === journeyIndex && rec.offset !== offset) drawPath(rec.offset, brand, 1.5, [4, 4]);
    // With a break shown: the straight-through line stays as a faint guide.
    if (pause) drawPath(offset, ink, 1.2, [2, 4]);
    drawPath(offset, scheme === 'dark' ? '#000' : '#fff', 5, [], pause);
    drawPath(offset, ink, 2.5, [], pause);

    // "Arrive by": a line at the deadline, and a flag where the road ends.
    if (plan.deadlineMs !== null) {
      const tx = xOf((plan.deadlineMs - plan.anchorMs) / HOUR);
      if (tx >= PAD.l && tx <= size.w - PAD.r) {
        ctx.strokeStyle = colors[3];
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(tx, PAD.t);
        ctx.lineTo(tx, size.h - PAD.b);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = colors[3];
        ctx.font = `600 ${MONO}`;
        ctx.textAlign = tx > size.w - 90 ? 'right' : 'left';
        ctx.fillText(`by ${clock(plan.deadlineMs, plan.createdMs)}`, tx + (ctx.textAlign === 'right' ? -4 : 4), PAD.t + 10);
      }
    }

    // Checkpoint dots coloured by what you meet
    shown.readings.forEach((r) => {
      ctx.beginPath();
      ctx.arc(xOf((r.etaMs - plan.anchorMs) / HOUR), yOf(r.checkpoint.km), 3, 0, Math.PI * 2);
      ctx.fillStyle = colors[r.assessment?.level ?? 'x'];
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = ink;
      ctx.stroke();
    });
    ctx.restore();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- trajectory/xOf/yOf derive from these
  }, [size, field, rowEdges, offset, journeyIndex, plan, scheme, units, hours, total, pause, shown, t0, t1]);

  const pick = (ev: PointerEvent<HTMLCanvasElement>) => {
    const rect = ev.currentTarget.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    const t = t0 + ((x - PAD.l) / plotW) * (t1 - t0);
    const km = Math.min(total, Math.max(0, ((y - PAD.t) / plotH) * total));
    return { x, y, t, km };
  };

  const elapsedAtKm = (km: number) => {
    const i = cps.findIndex((cp) => cp.km >= km);
    if (i <= 0) return 0;
    const a = cps[i - 1]!;
    const b = cps[i]!;
    const f = b.km > a.km ? (km - a.km) / (b.km - a.km) : 0;
    return a.elapsedS + (b.elapsedS - a.elapsedS) * f;
  };

  const moveTo = (t: number, km: number) => {
    const dep = t - elapsedAtKm(km) / 3600;
    onOffset(Math.max(0, Math.min(plan.maxOffset, Math.round(dep))));
  };

  /** Where the selected line is at hour `t`, while the pointer is over the trip's hours. */
  const reportKm = (t: number | null) => {
    if (!onHoverKm) return;
    const ms = t === null ? null : plan.anchorMs + t * HOUR;
    if (ms === null || ms < shown.departMs - HOUR / 2 || ms > shown.arriveMs + HOUR / 2) onHoverKm(null);
    else onHoverKm(Math.round(kmAtTime(shown, ms) * 10) / 10);
  };

  const clearTip = () => {
    setHover(null);
    reportKm(null);
  };

  const showTip = (p: ReturnType<typeof pick>) => {
    if (p.t < t0 || p.t > t1) return clearTip();
    reportKm(p.t);
    const row = rowEdges.findIndex(([k0, k1]) => p.km >= k0 && p.km <= k1);
    const level = field[row]?.[Math.round(p.t)];
    setHover({
      x: p.x,
      y: p.y,
      text: `${distance(p.km, units)} · ${clock(plan.anchorMs + Math.round(p.t) * HOUR, plan.createdMs)} · ${
        level === null || level === undefined ? 'no forecast' : RISK_LEVELS[level]
      }`,
    });
  };

  const startScrub = (ev: PointerEvent<HTMLCanvasElement>) => {
    setHeld({ t0, t1 });
    ev.currentTarget.setPointerCapture(ev.pointerId);
    const p = pick(ev);
    moveTo(p.t, p.km);
  };

  const endGesture = () => {
    gesture.current = null;
    setHeld(null);
  };

  const onDown = (ev: PointerEvent<HTMLCanvasElement>) => {
    // Mouse and pen scrub at once. A touch waits to see which way it goes.
    gesture.current = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, mode: ev.pointerType === 'touch' ? 'pending' : 'scrub' };
    if (ev.pointerType !== 'touch') startScrub(ev);
  };

  const onMove = (ev: PointerEvent<HTMLCanvasElement>) => {
    const g = gesture.current;
    if (g && g.id === ev.pointerId && g.mode === 'pending') {
      const dx = Math.abs(ev.clientX - g.x);
      const dy = Math.abs(ev.clientY - g.y);
      if (Math.max(dx, dy) < LOCK_PX) return;
      // Sideways is a scrub. Up or down belongs to the page (touch-action: pan-y), so stay out of it.
      g.mode = dx > dy ? 'scrub' : 'scroll';
      if (g.mode === 'scrub') {
        ev.stopPropagation();
        startScrub(ev);
      }
      return;
    }
    if (g?.mode === 'scroll') return;
    const p = pick(ev);
    if (g?.mode === 'scrub') {
      ev.stopPropagation();
      moveTo(p.t, p.km);
    }
    showTip(p);
  };

  const onUp = (ev: PointerEvent<HTMLCanvasElement>) => {
    const g = gesture.current;
    // A tap (a touch that never moved) sets the departure through that point.
    if (g && g.mode === 'pending' && g.id === ev.pointerId) {
      const p = pick(ev);
      moveTo(p.t, p.km);
    }
    endGesture();
    if (ev.pointerType === 'touch') clearTip();
  };

  return (
    <div ref={wrap} className="relative h-full w-full select-none">
      <canvas
        ref={canvas}
        style={{ width: size.w, height: size.h }}
        className="block cursor-crosshair touch-pan-y"
        aria-label="Time-distance chart of forecast risk along the route. Use the departure window control to change departure."
        role="img"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => {
          endGesture();
          clearTip();
        }}
        onPointerLeave={clearTip}
      />
      {hover && (
        <div
          className="pointer-events-none absolute z-10 whitespace-nowrap rounded-md border border-line bg-raised px-2 py-1 font-mono text-[12px] tnum text-ink shadow-lg"
          style={{ left: Math.max(0, Math.min(hover.x + 12, size.w - 230)), top: Math.max(0, hover.y - 32) }}
        >
          {hover.text}
        </div>
      )}
    </div>
  );
}
