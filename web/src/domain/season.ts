/**
 * The season planner: the departure window, scaled from hours to months. Past the 16-day forecast
 * horizon, "when should I go?" is a question about climate, so each month is read from 25 years of
 * averages at a handful of places along the road, plus the seasonal pass closures Payanam already knows.
 *
 * What the averages can say, and what they can't:
 *  - rain is a monthly mean (mm a day), so it finds the wet season, not a given storm;
 *  - heat and cold are the month's hottest day and coldest night, averaged over the years;
 *  - snow is snowfall on land (mm of water a day); wind is the month's windiest day;
 *  - fog isn't in this data, so it is never claimed (the UI says so);
 *  - a value the source doesn't have stays missing; nothing is filled in.
 * The grid is coarse (about 50 km). Temperatures are moved to the road's height where it's known
 * (`heightShiftC`); snow isn't, so it's worded as the high ground nearby. Closures come from
 * `passes.ts`, which is why they're scored on their own.
 */
import type { PointClimate } from '../api/climate';
import { distance, temperature, type UnitSystem } from '../lib/format';
import type { Checkpoint, Journey } from './journey';
import type { ModeId, RiskLevel, TravelMode } from './modes';
import { PASS_BY_ID, type PassStatus } from './passes';

export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

/** NASA POWER's native grid: 0.5° of latitude by 0.625° of longitude. */
export function snapToPowerGrid(lat: number, lng: number): { lat: number; lng: number } {
  const r = (v: number, step: number) => Number((Math.round(v / step) * step).toFixed(4));
  return { lat: r(lat, 0.5), lng: r(lng, 0.625) };
}

/** At most this many places per road: one climate request each. */
export const MAX_SEASON_SAMPLES = 8;

/**
 * Places to read the climate at: both ends, any seasonal pass (closures are per pass), and evenly
 * spaced checkpoints between, at most one per climate grid cell.
 */
export function seasonSamples(journey: Pick<Journey, 'checkpoints'>, max = MAX_SEASON_SAMPLES): Checkpoint[] {
  const cps = journey.checkpoints;
  if (!cps.length) return [];
  const passes = cps.filter((c) => c.passId).slice(0, Math.max(0, max - 2));
  const picked = new Map<number, Checkpoint>();
  const cells = new Set<string>();
  const cell = (c: Checkpoint) => {
    const g = snapToPowerGrid(c.lat, c.lng);
    return `${g.lat},${g.lng}`;
  };
  const add = (c: Checkpoint, force = false) => {
    if (picked.has(c.index) || picked.size >= max) return;
    const k = cell(c);
    if (!force && cells.has(k)) return;
    cells.add(k);
    picked.set(c.index, c);
  };
  add(cps[0]!, true);
  if (cps.length > 1) add(cps[cps.length - 1]!, true);
  for (const p of passes) add(p, true);
  // Fill evenly, finest first: halves, then quarters, and so on, so a cap keeps the spread even.
  for (let parts = 2; picked.size < max && parts <= cps.length; parts *= 2) {
    for (let i = 1; i < parts && picked.size < max; i += 2) add(cps[Math.round(((cps.length - 1) * i) / parts)]!);
  }
  return [...picked.values()].sort((a, b) => a.km - b.km);
}

export type SeasonFactor = 'pass' | 'snow' | 'cold' | 'rain' | 'heat' | 'wind';

export interface SeasonReason {
  factor: SeasonFactor;
  level: RiskLevel;
  /** The climate value behind it (mm a day, °C or m/s). 0 for a pass. */
  value: number;
  /** Nights below freezing that month, when the reason is cold. */
  frostDays?: number | null;
  passId?: string;
  passStatus?: PassStatus;
}

export interface SeasonPlace {
  km: number;
  lat: number;
  lng: number;
  road: string;
  passId?: string;
}

export interface SeasonSample extends SeasonPlace {
  /** Null when the climate couldn't be read here. */
  climate: PointClimate | null;
  /** Ground height of the road here, m, when terrain loaded. Temperatures are moved to it. */
  elevationM?: number | null;
}

