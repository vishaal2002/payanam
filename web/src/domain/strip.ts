/**
 * The strip map ("The road as you'll drive it"): the road drawn top to bottom, with the clock, the
 * sky, the land and the conditions beside it and the events along it. This is the pure model and its
 * layout maths; the component only draws it. Everything is indexed by km along the selected route and
 * timed for the selected departure. No colours here: the sky is described by the sun's altitude and
 * the cloud, conditions by risk level, and the component paints both.
 */
import { distance, duration, type UnitSystem } from '../lib/format';
import type { Journey } from './journey';
import { LENSES, lensLevel, type Lens } from './lenses';
import { RISK_LEVELS, type RiskLevel } from './modes';
import type { PassStatus } from './passes';
import type { PauseAdvice } from './pause';
import { positionAtKm, readingBounds, timeAtKm } from './playhead';
import type { Factor } from './risk';
import { riverName, type CrossingReading, type RiverStatus } from './rivers';
import { nativeName } from './scripts';
import { buildStory, type Border, type PlaceOnRoute } from './story';
import { sunPosition } from './sun';
import { NOTABLE_GAP_KM, RANGE_MARGIN, type Supply } from './supply';
import { FACTOR_LABEL } from './verdict';
import type { Evaluation, Plan } from './window';

export type SkyPhase = 'night' | 'dawn' | 'day' | 'dusk';

export interface SkySample {
  km: number;
  /** When you're there. */
  ms: number;
  /** The sun's altitude where and when you're there, degrees (negative below the horizon). */
  sunAltDeg: number;
  /** From the forecast hour you're there; null where the source has none or it's beyond the forecast. */
  cloudPct: number | null;
  rainMm: number | null;
  phase: SkyPhase;
}

export interface ProfilePoint {
  km: number;
  /** Null until elevations load (or when they couldn't). */
  elevationM: number | null;
}

export interface ConditionRun {
  fromKm: number;
  toKm: number;
  /** Null where there's no forecast: drawn as missing, never as safe. */
  level: RiskLevel | null;
}

export type StripRowKind =
  | 'start'
  | 'end'
  | 'place'
  | 'border'
  | 'river'
  | 'pass'
  | 'summit'
  | 'sunrise'
  | 'sunset'
  | 'weather'
  | 'fuel'
  | 'gap'
  | 'break'
  | 'milestone';

export interface StripRow {
  /** Stable for the same road as the departure changes, unique within the model. */
  id: string;
  km: number;
  ms: number;
  kind: StripRowKind;
  title: string;
  detail?: string;
  /** Risk level this row speaks for (weather, a shut pass, a supply gap beyond range). */
  level?: RiskLevel | null;
  /** The Wikipedia place (with its thumbnail when it has one), for place rows and a break at a place. */
  place?: PlaceOnRoute;
  /** A border row's new region in its own script, when it has one ("ಕರ್ನಾಟಕ"). */
  script?: string;
  /** Road reference for milestone rows ("NH48"). */
  road?: string;
  passStatus?: PassStatus;
  riverStatus?: RiverStatus;
  /** The weather row's condition. */
  factor?: Factor;
  lat: number;
  lng: number;
}

export interface StripModel {
  totalKm: number;
  departMs: number;
  arriveMs: number;
  sky: SkySample[];
  profile: ProfilePoint[];
  conditions: Record<Lens, ConditionRun[]>;
  rows: StripRow[];
}

export interface StripInput {
  plan: Plan;
  /** The departure shown. When a break is on, pass the paused evaluation (`PauseAdvice.paused`). */
  evaluation: Evaluation;
  /** Defaults to the evaluation's route. */
  journey?: Journey;
  from: string;
  to: string;
  units: UnitSystem;
  /** From the story (`useStory`), once loaded. */
  places?: PlaceOnRoute[];
  borders?: Border[];
  /** Stops read at your ETA; the longest gap makes rows when it's notable. */
  supply?: Supply | null;
  /** River crossings read at this departure (`readCrossings`). */
  rivers?: CrossingReading[];
  /** The worth-it break, when it's shown; `evaluation` should then be `pause.paused`. */
  pause?: PauseAdvice | null;
}

/** Sky samples are this far apart at most, km, until the cap. */
const SKY_STEP_KM = 2;
export const MAX_SKY_SAMPLES = 120;
/** Civil twilight: between these sun altitudes the sky is dawn or dusk, not day or night. */
const TWILIGHT_DEG = 6;
const MAX_MILESTONES = 12;
const KM_FT = 3.28084;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const height = (m: number, units: UnitSystem) =>
  `${Math.round(units === 'imperial' ? m * KM_FT : m).toLocaleString()} ${units === 'imperial' ? 'ft' : 'm'}`;

