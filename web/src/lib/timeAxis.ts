/**
 * The time axis shared by the departure strip, the time thumb and the chart: which hours get a label
 * (so "18", "Tomorrow" and "06" never run into each other), which departures form calm runs, and
 * how much of the 48 hours the chart shows. Pure, so it's checked without a screen.
 */

const HOUR = 3_600_000;

export interface AxisLabel {
  /** Position along the axis, px. */
  x: number;
  text: string;
  /** Higher wins a collision: "Now" over a day name over an hour. */
  priority: number;
}

/** Rough width of a label at the axis's type size (Geist Mono 12 px is about 7.2 px a character). */
export function labelWidth(text: string, charPx = 7.2): number {
  return text.length * charPx;
}

/**
 * Keep the labels that fit: highest priority first, then left to right, dropping any whose box
 * comes within `gap` px of one already kept, or that would run past either end of the axis.
 * Returned in axis order.
 */
export function thinLabels(labels: readonly AxisLabel[], axisW: number, gap = 10, charPx = 7.2): AxisLabel[] {
  const kept: { label: AxisLabel; x0: number; x1: number }[] = [];
  const order = [...labels].sort((a, b) => b.priority - a.priority || a.x - b.x);
  for (const label of order) {
    const w = labelWidth(label.text, charPx);
    // Labels sit centred on their tick, but a label at the very start or end is pinned to the edge.
    const x0 = Math.min(Math.max(0, label.x - w / 2), Math.max(0, axisW - w));
    const x1 = x0 + w;
    if (kept.some((k) => x0 < k.x1 + gap && x1 > k.x0 - gap)) continue;
    kept.push({ label, x0, x1 });
  }
  return kept.sort((a, b) => a.label.x - b.label.x).map((k) => k.label);
}

export interface HourTick {
  /** Hours from the axis start (may be fractional for the first departure, "now"). */
  t: number;
  ms: number;
}

/** Steps tried for hour labels, smallest first: the axis uses the first that leaves room. */
const STEPS = [1, 2, 3, 6, 12] as const;

/**
 * Labels for an hour axis from `t0` to `t1` hours after `anchorMs`, laid over `axisW` px. Midnight
 * gets the day's name, other labelled hours their clock hour, and the first departure can be named
 * ("Now"). The hour step is the smallest that fits; collisions are then thinned by priority.
 */
export function hourAxis(opts: {
  anchorMs: number;
  t0: number;
  t1: number;
  axisW: number;
  /** "Today", "Tomorrow", "Sat" for a midnight. */
  dayName: (ms: number) => string;
  /** "06", "6 AM" for an hour. */
  hourName: (ms: number) => string;
  /** A label pinned at t0 (the strip's "Now"). */
  startLabel?: string;
  /** Where a tick sits: hours to px (defaults to linear across the axis). */
  xOf?: (t: number) => number;
  charPx?: number;
}): AxisLabel[] {
  const { anchorMs, t0, t1, axisW, dayName, hourName, startLabel, charPx = 7.2 } = opts;
  const span = Math.max(1e-6, t1 - t0);
  const xOf = opts.xOf ?? ((t: number) => ((t - t0) / span) * axisW);
  const pxPerHour = axisW / span;
  const sample = hourName(anchorMs + 13 * HOUR);
  const need = labelWidth(sample, charPx) + 14;
  const step = STEPS.find((s) => s * pxPerHour >= need) ?? 24;

  const labels: AxisLabel[] = [];
  if (startLabel) labels.push({ x: xOf(t0), text: startLabel, priority: 3 });
  for (let h = Math.ceil(t0); h <= Math.floor(t1); h++) {
    const ms = anchorMs + h * HOUR;
    const hr = new Date(ms).getHours();
    if (hr === 0) labels.push({ x: xOf(h), text: dayName(ms), priority: 2 });
    else if (hr % step === 0) labels.push({ x: xOf(h), text: hourName(ms), priority: 1 });
  }
  return thinLabels(labels, axisW, 10, charPx);
}

/* ---------- Calm runs ---------- */

export interface Departure {
  offset: number;
  worst: number;
  /** Departures that arrive after an "arrive by" time never count as calm. */
  late?: boolean;
  /** Departures with no forecast for part of the road can't be called calm either. */
  unknownKm?: number;
}

export interface CalmRun {
  /** First and last departure offset in the run, inclusive. */
  from: number;
  to: number;
  /** The level the run holds (the calmest the window gets). */
  level: number;
  /** It holds the recommended departure. */
  best: boolean;
}

/**
 * Runs of neighbouring departures at the calmest level the window offers, at least `minLength`
 * long. Only levels up to `maxLevel` count as calm: when the whole window is rough there are no
 * calm runs to draw, only the least bad hour.
 */
export function calmRuns(row: readonly Departure[], bestOffset: number | null, opts: { minLength?: number; maxLevel?: number } = {}): CalmRun[] {
  const { minLength = 2, maxLevel = 1 } = opts;
  const counts = (d: Departure) => !d.late && !(d.unknownKm && d.unknownKm > 0.5);
  const eligible = row.filter(counts);
  if (!eligible.length) return [];
  const level = Math.min(...eligible.map((d) => d.worst));
  if (level > maxLevel) return [];
  const runs: CalmRun[] = [];
  let start: number | null = null;
  const close = (endIdx: number) => {
    if (start === null) return;
    const a = row[start]!;
    const b = row[endIdx]!;
    if (endIdx - start + 1 >= minLength || (bestOffset !== null && bestOffset >= a.offset && bestOffset <= b.offset)) {
      runs.push({ from: a.offset, to: b.offset, level, best: bestOffset !== null && bestOffset >= a.offset && bestOffset <= b.offset });
    }
    start = null;
  };
  row.forEach((d, i) => {
    const calm = counts(d) && d.worst === level;
    if (calm && start === null) start = i;
    if (!calm) close(i - 1);
  });
  close(row.length - 1);
  return runs;
}

/* ---------- The chart's time window ---------- */

export interface TimeWindow {
  /** Hours from the anchor. */
  t0: number;
  t1: number;
}

export type ChartZoom = 'trip' | 'all';

/** Below this share of the whole window, a trip is short enough that zooming in helps. */
const ZOOM_WORTH = 0.6;

/** The span the trip view zooms to: the trip, twice over, plus a few hours of lead, in 3-hour steps. */
export function tripSpan(tripH: number): number {
  return Math.max(12, Math.ceil((tripH * 2.5 + 4) / 3) * 3);
}

/** Whether zooming to the trip shows anything different from the whole window. */
export function zoomWorthwhile(tripH: number, totalH: number): boolean {
  return tripSpan(tripH) < totalH * ZOOM_WORTH;
}

/**
 * Which hours the chart shows. "all" is the whole forecast window; "trip" is a stretch around the
 * selected departure wide enough for the trip line to lean (a 2 h trip over 48 h is a vertical
 * stroke). The window starts on a 3-hour step a little before the departure, so it stays put while
 * the departure moves within that step instead of sliding every hour.
 */
export function chartWindow(depH: number, tripH: number, totalH: number, zoom: ChartZoom): TimeWindow {
  if (zoom === 'all' || !zoomWorthwhile(tripH, totalH)) return { t0: 0, t1: totalH };
  const span = Math.min(totalH, tripSpan(tripH));
  const t0 = Math.min(Math.max(0, Math.floor((depH - 2) / 3) * 3), Math.max(0, totalH - span));
  return { t0, t1: t0 + span };
}
