import { clockAt, clockLater, distance, duration, type UnitSystem } from '../lib/format';
import { RISK_LEVELS, type RiskLevel } from './modes';
import { PASS_BY_ID } from './passes';
import type { Factor } from './risk';
import { bestRouteAt, calmestDeparture, recommend, type Evaluation, type Plan, type Reading } from './window';

export type VerdictTone = 'go' | 'care' | 'wait' | 'hold';

export interface Verdict {
  tone: VerdictTone;
  headline: string;
  detail: string;
}

export const FACTOR_LABEL: Record<Factor, string> = {
  closure: 'snowbound pass',
  wind: 'strong wind',
  rain: 'heavy rain',
  snow: 'snowfall',
  thunder: 'thunderstorms',
  visibility: 'poor visibility',
  ghat: 'wet hill roads',
  air: 'polluted air',
  heat: 'heat stress',
  cold: 'freezing temperatures',
  dark: 'darkness',
  glare: 'sun in your eyes',
};

/** The condition that covers the most distance at the evaluation's worst level, and where it starts. */
export function worstStretch(e: Evaluation): { factor: string; first: Reading; km: number } | null {
  const at = e.readings.filter((r) => r.assessment && r.assessment.level === e.worst && e.worst > 0);
  if (!at.length) return null;
  const byFactor = new Map<string, number>();
  for (const r of at) {
    const a = r.assessment!;
    const label = a.loadRule ? 'wind on your load' : FACTOR_LABEL[a.factor!];
    byFactor.set(label, (byFactor.get(label) ?? 0) + r.checkpoint.spanKm);
  }
  const [factor] = [...byFactor].sort((a, b) => b[1] - a[1])[0]!;
  return { factor, first: at[0]!, km: at.reduce((s, r) => s + r.checkpoint.spanKm, 0) };
}

export const levelWord = (l: RiskLevel) => RISK_LEVELS[l].toLowerCase();

/**
 * When the pick didn't wait for a calmer departure because the wait would outlast the trip, say so,
 * so the choice is the traveller's: "Leaving at 6:30 makes it low, but that's a 6h 25m wait for a
 * 50m trip."
 */
function calmerLater(plan: Plan, rec: Evaluation): string {
  const calm = calmestDeparture(plan);
  if (calm.worst >= rec.worst || calm.offset <= rec.offset) return '';
  const wait = duration((calm.departMs - plan.createdMs) / 1000);
  const trip = duration(plan.journeys[rec.journeyIndex]!.totalS);
  return ` Leaving ${clockAt(calm.departMs, plan.createdMs)} makes it ${levelWord(calm.worst)}, but that’s a ${wait} wait for a ${trip} trip.`;
}

/** "18 km in", or "from the start" when it begins at the door. */
export const into = (km: number, units: UnitSystem, lead = '') => (km < 1 ? 'from the start' : `${lead}${distance(km, units)} in`);