/** Standard atmosphere: about 6.5 °C cooler for every kilometre up. */
const LAPSE_C_PER_M = 0.0065;

/**
 * °C to add to the grid cell's temperatures for the road's own height. The cell is a 50 km average,
 * so in the hills it can sit far above (or below) the road: Manali's cell is at about 4,000 m, the
 * town at 2,050 m. Zero when either height is unknown or the two are close.
 */
export function heightShiftC(cellElevationM: number | null, roadElevationM: number | null | undefined): number {
  if (cellElevationM == null || roadElevationM == null) return 0;
  const dz = cellElevationM - roadElevationM;
  return Math.abs(dz) < 150 ? 0 : dz * LAPSE_C_PER_M;
}

export interface MonthOutlook {
  /** 0 = January. */
  month: number;
  /** Hardest level anywhere on the road. Null when nothing could be read for this month. */
  level: RiskLevel | null;
  /** Mean level over the places read, 0 to 4: the tie-break between months of equal level. */
  meanLevel: number | null;
  /** Where it's hardest, and why (strongest first). Null when the month is calm everywhere. */
  worst: (SeasonPlace & { reasons: SeasonReason[] }) | null;
}

export interface SeasonOutlook {
  months: MonthOutlook[];
  /** Months at the lowest level, calmest (by mean) first. */
  best: number[];
  /** The hardest month, or null when no month stands out from the rest. */
  hardest: number | null;
  /** Places read, and how many of those had no climate data. */
  sampled: number;
  missing: number;
}

/** Bikes, cyclists and walkers meet the weather without a roof. */
const EXPOSED: ReadonlySet<ModeId> = new Set(['motorcycle', 'bike', 'walk']);

type Edges = readonly [number, number, number];
interface Bands {
  /** mm a day, mean >= edge. */
  rain: Edges;
  /** °C, hottest day >= edge. */
  heat: Edges;
  /** °C, coldest night <= edge. */
  cold: Edges;
  /** mm of water a day, mean >= edge. */
  snow: Edges;
  /** m/s, windiest day >= edge. */
  wind: Edges;
}

const ENCLOSED: Bands = {
  rain: [5, 10, 18],
  heat: [45, 48, 99],
  cold: [0, -8, -18],
  snow: [0.5, 1.2, 2.5],
  wind: [18, 24, 99],
};

const OPEN_AIR: Bands = {
  rain: [2.5, 6, 12],
  heat: [40, 43, 46],
  cold: [3, -2, -12],
  snow: [0.3, 0.8, 1.8],
  wind: [12, 16, 20],
};

/** High-sided trucks with a load feel crosswind sooner than cars. */
const LOADED_WIND: Edges = [14, 18, 24];

export function bandsFor(mode: Pick<TravelMode, 'id' | 'usesLoad'>): Bands {
  if (EXPOSED.has(mode.id)) return OPEN_AIR;
  return mode.usesLoad ? { ...ENCLOSED, wind: LOADED_WIND } : ENCLOSED;
}

const above = (v: number, e: Edges): RiskLevel => (v >= e[2] ? 3 : v >= e[1] ? 2 : v >= e[0] ? 1 : 0);
const below = (v: number, e: Edges): RiskLevel => (v <= e[2] ? 3 : v <= e[1] ? 2 : v <= e[0] ? 1 : 0);

