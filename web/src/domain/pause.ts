/**
 * Wait it out on the way. Weather moves, so the hour you leave isn't the only lever: you can leave
 * now and stop for a while before the bad stretch, letting a storm cell or a band of fog pass, and
 * still arrive sooner than if you'd waited at home.
 *
 * For a chosen departure, every place you could pull over is tried with every break length, the
 * road after it read at the later hours. A break is only offered when it lowers the worst level
 * you'd meet, and only when it gets you there sooner than the earliest equally calm later departure.
 * Where a place from the story lies close to the road in that stretch, the break moves there, so the
 * wait is somewhere worth seeing; failing that, to an open stop just before the point.
 */
import type { PlaceOnRoute } from './story';
import type { TimedStop } from './supply';
import type { Checkpoint } from './journey';
import type { RiskLevel } from './modes';
import { evaluate, type Evaluation, type Plan } from './window';

/** Break lengths tried, hours. Longer than four and you'd rather have waited at home. */
export const BREAK_HOURS = [0.5, 1, 1.5, 2, 3, 4] as const;
/** Don't pull over within this of either end of the trip, km. */
const END_MARGIN_KM = 5;
/** A break this soon after setting off is really a later departure, which the window already covers. */
const MIN_DRIVEN_S = 20 * 60;
/** A break worth offering arrives at least this much sooner than waiting at home. */
const MIN_SAVING_MS = 15 * 60_000;
/** How far before the ideal point a stop may be to host the break, km (after it, you've driven on). */
const STOP_BEFORE_KM = 15;
const STOP_AFTER_KM = 2;
/** A story place can host the break this far before the ideal point, km: further back, it's a different plan. */
const PLACE_BEFORE_KM = 30;
/** ...and only when it's this close to the road, km, so the detour doesn't eat the break. */
export const PLACE_MAX_OFF_KM = 3;

export interface PauseAdvice {
  /** The departure as chosen, driven straight through. */
  base: Evaluation;
  /** The same departure with the break. */
  paused: Evaluation;
  at: Checkpoint;
  /** An open stop to take the break at, if one is mapped near the point (null when a place hosts it). */
  stop: TimedStop | null;
  /**
   * A place from the story to spend the break at, when one near the road fits the window. Places
   * carry no opening hours, and the break's length still comes from the weather, never a visit time.
   */
  place?: PlaceOnRoute;
  startMs: number;
  endMs: number;
  /** The earliest later departure that's as calm, which the break beats; null if there's none. */
  waitAtHome: Evaluation | null;
}

/**
 * Lower is better: worst level, then the km at the high levels, then mean level, then the shorter
 * break, then the later stop (keep moving while it's calm, and stop close to the weather you're
 * waiting out).
 */
function rank(a: Evaluation, b: Evaluation): number {
  if (a.worst !== b.worst) return a.worst - b.worst;
  for (const level of [4, 3, 2] as const) {
    const d = a.kmByLevel[level] - b.kmByLevel[level];
    if (Math.abs(d) > 0.05) return d;
  }
  if (Math.abs(a.avgLevel - b.avgLevel) > 0.05) return a.avgLevel - b.avgLevel;
  const d = (a.pause?.durationS ?? 0) - (b.pause?.durationS ?? 0);
  if (d !== 0) return d;
  return (b.pause?.atIndex ?? 0) - (a.pause?.atIndex ?? 0);
}

/** The best break for this departure, or null when none lowers the worst level. */
export function bestBreak(plan: Plan, journeyIndex: number, offset: number): Evaluation | null {
  const base = plan.evaluations[journeyIndex]?.[offset];
  if (!base || base.worst === 0) return null;
  const journey = plan.journeys[journeyIndex]!;
  const cps = journey.checkpoints;
  let best: Evaluation | null = null;
  let before: RiskLevel = 0;
  for (let i = 0; i < cps.length - 1; i++) {
    // The road up to the stop is driven at the original hours: once it already holds the worst,
    // no break further on can lower it.
    const level = base.readings[i]?.assessment?.level ?? 0;
    if (level > before) before = level;
    if (before >= base.worst) break;
    const cp = cps[i]!;
    if (cp.km < END_MARGIN_KM || cp.elapsedS < MIN_DRIVEN_S || journey.distanceKm - cp.km < END_MARGIN_KM) continue;
    for (const h of BREAK_HOURS) {
      const e = evaluate(plan, journeyIndex, offset, { atIndex: i, durationS: h * 3600 });
      if (e.unknownKm > base.unknownKm + 0.01) continue;
      if (!best || rank(e, best) < 0) best = e;
    }
  }
  return best && best.worst < base.worst ? best : null;
}

const isFood = (s: TimedStop) => s.kind === 'food';

/** A mapped stop just before the break point, open when you get there; food for longer breaks. */
function stopNear(stops: readonly TimedStop[], km: number, durationS: number): TimedStop | null {
  const near = stops.filter((s) => s.km >= km - STOP_BEFORE_KM && s.km <= km + STOP_AFTER_KM && s.open !== false && s.kind !== 'hospital');
  if (!near.length) return null;
  const score = (s: TimedStop) => Math.abs(s.km - km) + (s.open ? 0 : 6) + (durationS >= 3600 && !isFood(s) ? 4 : 0) + (s.kind === 'toilets' ? 8 : 0);
  return [...near].sort((a, b) => score(a) - score(b))[0]!;
}

