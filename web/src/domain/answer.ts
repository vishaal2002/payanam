/**
 * The answer for the departure you're looking at. `verdictFor` speaks for the recommended departure;
 * these speak for whichever one is selected, so scrubbing to a rough hour stops saying "Clear to drive
 * now". They reuse the verdict's words, and every clause comes from a number in the evaluation.
 */
import { clockAt, clockLater, clockParts, distance, duration, type UnitSystem } from '../lib/format';
import type { Journey } from './journey';
import type { RiskLevel } from './modes';
import { PASS_BY_ID } from './passes';
import { bestBreak, type PauseAdvice } from './pause';
import { readingBounds } from './playhead';
import { FACTOR_LABEL, into, levelWord, verdictFor, worstStretch, type Verdict, type VerdictTone } from './verdict';
import { arrivesInTime, compareEvaluations, type Evaluation, type Plan } from './window';

export interface SelectedVerdict extends Verdict {
  /** "Leave 6:30 AM · arrive 10:07 AM · fog until km 40": one line for mono type. */
  boardLine: string;
  /** The selected departure isn't the recommended one. */
  offBest: boolean;
}

const KM_MI = 0.621371;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "km 40", or "mile 25" in imperial: a mark on the road, short enough for the board line. */
export function roadMark(km: number, units: UnitSystem): string {
  return units === 'imperial' ? `mile ${Math.round(km * KM_MI)}` : `km ${Math.round(km)}`;
}

/** "now", "at 2:30 PM", "tomorrow at 6:30 AM", "on Sat at 6:30 AM". */
function leaving(e: Pick<Evaluation, 'offset' | 'departMs'>, nowMs: number): string {
  if (e.offset === 0) return 'now';
  const { time, day } = clockParts(e.departMs, nowMs);
  if (day === 'Today') return `at ${time}`;
  return day === 'Tomorrow' ? `tomorrow at ${time}` : `on ${day} at ${time}`;
}

/** "6:30 AM", "tomorrow 6:30 AM", "Sat 6:30 AM"; the day left out when it matches `sameDayAs`. */
function boardTime(ms: number, nowMs: number, sameDayAs?: number): string {
  const { time, day } = clockParts(ms, nowMs);
  if (day === 'Today' || (sameDayAs !== undefined && clockParts(sameDayAs, nowMs).day === day)) return time;
  return day === 'Tomorrow' ? `tomorrow ${time}` : `${day} ${time}`;
}

/** A route by its name, with the spaced dashes in mapped road names read out ("Katraj to Dehu Road"). */
export function routeName(j: Pick<Journey, 'summary' | 'engineRank'>): string {
  const name = j.summary.replace(/\s+[-–—]\s+/g, ' to ').trim();
  return name ? `the route via ${name}` : `route ${String.fromCharCode(65 + j.engineRank)}`;
}

export interface WorstRun {
  /** In words, e.g. "heavy rain" or "wind on your load". */
  factor: string;
  level: RiskLevel;
  fromKm: number;
  toKm: number;
  /** When you enter and leave the stretch at this departure. */
  startMs: number;
  endMs: number;
}

/**
 * The first unbroken stretch at the evaluation's worst level: where it starts and where it ends.
 * Null when the worst is low (or nothing could be read).
 */
export function worstRun(e: Evaluation): WorstRun | null {
  if (e.worst === 0) return null;
  const bounds = readingBounds(e.readings);
  const at = (i: number) => (e.readings[i]?.assessment?.level ?? -1) >= e.worst;
  const first = e.readings.findIndex((_, i) => at(i));
  if (first < 0) return null;
  let last = first;
  while (at(last + 1)) last++;
  const byFactor = new Map<string, number>();
  for (let i = first; i <= last; i++) {
    const a = e.readings[i]!.assessment!;
    if (a.level < e.worst || !a.factor) continue;
    const label = a.loadRule ? 'wind on your load' : FACTOR_LABEL[a.factor];
    byFactor.set(label, (byFactor.get(label) ?? 0) + e.readings[i]!.checkpoint.spanKm);
  }
  const top = [...byFactor].sort((a, b) => b[1] - a[1])[0];
  if (!top) return null;
  return {
    factor: top[0],
    level: e.worst,
    fromKm: bounds[first]!.fromKm,
    toKm: bounds[last]!.toKm,
    startMs: e.readings[first]!.etaMs,
    endMs: e.readings[last]!.etaMs,
  };
}