/** Reasons one place is hard in one month, strongest first. Null when there's nothing to read. */
export function monthReasons(sample: SeasonSample, month: number, bands: Bands): SeasonReason[] | null {
  const out: SeasonReason[] = [];
  const pass = sample.passId ? PASS_BY_ID[sample.passId] : undefined;
  if (pass) {
    const status = pass.months[month]!;
    if (status !== 'open') out.push({ factor: 'pass', level: status === 'closed' ? 4 : 3, value: 0, passId: pass.id, passStatus: status });
  }
  const c = sample.climate;
  // Without climate, only a closure can be said; an open pass alone isn't "calm".
  if (!c) return out.length ? out : null;
  {
    const shift = heightShiftC(c.cellElevationM, sample.elevationM);
    const rain = c.rainMmDay[month];
    const hot = c.hottestC[month] == null ? null : c.hottestC[month]! + shift;
    const cold = c.coldestC[month] == null ? null : c.coldestC[month]! + shift;
    const snow = c.snowMmDay[month];
    const wind = c.windiestMs[month];
    const values = [rain, hot, cold, snow, wind];
    if (!pass && values.every((v) => v === null || v === undefined)) return null;
    if (snow != null) out.push({ factor: 'snow', level: above(snow, bands.snow), value: snow });
    if (cold != null) out.push({ factor: 'cold', level: below(cold, bands.cold), value: cold, frostDays: c.frostDays[month] ?? null });
    if (rain != null) out.push({ factor: 'rain', level: above(rain, bands.rain), value: rain });
    if (hot != null) out.push({ factor: 'heat', level: above(hot, bands.heat), value: hot });
    if (wind != null) out.push({ factor: 'wind', level: above(wind, bands.wind), value: wind });
  }
  // Stable sort: equal levels keep the order above (closures, then snow and ice, then rain).
  return out.filter((r) => r.level > 0).sort((a, b) => b.level - a.level);
}

const placeOf = (s: SeasonSample): SeasonPlace => ({ km: s.km, lat: s.lat, lng: s.lng, road: s.road, ...(s.passId ? { passId: s.passId } : {}) });

export function seasonOutlook(samples: SeasonSample[], mode: Pick<TravelMode, 'id' | 'usesLoad'>): SeasonOutlook {
  const bands = bandsFor(mode);
  const months: MonthOutlook[] = MONTHS.map((_, month) => {
    let level: RiskLevel | null = null;
    let sum = 0;
    let read = 0;
    let worst: MonthOutlook['worst'] = null;
    let worstWeight = -1;
    for (const s of samples) {
      const reasons = monthReasons(s, month, bands);
      if (!reasons) continue;
      const l = (reasons[0]?.level ?? 0) as RiskLevel;
      read++;
      sum += l;
      level = level === null ? l : (Math.max(level, l) as RiskLevel);
      // Hardest place: highest level, then the most going on there; the earliest wins a tie.
      const weight = l * 100 + reasons.reduce((a, r) => a + r.level, 0);
      if (l > 0 && weight > worstWeight) {
        worstWeight = weight;
        worst = { ...placeOf(s), reasons };
      }
    }
    return { month, level, meanLevel: read ? sum / read : null, worst };
  });

  const known = months.filter((m) => m.level !== null);
  const minLevel = known.length ? Math.min(...known.map((m) => m.level!)) : null;
  const best = known
    .filter((m) => m.level === minLevel)
    .sort((a, b) => a.meanLevel! - b.meanLevel! || a.month - b.month)
    .map((m) => m.month);
  const hardestMonth = [...known].sort(
    (a, b) => b.level! - a.level! || b.meanLevel! - a.meanLevel! || strongerTop(b, a) || a.month - b.month,
  )[0];
  const hardest = hardestMonth && hardestMonth.level! > minLevel! ? hardestMonth.month : null;

  return { months, best, hardest, sampled: samples.length, missing: samples.filter((s) => !s.climate).length };
}

/** How hard a reason bites, comparable only within one factor (colder is harder for cold). */
const intensity = (r: SeasonReason) => (r.factor === 'cold' ? -r.value : r.factor === 'pass' ? r.level : r.value);

/** Between two months of equal level: positive when `a`'s top reason is a stronger case of the same thing. */
function strongerTop(a: MonthOutlook, b: MonthOutlook): number {
  const ra = a.worst?.reasons[0];
  const rb = b.worst?.reasons[0];
  if (!ra || !rb || ra.factor !== rb.factor) return 0;
  return Math.sign(intensity(ra) - intensity(rb));
}