export function skyPhase(ms: number, lat: number, lng: number): SkyPhase {
  const alt = sunPosition(ms, lat, lng).altitudeDeg;
  if (alt >= TWILIGHT_DEG) return 'day';
  if (alt < -TWILIGHT_DEG) return 'night';
  return sunPosition(ms + 15 * 60_000, lat, lng).altitudeDeg > alt ? 'dawn' : 'dusk';
}

/** "NH48" -> "NH 48"; a ref without a number stays as it is. */
export function roadLabel(ref: string): string {
  const m = /^([A-Z]+)\s*-?\s*(\d+[A-Z]*)$/.exec(ref.toUpperCase().trim());
  return m ? `${m[1]} ${m[2]}` : ref.trim();
}

function readingAt(e: Evaluation, bounds: { fromKm: number; toKm: number }[], km: number) {
  const i = bounds.findIndex((b) => km <= b.toKm);
  return e.readings[i < 0 ? e.readings.length - 1 : i];
}

function skyOf(j: Journey, e: Evaluation, totalKm: number): SkySample[] {
  const bounds = readingBounds(e.readings);
  const n = Math.max(1, Math.min(MAX_SKY_SAMPLES - 1, Math.ceil(totalKm / SKY_STEP_KM)));
  return Array.from({ length: n + 1 }, (_, i) => {
    const km = (totalKm * i) / n;
    const ms = timeAtKm(e, km);
    const p = positionAtKm(j, km);
    const c = readingAt(e, bounds, km)?.conditions ?? null;
    return {
      km,
      ms,
      sunAltDeg: sunPosition(ms, p.lat, p.lng).altitudeDeg,
      cloudPct: c?.cloudPct ?? null,
      rainMm: c ? c.rainMm : null,
      phase: skyPhase(ms, p.lat, p.lng),
    };
  });
}

/** Each lens's level along the road, as runs of equal level. */
export function conditionRuns(e: Evaluation): Record<Lens, ConditionRun[]> {
  const bounds = readingBounds(e.readings);
  const out = {} as Record<Lens, ConditionRun[]>;
  for (const { id } of LENSES) {
    const runs: ConditionRun[] = [];
    e.readings.forEach((r, i) => {
      const level = lensLevel(r.assessment, id);
      const last = runs[runs.length - 1];
      if (last && last.level === level) last.toKm = bounds[i]!.toKm;
      else runs.push({ ...bounds[i]!, level });
    });
    out[id] = runs.filter((r) => r.toKm > r.fromKm || runs.length === 1);
  }
  return out;
}

/**
 * One row per condition that turns high or worse, at the first place it does, however many times it
 * comes and goes ("Freezing temperatures" once, not once per stretch). Darkness has the sunset row and
 * a shut pass its own; the rest come in order of severity, at most `max`.
 */
function weatherRows(e: Evaluation, units: UnitSystem, max = 4): { factor: Factor; level: RiskLevel; km: number; detail: string }[] {
  const by = new Map<Factor, { level: RiskLevel; km: number; spanKm: number; stretches: number; lastIndex: number }>();
  e.readings.forEach((r, i) => {
    const a = r.assessment;
    if (!a || a.level < 2 || !a.factor || a.factor === 'dark' || a.factor === 'closure') return;
    const cur = by.get(a.factor);
    if (!cur) {
      by.set(a.factor, { level: a.level, km: r.checkpoint.km, spanKm: r.checkpoint.spanKm, stretches: 1, lastIndex: i });
      return;
    }
    cur.level = Math.max(cur.level, a.level) as RiskLevel;
    cur.spanKm += r.checkpoint.spanKm;
    if (i > cur.lastIndex + 1) cur.stretches++;
    cur.lastIndex = i;
  });
  return [...by]
    .sort((a, b) => b[1].level - a[1].level || a[1].km - b[1].km)
    .slice(0, max)
    .map(([factor, w]) => ({
      factor,
      level: w.level,
      km: w.km,
      detail: `${RISK_LEVELS[w.level]} for ${distance(w.spanKm, units)}${w.stretches > 1 ? `, in ${w.stretches} stretches` : ''}`,
    }));
}

const SUPPLY_WORDS = {
  fuel: { what: 'fuel', before: 'Fill up before you leave' },
  ev: { what: 'charging', before: 'Charge up before you leave' },
  food: { what: 'food or water', before: 'Carry water and something to eat' },
} as const;