/** "Leave 6:30 AM · arrive 10:07 AM · fog until km 40". The interpunct, never a dash. */
export function boardLine(plan: Plan, e: Evaluation, units: UnitSystem): string {
  const now = plan.createdMs;
  const total = plan.journeys[e.journeyIndex]!.distanceKm;
  const parts = [
    e.offset === 0 ? 'Leave now' : `Leave ${boardTime(e.departMs, now)}`,
    `arrive ${boardTime(e.arriveMs, now, e.departMs)}`,
  ];
  if (e.pause) {
    parts.push(`break ${duration(e.pause.durationS)} at ${roadMark(e.readings[e.pause.atIndex]!.checkpoint.km, units)}`);
  }
  const run = worstRun(e);
  if (run) {
    const fromStart = run.fromKm < 1;
    const toEnd = run.toKm > total - 1;
    if (fromStart && toEnd) parts.push(`${run.factor} the whole way`);
    else if (fromStart) parts.push(`${run.factor} until ${roadMark(run.toKm, units)}`);
    else if (toEnd) parts.push(`${run.factor} from ${roadMark(run.fromKm, units)}`);
    else parts.push(`${run.factor} from ${roadMark(run.fromKm, units)} to ${Math.round(units === 'imperial' ? run.toKm * KM_MI : run.toKm)}`);
  } else if (e.worst === 0 && e.unknownKm <= 0.5) {
    parts.push('low the whole way');
  } else if (e.worst === 0 && e.unknownKm < total) {
    // Calm where it was read; the rest has no forecast, and must not read as calm.
    parts.push(`low where forecast, ${distance(e.unknownKm, units)} unknown`);
  }
  return parts.join(' · ');
}

/** What this departure meets on the road, in the verdict's own words. */
function roadSentence(plan: Plan, e: Evaluation, units: UnitSystem): string {
  const s = worstStretch(e);
  const road = s
    ? `Expect ${distance(s.km, units)} of ${levelWord(e.worst)} ${s.factor} ${into(s.first.checkpoint.km, units, 'from ')}, around ${clockLater(s.first.etaMs, plan.createdMs)}.`
    : 'Low risk the whole way at the times you’ll be there.';
  return e.unknownKm > 0.5 ? `${road} ${cap(distance(e.unknownKm, units))} of it has no forecast yet.` : road;
}

/** How the selected departure compares with the recommended one. */
function againstBest(plan: Plan, e: Evaluation, rec: Evaluation): string {
  const now = plan.createdMs;
  if (rec.worst < e.worst) {
    const how = rec.offset === e.offset
      ? `Taking ${routeName(plan.journeys[rec.journeyIndex]!)}`
      : `Leaving ${leaving(rec, now)}`;
    return ` ${how} brings the worst down to ${levelWord(rec.worst)}.`;
  }
  if (rec.worst === e.worst) {
    const sooner = e.arriveMs - rec.arriveMs;
    return sooner >= 5 * 60_000 ? ` Leaving ${leaving(rec, now)} is just as calm and gets you there ${duration(sooner / 1000)} sooner.` : '';
  }
  // Calmer than the pick: the pick didn't wait for it because the wait would outlast the trip.
  const wait = duration((e.departMs - now) / 1000);
  const trip = duration(plan.journeys[e.journeyIndex]!.totalS);
  return ` It’s calmer than the suggested time, after a ${wait} wait for a ${trip} trip.`;
}

const TONE_AT: Record<RiskLevel, VerdictTone> = { 0: 'go', 1: 'care', 2: 'care', 3: 'hold', 4: 'hold' };

/**
 * The verdict for the selected departure. On the recommended departure it is `verdictFor` itself;
 * anywhere else the tone, headline and sentence describe the selected hour, and say what the
 * recommended one would change.
 */
export function verdictAt(plan: Plan, e: Evaluation, units: UnitSystem): SelectedVerdict {
  const { journeyIndex, offset } = plan.recommended;
  const rec = plan.evaluations[journeyIndex]![offset]!;
  const offBest = e.journeyIndex !== journeyIndex || e.offset !== offset;
  const line = boardLine(plan, e, units);
  if (!offBest) return { ...verdictFor(plan, units), boardLine: line, offBest };

  const now = plan.createdMs;
  const verb = plan.mode.verb;
  const when = leaving(e, now);
  const road = roadSentence(plan, e, units);

  if (plan.deadlineMs !== null && !arrivesInTime(plan, e)) {
    const by = clockLater(plan.deadlineMs, now);
    return {
      tone: 'hold',
      headline: `Too late for ${by}`,
      detail: `Leaving ${when}, you’d arrive about ${clockLater(e.arriveMs, now)}, after ${by}. ${road}`,
      boardLine: line,
      offBest,
    };
  }

  const shut = e.worst === 4 ? e.readings.find((r) => r.assessment?.levels.closure === 4 && r.checkpoint.passId) : undefined;
  if (shut) {
    const pass = PASS_BY_ID[shut.checkpoint.passId!]!;
    return {
      tone: 'hold',
      headline: 'Hold off',
      detail: `Leaving ${when}, this route crosses ${pass.name}, which is ${pass.season}.${againstBest(plan, e, rec)}`,
      boardLine: line,
      offBest,
    };
  }

  const headline = [
    `Clear to ${verb} ${when}`,
    `Fine to ${verb} ${when}, with care`,
    'Not your best window',
    'Hold off',
    'Hold off',
  ][e.worst]!;
  return { tone: TONE_AT[e.worst], headline, detail: `${road}${againstBest(plan, e, rec)}`, boardLine: line, offBest };
}

