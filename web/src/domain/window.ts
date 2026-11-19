/**
 * The departure window: every route evaluated at every departure hour, from one forecast fetch.
 * Each checkpoint has an hourly forecast, so moving the departure only changes which hour we read.
 */
import type { HourConditions, PointForecast } from '../weather/types';
import type { Checkpoint, Journey } from './journey';
import type { RiskLevel, TravelMode } from './modes';
import { assessForMode, type Assessment, type RoadContext } from './risk';
import { PASS_BY_ID, passStatus } from './passes';
import { isSunGlare } from './sun';

const HOUR = 3_600_000;
export const WINDOW_HOURS = 48;
/** Never ask for more forecast points than this per plan. */
const MAX_POINTS = 160;

export interface ForecastAssignment {
  points: { lat: number; lng: number }[];
  /** index[journey][checkpoint] -> position in `points`. */
  index: number[][];
}

/** Snap checkpoints to a grid so nearby ones (and shared stretches of alternatives) share a forecast. */
export function assignForecastPoints(journeys: Journey[], gridDeg: number): ForecastAssignment {
  for (let grid = gridDeg; ; grid *= 2) {
    const keys = new Map<string, number>();
    const points: { lat: number; lng: number }[] = [];
    const index = journeys.map((j) =>
      j.checkpoints.map((cp) => {
        const lat = Math.round(cp.lat / grid) * grid;
        const lng = Math.round(cp.lng / grid) * grid;
        const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
        let at = keys.get(key);
        if (at === undefined) {
          at = points.length;
          keys.set(key, at);
          points.push({ lat, lng });
        }
        return at;
      }),
    );
    if (points.length <= MAX_POINTS || grid > 2) return { points, index };
  }
}

/** Days are counted in each place's local time, which can run up to 14 h ahead of UTC. */
const MAX_UTC_AHEAD_H = 14;

/**
 * Forecast models resolve roughly 10 to 25 km over India. On long trips, forecast points closer than
 * that buy duplicate data at one metered call each, so the grid widens with the distance (0.2° is
 * about 22 km, 0.25° about 28 km). Checkpoints stay where they are; only the forecast cell is shared.
 */
export function forecastGridFor(modeGridDeg: number, distanceKm: number): number {
  if (distanceKm > 400) return Math.max(modeGridDeg, 0.25);
  if (distanceKm > 150) return Math.max(modeGridDeg, 0.2);
  return modeGridDeg;
}

/** Forecast days needed to cover `WINDOW_HOURS` of departures plus the longest trip. */
export function forecastDaysNeeded(nowMs: number, longestTripS: number): number {
  const sinceMidnightH = (nowMs % (24 * HOUR)) / HOUR;
  return Math.min(16, Math.ceil((sinceMidnightH + MAX_UTC_AHEAD_H + WINDOW_HOURS + longestTripS / 3600 + 2) / 24));
}

export interface Reading {
  checkpoint: Checkpoint;
  etaMs: number;
  conditions: HourConditions | null;
  assessment: Assessment | null;
}

export interface Evaluation {
  journeyIndex: number;
  offset: number;
  departMs: number;
  arriveMs: number;
  readings: Reading[];
  /** km at each risk level, index = level. */
  kmByLevel: [number, number, number, number, number];
  /** km beyond the forecast horizon. */
  unknownKm: number;
  /** Distance-weighted mean level, 0-4. */
  avgLevel: number;
  /** Highest level that matters for this trip (see `significantWorst`). */
  worst: RiskLevel;
  /** 0-100, higher is more margin. Explains the ranking; does not decide it. */
  margin: number;
  /** A break taken part-way to let the weather pass (see `pause.ts`). */
  pause?: Pause;
}

/** Stop on arrival at checkpoint `atIndex` for `durationS`; everything after it shifts later. */
export interface Pause {
  atIndex: number;
  durationS: number;
}