const RIVER_WORDS: Record<RiverStatus, string> = {
  rising: 'Forecast to start running when you cross',
  falling: 'Flow forecast to fall by the time you cross',
  steady: 'Flow forecast steady',
  beyond: 'Beyond the river forecast for this departure',
  unknown: 'No flow forecast here',
};

const times = (r: number) => (r >= 10 ? Math.round(r).toString() : r.toFixed(1).replace(/\.0$/, ''));

type Draft = Omit<StripRow, 'lat' | 'lng' | 'ms'> & { ms?: number; lat?: number; lng?: number };

export function buildStrip(input: StripInput): StripModel {
  const { plan, evaluation: e, from, to, units } = input;
  const j = input.journey ?? plan.journeys[e.journeyIndex]!;
  const totalKm = j.distanceKm;
  const drafts: Draft[] = [];
  const add = (d: Draft) => drafts.push(d);

  const startRoad = j.checkpoints[0]?.road;
  add({ id: 'start', km: 0, ms: e.departMs, kind: 'start', title: `Leave ${from}`, ...(startRoad && { detail: `On ${roadLabel(startRoad)}`, road: startRoad }) });
  add({ id: 'end', km: totalKm, ms: e.arriveMs, kind: 'end', title: `Arrive in ${to}` });

  // Passes, places, borders, sunrise, sunset and the summit come from the story, which already knows them.
  const sunN = { sunrise: 0, sunset: 0 };
  for (const ev of buildStory(j, e, input.places ?? [], input.borders ?? [])) {
    switch (ev.kind) {
      case 'sunrise':
      case 'sunset': {
        const n = sunN[ev.kind]++;
        add({
          id: `${ev.kind}-${n}`,
          km: ev.km,
          ms: ev.ms,
          kind: ev.kind,
          title: ev.kind === 'sunrise' ? 'Sunrise' : 'Sunset',
          detail: ev.kind === 'sunrise' ? 'Daylight from about here' : 'Lights on from about here',
        });
        break;
      }
      case 'border': {
        const b = ev.border;
        const script = nativeName(b.to);
        add({
          id: `border-${b.to}-${Math.round(b.km)}`,
          km: b.km,
          kind: 'border',
          title: b.international ? `Cross into ${b.to}` : `Enter ${b.to}`,
          detail: `Leaving ${b.from}`,
          ...(script && { script }),
        });
        break;
      }
      case 'pass': {
        const { pass, status } = ev;
        const note = status === 'open' ? cap(pass.season) : status === 'closed' ? `Usually snowbound then; ${pass.season}` : `May still be shut; ${pass.season}`;
        add({
          id: `pass-${pass.id}`,
          km: ev.km,
          kind: 'pass',
          title: `Cross ${pass.name}, ${height(pass.elevationM, units)}`,
          detail: note,
          level: status === 'closed' ? 4 : status === 'uncertain' ? 3 : null,
          passStatus: status,
        });
        break;
      }
      case 'summit':
        add({ id: 'summit', km: ev.km, kind: 'summit', title: 'Highest point', detail: `${height(ev.elevationM, units)} above sea level` });
        break;
      case 'place': {
        const p = ev.place;
        const where = p.offKm < 0.8 ? 'by the road' : `${distance(p.offKm, units)} off the road`;
        add({
          id: `place-${p.pageId}`,
          km: ev.km,
          kind: 'place',
          title: p.title,
          detail: [p.description && cap(p.description), where].filter(Boolean).join(' · '),
          place: p,
          lat: p.lat,
          lng: p.lng,
        });
        break;
      }
      default:
        break;
    }
  }

  for (const w of weatherRows(e, units)) {
    add({ id: `weather-${w.factor}`, km: w.km, kind: 'weather', title: cap(FACTOR_LABEL[w.factor]), detail: w.detail, level: w.level, factor: w.factor });
  }

  const s = input.supply;
  if (s?.gap && (s.beyondRange || s.gap.toKm - s.gap.fromKm >= NOTABLE_GAP_KM[s.key])) {
    const { gap } = s;
    const words = SUPPLY_WORDS[s.key];
    const len = distance(gap.toKm - gap.fromKm, units);
    const short = s.rangeKm !== null && gap.toKm - gap.fromKm > s.rangeKm * RANGE_MARGIN;
    const range = short ? `More than ${Math.round(RANGE_MARGIN * 100)}% of your ${distance(s.rangeKm!, units)} range` : null;
    const level = short ? 3 : null;
    if (gap.before) {
      const b = gap.before;
      const state = b.open === true ? 'open when you pass' : 'hours not listed, likely open';
      add({
        id: 'supply-last',
        km: b.km,
        kind: 'fuel',
        title: `Last open ${words.what} for ${len}`,
        detail: [b.name, state, range].filter(Boolean).join(' · '),
        level,
        lat: b.lat,
        lng: b.lng,
      });
    } else {
      add({ id: 'supply-gap', km: gap.fromKm, kind: 'gap', title: `No open ${words.what} for the first ${len}`, detail: range ? `${range}. ${words.before}` : words.before, level });
    }
    if (gap.toKm < totalKm - 0.5) {
      const next = s.keyStops.find((k) => Math.abs(k.km - gap.toKm) < 0.05 && k.open !== false);
      add({
        id: 'supply-again',
        km: gap.toKm,
        kind: 'gap',
        title: `Open ${words.what} again after ${len}`,
        ...(next?.name && { detail: next.name }),
        ...(next && { lat: next.lat, lng: next.lng }),
      });
    }
  }

  for (const r of input.rivers ?? []) {
    const c = r.crossing;
    const detail = r.status === 'rising' && r.ratio !== null ? `Forecast to run ${times(r.ratio)} times today’s flow when you cross` : RIVER_WORDS[r.status];
    add({
      id: `river-${c.id}`,
      km: c.km,
      kind: 'river',
      title: c.name ? riverName(c.name) : 'A river',
      detail,
      riverStatus: r.status,
      lat: c.lat,
      lng: c.lng,
    });
  }

  j.stops.forEach((stop, i) => {
    add({
      id: `stop-${i}`,
      km: stop.km,
      ms: e.departMs + stop.startS * 1000 + (e.pause && stop.km > j.checkpoints[e.pause.atIndex]!.km ? e.pause.durationS * 1000 : 0),
      kind: 'break',
      title: `${duration(stop.durationS)} ${stop.kind === 'rest' ? 'rest' : 'break'}`,
      detail: stop.kind === 'rest' ? 'After 11 hours at the wheel' : 'After 8 hours at the wheel',
    });
  });

  const p = input.pause;
  if (p) {
    const km = p.place?.km ?? p.stop?.km ?? p.at.km;
    const where = p.place ? `At ${p.place.title}, hours not listed` : p.stop ? `At ${p.stop.name || 'a mapped stop'}` : null;
    add({
      id: 'break',
      km,
      ms: p.startMs,
      kind: 'break',
      title: `${duration((p.endMs - p.startMs) / 1000)} break`,
      ...(where && { detail: `${where}. The worst drops from ${RISK_LEVELS[p.base.worst].toLowerCase()} to ${RISK_LEVELS[p.paused.worst].toLowerCase()}` }),
      ...(p.place && { place: p.place, lat: p.place.lat, lng: p.place.lng }),
      ...(!p.place && p.stop && { lat: p.stop.lat, lng: p.stop.lng }),
    });
  }

  addMilestones(j, to, units, add);

  return {
    totalKm,
    departMs: e.departMs,
    arriveMs: e.arriveMs,
    sky: skyOf(j, e, totalKm),
    profile: j.checkpoints.map((c) => ({ km: c.km, elevationM: c.elevationM ?? null })),
    conditions: conditionRuns(e),
    rows: finish(drafts, j, e),
  };
}