/** Runs of consecutive months, wrapping past December (so October to February is one run). */
export function monthRuns(months: number[]): number[][] {
  const set = new Set(months);
  if (set.size === 12) return [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]];
  const runs: number[][] = [];
  for (const m of [...set].sort((a, b) => a - b)) {
    if (set.has((m + 11) % 12)) continue; // not the start of a run
    const run = [m];
    for (let n = (m + 1) % 12; set.has(n); n = (n + 1) % 12) run.push(n);
    runs.push(run);
  }
  return runs;
}

function runText(run: number[]): string {
  const first = MONTHS[run[0]!]!;
  const last = MONTHS[run[run.length - 1]!]!;
  if (run.length === 1) return `in ${first}`;
  if (run.length === 2) return `in ${first} and ${last}`;
  return `from ${first} to ${last}`;
}

const perDay = (mm: number, u: UnitSystem) =>
  u === 'imperial' ? `${(mm / 25.4).toFixed(2)} in` : `${mm < 10 ? mm.toFixed(1) : Math.round(mm)} mm`;
const windSpeed = (ms: number, u: UnitSystem) => (u === 'imperial' ? `${Math.round(ms * 3.6 * 0.621371)} mph` : `${Math.round(ms * 3.6)} km/h`);

/** One reason in plain words, e.g. "about 17 mm of rain a day". */
export function reasonText(r: SeasonReason, u: UnitSystem): string {
  switch (r.factor) {
    case 'pass': {
      const name = PASS_BY_ID[r.passId ?? '']?.name ?? 'A pass';
      return r.passStatus === 'closed' ? `${name} is usually shut by snow` : `${name} may still be shut`;
    }
    case 'snow':
      return `snow falls on the high ground here (about ${perDay(r.value, u)} of water a day)`;
    case 'cold': {
      const frost = r.frostDays && r.frostDays >= 1 ? `, frost on about ${Math.round(r.frostDays)} nights` : '';
      return `the coldest nights fall to ${temperature(r.value, u)}${frost}`;
    }
    case 'rain':
      return `about ${perDay(r.value, u)} of rain a day`;
    case 'heat':
      return `the hottest days reach ${temperature(r.value, u)}`;
    case 'wind':
      return `the windiest days reach ${windSpeed(r.value, u)}`;
  }
}

/** "near the 120 km mark on NH3", "at the start", "near the end". */
export function placeText(p: SeasonPlace, totalKm: number, u: UnitSystem): string {
  if (p.passId && PASS_BY_ID[p.passId]) return `at ${PASS_BY_ID[p.passId]!.name}`;
  if (p.km < 1) return 'at the start';
  if (totalKm - p.km < 1) return 'near the end';
  return `near the ${distance(p.km, u)} mark${p.road ? ` on ${p.road}` : ''}`;
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One plain line: when to go, and the month to avoid and why. */
export function seasonSummary(o: SeasonOutlook, totalKm: number, u: UnitSystem): string {
  const known = o.months.filter((m) => m.level !== null);
  if (!known.length) return 'No climate averages could be read for this road.';
  if (known.every((m) => m.level === 0)) return 'No month stands out: on average the rain, heat, cold and snow stay mild all year.';
  const parts: string[] = [];
  if (o.best.length < known.length) {
    parts.push(`Best ${monthRuns(o.best).map(runText).join(', or ')}.`);
  } else {
    parts.push('Every month is much the same on this road.');
  }
  if (o.hardest !== null) {
    const m = o.months[o.hardest]!;
    const top = m.worst?.reasons[0];
    if (m.worst && top) {
      const where = top.factor === 'pass' ? '' : ` ${placeText(m.worst, totalKm, u)}`;
      parts.push(`${MONTHS[o.hardest]} is the hardest: ${reasonText(top, u)}${where}.`);
    }
  }
  return capitalise(parts.join(' '));
}