export interface Plan {
  mode: TravelMode;
  loadLbs: number;
  createdMs: number;
  /** Departure option 0 is "now"; option k is the k-th whole hour after now. */
  anchorMs: number;
  journeys: Journey[];
  forecasts: PointForecast[];
  assignment: ForecastAssignment;
  /** Which optional layers loaded; the UI says so when one is missing. */
  coverage: { air: boolean; terrain: boolean };
  maxOffset: number;
  /** "Arrive by": departures that reach the destination later than this don't qualify. */
  deadlineMs: number | null;
  /** evaluations[journey][offset] */
  evaluations: Evaluation[][];
  recommended: { journeyIndex: number; offset: number };
}

export function departureMs(plan: Pick<Plan, 'createdMs' | 'anchorMs'>, offset: number): number {
  return offset === 0 ? plan.createdMs : plan.anchorMs + offset * HOUR;
}

/** The road's own contribution at a checkpoint and moment: gradient, and a low sun dead ahead. */
function roadAt(cp: Checkpoint, ms: number, c: HourConditions, mode: TravelMode): RoadContext {
  const glare = mode.thresholds.glare ? isSunGlare(ms, cp.lat, cp.lng, cp.headingDeg, c.cloudPct) : false;
  const pass = cp.passId ? passStatus(PASS_BY_ID[cp.passId]!, ms) : 'open';
  const closure: RiskLevel = pass === 'closed' ? 4 : pass === 'uncertain' ? 3 : 0;
  return { gradePct: cp.gradePct, glare, closure };
}

function conditionsAt(f: PointForecast, ms: number): HourConditions | null {
  const i = Math.round((ms - f.startMs) / HOUR);
  return i >= 0 && i < f.hours.length ? f.hours[i]! : null;
}

const WEIGHTS = [0, 0.15, 0.45, 0.8, 1];

export function significantWorst(kmByLevel: readonly number[], distanceKm: number): RiskLevel {
  // Any No-go or Severe stretch counts. High and Moderate need a real stretch, not one blip.
  if (kmByLevel[4]! > 0) return 4;
  if (kmByLevel[3]! > 0) return 3;
  const floor = Math.max(0.5, distanceKm * 0.01);
  if (kmByLevel[2]! >= floor) return 2;
  if (kmByLevel[1]! >= floor) return 1;
  return 0;
}

export function marginScore(kmByLevel: readonly number[], knownKm: number): number {
  if (knownKm <= 0) return 0;
  const weighted = kmByLevel.reduce((sum, km, level) => sum + km * WEIGHTS[level]!, 0) / knownKm;
  let score = Math.round(100 * (1 - weighted));
  if (kmByLevel[4]! > 0) score = Math.min(score, 15);
  else if (kmByLevel[3]! > 0) score = Math.min(score, 40);
  else if (kmByLevel[2]! > 0) score = Math.min(score, 70);
  return Math.max(0, score);
}

export function evaluate(
  plan: Pick<Plan, 'mode' | 'loadLbs' | 'createdMs' | 'anchorMs' | 'journeys' | 'forecasts' | 'assignment'>,
  journeyIndex: number,
  offset: number,
  pause?: Pause,
): Evaluation {
  const journey = plan.journeys[journeyIndex]!;
  const departMs = departureMs(plan, offset);
  const delayMs = pause ? pause.durationS * 1000 : 0;
  const kmByLevel: Evaluation['kmByLevel'] = [0, 0, 0, 0, 0];
  let unknownKm = 0;

  const readings = journey.checkpoints.map((checkpoint, i): Reading => {
    const etaMs = departMs + checkpoint.elapsedS * 1000 + (pause && i > pause.atIndex ? delayMs : 0);
    const forecast = plan.forecasts[plan.assignment.index[journeyIndex]![i]!];
    const conditions = forecast ? conditionsAt(forecast, etaMs) : null;
    const assessment = conditions
      ? assessForMode(conditions, plan.mode, plan.loadLbs, roadAt(checkpoint, etaMs, conditions, plan.mode))
      : null;
    if (assessment) kmByLevel[assessment.level] += checkpoint.spanKm;
    else unknownKm += checkpoint.spanKm;
    return { checkpoint, etaMs, conditions, assessment };
  });

  const knownKm = journey.distanceKm - unknownKm;
  const avgLevel = knownKm > 0
    ? kmByLevel.reduce((sum, km, level) => sum + km * level, 0) / knownKm
    : 0;

  return {
    journeyIndex,
    offset,
    departMs,
    arriveMs: departMs + journey.totalS * 1000 + delayMs,
    readings,
    kmByLevel,
    unknownKm,
    avgLevel,
    worst: significantWorst(kmByLevel, journey.distanceKm),
    margin: marginScore(kmByLevel, knownKm),
    ...(pause && { pause }),
  };
}