/** Where the road changes to another numbered road for at least two checkpoints: "Onto NH 48". */
function addMilestones(j: Journey, to: string, units: UnitSystem, add: (d: Draft) => void) {
  const cps = j.checkpoints;
  let current = cps[0]?.road ?? '';
  let count = 0;
  for (let i = 1; i < cps.length && count < MAX_MILESTONES; i++) {
    const ref = cps[i]!.road;
    if (!ref || ref === current || !/\d/.test(ref)) continue;
    const next = cps[i + 1];
    if (next && next.road !== ref) continue;
    current = ref;
    add({
      id: `road-${ref}-${count}`,
      km: cps[i]!.km,
      kind: 'milestone',
      title: `Onto ${roadLabel(ref)}`,
      detail: `${distance(Math.max(0, j.distanceKm - cps[i]!.km), units)} to ${to}`,
      road: ref,
    });
    count++;
  }
}

const KIND_ORDER: Partial<Record<StripRowKind, number>> = { start: -1, end: 1 };

/** Times and places filled in, duplicates dropped, ids made unique, in road order. */
function finish(drafts: Draft[], j: Journey, e: Evaluation): StripRow[] {
  const seen = new Set<string>();
  const ids = new Map<string, number>();
  const rows: StripRow[] = [];
  const sorted = drafts
    .map((d) => ({ ...d, km: Math.min(j.distanceKm, Math.max(0, d.km)) }))
    .sort((a, b) => (KIND_ORDER[a.kind] ?? 0) - (KIND_ORDER[b.kind] ?? 0) || a.km - b.km || (a.ms ?? 0) - (b.ms ?? 0));
  for (const d of sorted) {
    const dup = `${d.kind}|${d.title}|${Math.round(d.km)}`;
    if (seen.has(dup)) continue;
    seen.add(dup);
    const n = ids.get(d.id) ?? 0;
    ids.set(d.id, n + 1);
    const at = d.lat === undefined || d.lng === undefined ? positionAtKm(j, d.km) : { lat: d.lat, lng: d.lng };
    rows.push({ ...d, id: n ? `${d.id}-${n}` : d.id, ms: d.ms ?? timeAtKm(e, d.km), lat: at.lat, lng: at.lng });
  }
  return rows;
}

