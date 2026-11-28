/** Departure-row helpers shared by the strip, the dock and the time thumb. */
import type { Evaluation, Plan } from '../../domain/window';
import { clockParts } from '../../lib/format';
import { calmRuns, type CalmRun } from '../../lib/timeAxis';

/** Text in a risk colour: the ink token that reads at 4.5:1. */
export const riskInk = (level: number | null) => (level === null ? 'var(--ink-3)' : `var(--risk-${level}-ink)`);

export const arrivesLate = (plan: Plan, e: Evaluation) => plan.deadlineMs !== null && e.arriveMs > plan.deadlineMs;

/**
 * A calm run's label: "Best 5:00 AM to 9:00 AM", or "Calm" for the others; one departure reads
 * "Best at 5:00 AM". Times only: the axis under the strip already names the day, and short labels
 * leave room for more of them.
 */
export function runLabel(plan: Plan, row: readonly Evaluation[], run: CalmRun): string {
  const head = run.best ? 'Best' : 'Calm';
  const time = (o: number) => clockParts(row[o]!.departMs, plan.createdMs).time;
  if (run.from === run.to) return run.from === 0 ? `${head} now` : `${head} at ${time(run.from)}`;
  return `${head} ${run.from === 0 ? 'now' : time(run.from)} to ${time(run.to)}`;
}

/** The departures in a row as calm runs (late arrivals and missing forecast never count as calm). */
export function rowRuns(plan: Plan, journeyIndex: number): CalmRun[] {
  const row = plan.evaluations[journeyIndex]!;
  const rec = plan.recommended.journeyIndex === journeyIndex ? plan.recommended.offset : null;
  return calmRuns(
    row.map((e) => ({ offset: e.offset, worst: e.worst, late: arrivesLate(plan, e), unknownKm: e.unknownKm })),
    rec,
  );
}