/** Lexicographic: No-go km, Severe km, High km, mean level (within 0.1 is a tie), trip time, departure. */
export function compareEvaluations(a: Evaluation, b: Evaluation, journeys: Journey[]): number {
  const EPS = 0.05;
  for (const level of [4, 3, 2] as const) {
    const d = a.kmByLevel[level] - b.kmByLevel[level];
    if (Math.abs(d) > EPS) return d;
  }
  if (Math.abs(a.avgLevel - b.avgLevel) > 0.1) return a.avgLevel - b.avgLevel;
  const t = journeys[a.journeyIndex]!.totalS - journeys[b.journeyIndex]!.totalS;
  if (Math.abs(t) > 60) return t;
  return a.offset - b.offset;
}

/** With a deadline, leave this much spare so a slow stretch doesn't make you late. */
export const DEADLINE_SPARE_MS = 15 * 60_000;

/**
 * The earliest departure that reaches the mildest conditions on offer, on the best route at that hour.
 * Waiting has a cost, so a later hour only wins by lowering the worst level met.
 *
 * With a deadline ("arrive by"), only departures that arrive in time count, and among the mildest
 * of those it's the latest one (with some spare): there's no reason to set off earlier than the
 * weather and the deadline need. If nothing arrives in time, the plan falls back to the usual pick
 * and the verdict says the deadline can't be met.
 */
export function recommend(evaluations: Evaluation[][], journeys: Journey[], deadlineMs: number | null = null): { journeyIndex: number; offset: number } {
  const all = evaluations.flat();
  const inTime = deadlineMs === null ? [] : all.filter((e) => e.arriveMs <= deadlineMs);
  if (deadlineMs !== null && inTime.length) {
    const mildest = Math.min(...inTime.map((e) => e.worst));
    const calm = inTime.filter((e) => e.worst === mildest);
    const spare = calm.filter((e) => e.arriveMs <= deadlineMs - DEADLINE_SPARE_MS);
    const pool = spare.length ? spare : calm;
    const latest = Math.max(...pool.map((e) => e.offset));
    const best = pool.filter((e) => e.offset === latest).sort((a, b) => compareEvaluations(a, b, journeys))[0]!;
    return { journeyIndex: best.journeyIndex, offset: best.offset };
  }
  const mildest = Math.min(...all.map((e) => e.worst));
  const candidates = all.filter((e) => e.worst === mildest);
  const earliest = Math.min(...candidates.map((e) => e.offset));
  const best = candidates
    .filter((e) => e.offset === earliest)
    .sort((a, b) => compareEvaluations(a, b, journeys))[0]!;
  const sooner = notWorthTheWait(all, best, journeys);
  return sooner ?? { journeyIndex: best.journeyIndex, offset: best.offset };
}

/**
 * A wait has to be worth it. When the calmest departure is Low but hours away, and an earlier one is
 * only Moderate, sitting at home for longer than the drive itself isn't good advice: six hours'
 * wait for a 50-minute drive in light darkness. Then the soonest Moderate departure is the pick, and
 * the verdict mentions the calmer one. High and worse are always worth waiting out.
 */
export const WAIT_WORTH_DRIVES = 2;
const MIN_WORTH_WAIT_MS = HOUR;