/* ---------- Layout: rows spaced by distance, empty stretches compressed ---------- */

export interface StripLayoutOptions {
  /** Distance scale where there's room for it, px per km. */
  pxPerKmMin: number;
  /** Rows never sit closer than this, px, so labels don't collide. */
  minRowGapPx: number;
  /** An empty stretch longer than this on the scale is drawn this tall, with a break marker. */
  maxEmptyPx: number;
}

export interface StripBreak {
  fromKm: number;
  toKm: number;
  /** Where the compressed stretch is drawn, px. */
  y0: number;
  y1: number;
}

export interface StripLayout {
  height: number;
  rows: { id: string; km: number; y: number }[];
  breaks: StripBreak[];
  /** km to y, piecewise linear between these (km never decreases, y always increases). */
  knots: { km: number; y: number }[];
}

export function stripLayout(model: Pick<StripModel, 'rows' | 'totalKm'>, opts: StripLayoutOptions): StripLayout {
  const minGap = Math.max(1, opts.minRowGapPx);
  const maxEmpty = Math.max(minGap, opts.maxEmptyPx);
  const knots: { km: number; y: number }[] = [];
  const rows: StripLayout['rows'] = [];
  const breaks: StripBreak[] = [];
  let prev = { km: 0, y: 0 };
  const step = (km: number, gapAtLeast: number) => {
    const natural = (km - prev.km) * opts.pxPerKmMin;
    let gap: number;
    if (natural > maxEmpty) {
      gap = maxEmpty;
      breaks.push({ fromKm: prev.km, toKm: km, y0: prev.y, y1: prev.y + gap });
    } else {
      gap = Math.max(gapAtLeast, natural);
    }
    prev = { km, y: prev.y + gap };
    knots.push(prev);
    return prev.y;
  };

  const sorted = [...model.rows].sort((a, b) => a.km - b.km);
  knots.push(prev);
  sorted.forEach((r, i) => {
    // The first row sits at the top when it's at the start; anything else is spaced like the rest.
    const y = i === 0 && r.km <= 0 ? 0 : step(r.km, minGap);
    rows.push({ id: r.id, km: r.km, y });
  });
  if (prev.km < model.totalKm) step(model.totalKm, 0);
  return { height: prev.y, rows, breaks, knots };
}

/** The y of a km on the strip (clamped to the road). */
export function yAtKm(layout: Pick<StripLayout, 'knots'>, km: number): number {
  const k = layout.knots;
  if (!k.length || km <= k[0]!.km) return k[0]?.y ?? 0;
  for (let i = 1; i < k.length; i++) {
    const a = k[i - 1]!;
    const b = k[i]!;
    if (km <= b.km) return b.km === a.km ? a.y : a.y + ((km - a.km) / (b.km - a.km)) * (b.y - a.y);
  }
  return k[k.length - 1]!.y;
}

/** The km at a y on the strip (clamped): what the reading line is over as the strip scrolls. */
export function kmAtY(layout: Pick<StripLayout, 'knots'>, y: number): number {
  const k = layout.knots;
  if (!k.length || y <= k[0]!.y) return k[0]?.km ?? 0;
  for (let i = 1; i < k.length; i++) {
    const a = k[i - 1]!;
    const b = k[i]!;
    if (y <= b.y) return b.y === a.y ? a.km : a.km + ((y - a.y) / (b.y - a.y)) * (b.km - a.km);
  }
  return k[k.length - 1]!.km;
}

/** "··· 64 km ···" for a compressed stretch. */
export function breakLabel(b: Pick<StripBreak, 'fromKm' | 'toKm'>, units: UnitSystem): string {
  return `··· ${distance(b.toKm - b.fromKm, units, 0)} ···`;
}