export function verdictFor(plan: Plan, units: UnitSystem): Verdict {
  const { journeyIndex, offset } = plan.recommended;
  const rec = plan.evaluations[journeyIndex]![offset]!;
  const now = plan.evaluations[bestRouteAt(plan, 0)]![0]!;
  const verb = plan.mode.verb;
  const window = plan.maxOffset;

  if (rec.worst === 4) {
    // A pass shut for the season isn't weather to wait out: say which pass, and when it usually opens.
    const shut = rec.readings.find((r) => r.assessment?.levels.closure === 4 && r.checkpoint.passId);
    if (shut) {
      const pass = PASS_BY_ID[shut.checkpoint.passId!]!;
      return {
        tone: 'hold',
        headline: 'Hold off',
        detail: `Every route crosses ${pass.name}, which is ${pass.season}. Waiting hours won't help; check BRO for the opening date or plan another way.`,
      };
    }
    if (plan.deadlineMs !== null) return deadlineVerdict(plan, rec, units);
    const s = worstStretch(rec);
    return {
      tone: 'hold',
      headline: 'Hold off',
      detail: `Every route and every departure in the next ${window} h meets no-go conditions${
        s ? `, mainly ${s.factor}` : ''
      }. Check back later; the forecast updates hourly.`,
    };
  }

  if (plan.deadlineMs !== null) return deadlineVerdict(plan, rec, units);

  if (offset === 0) {
    if (rec.worst === 0) {
      return { tone: 'go', headline: `Clear to ${verb} now`, detail: 'Low risk the whole way at the times you’ll be there.' };
    }
    const s = worstStretch(rec)!;
    return {
      tone: 'care',
      headline: rec.worst === 1 ? `Fine to ${verb} now, with care` : 'Now is your best window',
      detail: `Expect ${distance(s.km, units)} of ${levelWord(rec.worst)} ${s.factor} ${into(
        s.first.checkpoint.km,
        units,
        'from ',
      )}, around ${clockLater(s.first.etaMs, plan.createdMs)}.${
        rec.worst >= 2 ? ` Waiting up to ${window} h doesn’t improve on this.` : calmerLater(plan, rec)
      }`,
    };
  }

  const s = worstStretch(now);
  const wait = duration((rec.departMs - plan.createdMs) / 1000);
  return {
    tone: 'wait',
    headline: `Leave ${clockAt(rec.departMs, plan.createdMs)}`,
    detail: `${
      s
        ? `Leaving now meets ${levelWord(now.worst)} ${s.factor} ${into(s.first.checkpoint.km, units)}. Waiting ${wait} brings the worst down to ${levelWord(rec.worst)}.`
        : `Waiting ${wait} brings the worst down to ${levelWord(rec.worst)}.`
    }${calmerLater(plan, rec)}`,
  };
}

/** "Arrive by": when to leave so the deadline holds, what the road is like then, and what it costs. */
function deadlineVerdict(plan: Plan, rec: Evaluation, units: UnitSystem): Verdict {
  const deadline = plan.deadlineMs!;
  const now = plan.createdMs;
  const by = clockLater(deadline, now);
  const s = worstStretch(rec);
  const road = s
    ? ` Expect ${distance(s.km, units)} of ${levelWord(rec.worst)} ${s.factor} ${into(s.first.checkpoint.km, units, 'from ')}, around ${clockLater(s.first.etaMs, now)}.`
    : ' Low risk the whole way at the times you’ll be there.';

  if (rec.arriveMs > deadline) {
    const soonest = Math.min(...plan.evaluations.map((row) => row[0]!.arriveMs));
    return {
      tone: 'hold',
      headline: `You can’t make ${by}`,
      detail: `Leaving now, the soonest you’d arrive is about ${clockLater(soonest, now)}.${road}`,
    };
  }

  const spare = duration((deadline - rec.arriveMs) / 1000);
  // The pick with no deadline: is the deadline what's keeping you in worse weather?
  const open = recommend(plan.evaluations, plan.journeys);
  const free = plan.evaluations[open.journeyIndex]![open.offset]!;
  const calmerLater = free.worst < rec.worst && free.arriveMs > deadline
    ? ` A calmer window opens ${clockAt(free.departMs, now)}, but it gets in after ${by}.`
    : '';
  if (rec.worst === 4) {
    return {
      tone: 'hold',
      headline: `No safe way to make ${by}`,
      detail: `Every departure that gets there by ${by} meets no-go conditions${s ? `, mainly ${s.factor}` : ''}.${calmerLater}`,
    };
  }
  let tone: VerdictTone = 'care';
  if (rec.offset > 0) tone = 'wait';
  else if (rec.worst === 0) tone = 'go';
  return {
    tone,
    headline: rec.offset === 0 ? `Leave now to arrive by ${by}` : `Leave by ${clockLater(rec.departMs, now)}`,
    detail: `You’d arrive about ${clockLater(rec.arriveMs, now)}, ${spare} before ${by}.${road}${calmerLater}`,
  };
}