function nearestIndex(cps: readonly Checkpoint[], km: number): number {
  let best = 0;
  for (let i = 1; i < cps.length; i++) if (Math.abs(cps[i]!.km - km) < Math.abs(cps[best]!.km - km)) best = i;
  return best;
}

/** The earliest later departure that's as calm as the break, which the break has to beat. */
function homeFor(plan: Plan, offset: number, paused: Evaluation): Evaluation | null {
  return plan.evaluations
    .flat()
    .filter((e) => e.offset > offset && e.worst <= paused.worst)
    .sort((a, b) => a.arriveMs - b.arriveMs)[0] ?? null;
}

const beatsHome = (paused: Evaluation, home: Evaluation | null) => !home || paused.arriveMs <= home.arriveMs - MIN_SAVING_MS;

/** Places worth the stop come first; a town or an unlabelled article only when nothing else fits. */
const PLACE_RANK: Record<PlaceOnRoute['kind'], number> = { heritage: 0, nature: 0, water: 0, town: 1, other: 2 };

/**
 * The break at a place from the story: near the road, in the stretch before the ideal point, and
 * still clearing the weather (a step longer if it has to be). The shortest such break wins, then the
 * place closest to the point and to the road.
 */
function breakAtPlace(plan: Plan, journeyIndex: number, offset: number, ideal: Evaluation, places: readonly PlaceOnRoute[]): { place: PlaceOnRoute; paused: Evaluation } | null {
  const journey = plan.journeys[journeyIndex]!;
  const base = plan.evaluations[journeyIndex]![offset]!;
  const cps = journey.checkpoints;
  const idealKm = cps[ideal.pause!.atIndex]!.km;
  let best: { place: PlaceOnRoute; paused: Evaluation; score: number } | null = null;
  for (const place of places) {
    if (place.offKm > PLACE_MAX_OFF_KM || place.km < idealKm - PLACE_BEFORE_KM || place.km > idealKm + STOP_AFTER_KM) continue;
    const atIndex = nearestIndex(cps, place.km);
    const cp = cps[atIndex]!;
    if (cp.km < END_MARGIN_KM || cp.elapsedS < MIN_DRIVEN_S || journey.distanceKm - cp.km < END_MARGIN_KM) continue;
    const paused = BREAK_HOURS.filter((h) => h * 3600 >= ideal.pause!.durationS)
      .map((h) => evaluate(plan, journeyIndex, offset, { atIndex, durationS: h * 3600 }))
      .find((e) => e.worst <= ideal.worst && e.unknownKm <= base.unknownKm + 0.01);
    if (!paused || !beatsHome(paused, homeFor(plan, offset, paused))) continue;
    const score = paused.pause!.durationS * 10 + Math.abs(place.km - idealKm) + place.offKm + PLACE_RANK[place.kind] * 5;
    if (!best || score < best.score) best = { place, paused, score };
  }
  return best && { place: best.place, paused: best.paused };
}

/**
 * Whether to suggest a break for this departure, where, and what it gains over waiting at home.
 * `places` are the story's places on this route; with none, the break goes to a stop or the bare point.
 */
export function pauseAdvice(
  plan: Plan,
  journeyIndex: number,
  offset: number,
  stops: readonly TimedStop[] = [],
  places: readonly PlaceOnRoute[] = [],
): PauseAdvice | null {
  const base = plan.evaluations[journeyIndex]?.[offset];
  let paused = bestBreak(plan, journeyIndex, offset);
  if (!base || !paused?.pause) return null;
  const cps = plan.journeys[journeyIndex]!.checkpoints;

  const atPlace = breakAtPlace(plan, journeyIndex, offset, paused, places);
  if (atPlace) paused = atPlace.paused;

  // Move the break to a real stop if one sits just before the point. Stopping earlier means setting
  // off earlier too, so the break there may need to be a step longer to still clear the weather.
  let stop = atPlace ? null : stopNear(stops, cps[paused.pause!.atIndex]!.km, paused.pause!.durationS);
  if (stop) {
    const atIndex = nearestIndex(cps, stop.km);
    const ideal = paused;
    const atStop = BREAK_HOURS.filter((h) => h * 3600 >= ideal.pause!.durationS)
      .map((h) => evaluate(plan, journeyIndex, offset, { atIndex, durationS: h * 3600 }))
      .find((e) => e.worst <= ideal.worst && e.unknownKm <= base.unknownKm + 0.01);
    if (atStop) paused = atStop;
    else stop = null;
  }
  const pause = paused.pause!;

  const waitAtHome = homeFor(plan, offset, paused);
  if (!beatsHome(paused, waitAtHome)) return null;

  const startMs = paused.readings[pause.atIndex]!.etaMs;
  return {
    base,
    paused,
    at: cps[pause.atIndex]!,
    stop,
    startMs,
    endMs: startMs + pause.durationS * 1000,
    waitAtHome,
    ...(atPlace && { place: atPlace.place }),
  };
}