export interface WayOut {
  /** Leave at another hour, take another route at this hour, or break on the way. */
  kind: 'depart' | 'route' | 'break';
  /** "Leave at 3:30 PM instead: the worst drops to moderate." */
  sentence: string;
  /** The departure and route to select to see the fix. */
  offset: number;
  journeyIndex: number;
  /** The fixed trip as evaluated (for a break, with its `pause`). */
  evaluation: Evaluation;
  /** Where the break is taken, km (breaks only). */
  atKm?: number;
}

/** Moderate is a fine answer to a hold; high is still better than severe. */
const FIX_BAND: Record<RiskLevel, number> = { 0: 0, 1: 0, 2: 1, 3: 2, 4: 2 };
const KIND_ORDER: Record<WayOut['kind'], number> = { route: 0, break: 1, depart: 2 };

/**
 * For a departure that's a hold (severe or worse), the nearest way out: another hour in the window,
 * another route at this hour, or a break on the way (`bestBreak`). The fix has to lower the worst
 * level and still meet an "arrive by". Among fixes, the calmest band wins (moderate or better, then
 * high), then the one that moves your arrival least. Null when nothing in the window helps.
 */
export function wayOut(plan: Plan, e: Evaluation, units: UnitSystem): WayOut | null {
  if (e.worst < 3) return null;
  const now = plan.createdMs;
  const drops = (f: Evaluation) => `the worst drops to ${levelWord(f.worst)}`;
  const fixes = (f: Evaluation) => f.worst < e.worst && arrivesInTime(plan, f);
  const options: WayOut[] = [];

  for (const row of plan.evaluations) {
    const f = row[e.offset];
    if (f && f.journeyIndex !== e.journeyIndex && fixes(f)) {
      options.push({ kind: 'route', sentence: `Take ${routeName(plan.journeys[f.journeyIndex]!)} instead: ${drops(f)}.`, offset: f.offset, journeyIndex: f.journeyIndex, evaluation: f });
    }
  }

  for (let offset = 0; offset <= plan.maxOffset; offset++) {
    if (offset === e.offset) continue;
    const f = plan.evaluations.map((row) => row[offset]!).filter(fixes).sort((a, b) => compareEvaluations(a, b, plan.journeys))[0];
    if (!f) continue;
    const via = f.journeyIndex === e.journeyIndex ? '' : ` on ${routeName(plan.journeys[f.journeyIndex]!)}`;
    options.push({ kind: 'depart', sentence: `Leave ${leaving(f, now)}${via} instead: ${drops(f)}.`, offset, journeyIndex: f.journeyIndex, evaluation: f });
  }

  // A break is searched from the departure as evaluated straight through, not from one already paused.
  const paused = e.pause ? null : bestBreak(plan, e.journeyIndex, e.offset);
  if (paused?.pause && fixes(paused)) {
    const atKm = paused.readings[paused.pause.atIndex]!.checkpoint.km;
    options.push({
      kind: 'break',
      sentence: `Take a ${duration(paused.pause.durationS)} break near the ${distance(atKm, units)} mark: ${drops(paused)}.`,
      offset: e.offset,
      journeyIndex: e.journeyIndex,
      evaluation: paused,
      atKm,
    });
  }

  const shift = (o: WayOut) => Math.abs(o.evaluation.arriveMs - e.arriveMs);
  return options.sort((a, b) =>
    FIX_BAND[a.evaluation.worst] - FIX_BAND[b.evaluation.worst] || shift(a) - shift(b) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind],
  )[0] ?? null;
}

/**
 * The worth-it break in one line: "Leave now. Spend 1h 30m at Karla Caves (58 km in, 1.2 km off the
 * road, hours not listed). The worst you’d meet drops from high to low, and you arrive at 4:10 PM, 40m
 * sooner than waiting at home." The break's length is the weather's, never a visit time.
 */
export function pauseLine(advice: PauseAdvice, plan: Plan, units: UnitSystem): string {
  const { base, paused, at, stop, place, startMs, endMs, waitAtHome } = advice;
  const now = plan.createdMs;
  const leave = base.offset === 0 ? 'Leave now.' : `Leave ${leaving(base, now)}.`;
  const length = duration((endMs - startMs) / 1000);
  let where: string;
  if (place) {
    const off = place.offKm < 0.8 ? 'by the road' : `${distance(place.offKm, units)} off the road`;
    where = `Spend ${length} at ${place.title} (${into(place.km, units)}, ${off}, hours not listed).`;
  } else if (stop) {
    where = `Take a ${length} break at ${stop.name || 'a mapped stop'} (${into(stop.km, units)}).`;
  } else {
    where = `Take a ${length} break near the ${distance(at.km, units)} mark${at.road ? ` on ${at.road}` : ''}.`;
  }
  const saving = waitAtHome ? `, ${duration((waitAtHome.arriveMs - paused.arriveMs) / 1000)} sooner than waiting at home` : '';
  return `${leave} ${where} The worst you’d meet drops from ${levelWord(base.worst)} to ${levelWord(paused.worst)}, and you arrive ${clockAt(paused.arriveMs, now)}${saving}.`;
}