function notWorthTheWait(all: Evaluation[], best: Evaluation, journeys: Journey[]): { journeyIndex: number; offset: number } | null {
  if (best.worst !== 0 || best.offset === 0) return null;
  const firstMs = Math.min(...all.map((e) => e.departMs));
  const waitMs = best.departMs - firstMs;
  const driveMs = journeys[best.journeyIndex]!.totalS * 1000;
  if (waitMs <= Math.max(MIN_WORTH_WAIT_MS, WAIT_WORTH_DRIVES * driveMs)) return null;
  const moderate = all.filter((e) => e.worst === 1 && e.offset < best.offset);
  if (!moderate.length) return null;
  const soonest = Math.min(...moderate.map((e) => e.offset));
  const pick = moderate.filter((e) => e.offset === soonest).sort((a, b) => compareEvaluations(a, b, journeys))[0]!;
  return { journeyIndex: pick.journeyIndex, offset: pick.offset };
}

/** The calmest departure, however long the wait: what the verdict offers when the pick didn't wait for it. */
export function calmestDeparture(plan: Pick<Plan, 'evaluations' | 'journeys'>): Evaluation {
  const all = plan.evaluations.flat();
  const mildest = Math.min(...all.map((e) => e.worst));
  const calm = all.filter((e) => e.worst === mildest);
  const earliest = Math.min(...calm.map((e) => e.offset));
  return calm.filter((e) => e.offset === earliest).sort((a, b) => compareEvaluations(a, b, plan.journeys))[0]!;
}

/** Whether a departure (on its best route) gets there by the deadline. True when there's none. */
export function arrivesInTime(plan: Plan, e: Evaluation): boolean {
  return plan.deadlineMs === null || e.arriveMs <= plan.deadlineMs;
}

export function bestRouteAt(plan: Plan, offset: number): number {
  return plan.evaluations
    .map((row) => row[offset]!)
    .sort((a, b) => compareEvaluations(a, b, plan.journeys))[0]!.journeyIndex;
}

export function buildPlan(input: {
  mode: TravelMode;
  loadLbs: number;
  nowMs: number;
  journeys: Journey[];
  forecasts: PointForecast[];
  assignment: ForecastAssignment;
  coverage?: Plan['coverage'];
  deadlineMs?: number | null;
}): Plan {
  const anchorMs = Math.floor(input.nowMs / HOUR) * HOUR;
  const forecastEnd = Math.min(...input.forecasts.map((f) => f.startMs + f.hours.length * HOUR));
  const longestS = Math.max(...input.journeys.map((j) => j.totalS));
  const room = Math.floor((forecastEnd - anchorMs - longestS * 1000) / HOUR) - 1;
  const maxOffset = Math.max(0, Math.min(WINDOW_HOURS, room));

  const deadlineMs = input.deadlineMs ?? null;
  const base = { ...input, coverage: input.coverage ?? { air: false, terrain: false }, createdMs: input.nowMs, anchorMs, deadlineMs };
  const evaluations = input.journeys.map((_, j) =>
    Array.from({ length: maxOffset + 1 }, (_, k) => evaluate(base, j, k)),
  );
  return { ...base, maxOffset, evaluations, recommended: recommend(evaluations, input.journeys, deadlineMs) };
}

/** Risk at every checkpoint for every hour of the window: the background of the journey chart. */
export function riskField(plan: Plan, journeyIndex: number, hours: number): (RiskLevel | null)[][] {
  const journey = plan.journeys[journeyIndex]!;
  return journey.checkpoints.map((cp, i) => {
    const forecast = plan.forecasts[plan.assignment.index[journeyIndex]![i]!];
    return Array.from({ length: hours }, (_, h) => {
      const ms = plan.anchorMs + h * HOUR;
      const c = forecast ? conditionsAt(forecast, ms) : null;
      return c ? assessForMode(c, plan.mode, plan.loadLbs, roadAt(cp, ms, c, plan.mode)).level : null;
    });
  });
}
