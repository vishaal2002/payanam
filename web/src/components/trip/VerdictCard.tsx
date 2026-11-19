import { ArrowCounterClockwiseIcon, CheckCircleIcon, ClockIcon, HandPalmIcon, WarningIcon, type Icon } from '@phosphor-icons/react';
import { motion, useReducedMotion } from 'motion/react';
import { lensLevel } from '../../domain/lenses';
import { RISK_LEVELS } from '../../domain/modes';
import type { Verdict } from '../../domain/verdict';
import type { Evaluation, Plan } from '../../domain/window';
import { clockHero, clockParts, duration } from '../../lib/format';
import { riskVar } from '../../lib/riskStyle';
import { MarginGauge } from '../ui/MarginGauge';
import { KineticWords } from '../ui/motion';
import type { ReactNode } from 'react';
import { CalendarButton } from './CalendarButton';

interface VerdictCardProps {
  plan: Plan;
  verdict: Verdict;
  selected: Evaluation;
  isRecommended: boolean;
  onReset: () => void;
  /** Where the trip ends, for the calendar reminder. */
  destination: string;
  /** More things to do with this departure, beside the reminder (open in a map app, the journey card). */
  actions?: ReactNode;
}

const TONE: Record<Verdict['tone'], { label: string; icon: Icon }> = {
  go: { label: 'Go', icon: CheckCircleIcon },
  care: { label: 'Go with care', icon: WarningIcon },
  wait: { label: 'Wait', icon: ClockIcon },
  hold: { label: 'Hold', icon: HandPalmIcon },
};

/**
 * The answer, first and largest. Under it, the journey ribbon: the departure you're looking at,
 * drawn as one line from leave to arrive, coloured by what you'd meet on each stretch.
 */
export function VerdictCard({ plan, verdict, selected, isRecommended, onReset, destination, actions }: Readonly<VerdictCardProps>) {
  const tone = `var(--tone-${verdict.tone})`;
  const { label, icon: ToneIcon } = TONE[verdict.tone];
  // "Wait" verdicts lead with the time itself: it's the answer, so it gets the hero type.
  const rec = plan.evaluations[plan.recommended.journeyIndex]![plan.recommended.offset]!;
  const hero = verdict.tone === 'wait' ? clockHero(rec.departMs) : null;
  const recDay = clockParts(rec.departMs, plan.createdMs).day;
  const dayWords: Record<string, string> = { Today: 'today', Tomorrow: 'tomorrow' };
  const whenDay = dayWords[recDay] ?? `on ${recDay}`;
  const waitFor = duration((rec.departMs - plan.createdMs) / 1000);
  // Said together, so the wait can't be read as the trip: "6h 25m from now, then a 50m trip".
  const tripFor = duration(plan.journeys[rec.journeyIndex]!.totalS);
  const leave = clockParts(selected.departMs, plan.createdMs);

  return (
    <section aria-live="polite" className="tile relative isolate overflow-hidden rounded-[22px] p-5">
      {/* The verdict's colour as light falling on the card, over a corner of pulli. */}
      <div className="pointer-events-none absolute -right-20 -top-24 -z-10 size-72 rounded-full opacity-25 blur-3xl" style={{ background: tone }} aria-hidden />
      <div className="pulli pointer-events-none absolute right-0 top-0 -z-10 h-40 w-48 opacity-60 [mask-image:radial-gradient(circle_at_top_right,black,transparent_70%)]" aria-hidden />

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ color: tone }}>
            <ToneIcon size={15} weight="fill" aria-hidden />
            {label}
          </span>
          {hero ? (
            <h2 className="mt-3 text-ink" aria-label={verdict.headline}>
              <span className="block text-[13px] font-medium text-ink-2" aria-hidden>
                Leave {whenDay} at
              </span>
              <span className="display mt-1 flex items-baseline gap-1.5 leading-none tnum" aria-hidden>
                <span className="text-[60px] tracking-[-0.05em]">
                  <KineticWords key={hero.main} text={hero.main} />
                </span>
                {hero.period && <span className="text-[20px] font-[560] tracking-[-0.01em] text-ink-2">{hero.period}</span>}
              </span>
              <span className="mt-2 block font-mono text-[11.5px] tnum text-ink-3" aria-hidden>
                {waitFor} from now, then a {tripFor} trip
              </span>
            </h2>
          ) : (
            <h2 className="display mt-2.5 pb-1 text-[34px] leading-[1.02] text-ink">
              <KineticWords key={verdict.headline} text={verdict.headline} />
            </h2>
          )}
        </div>
        <MarginGauge value={selected.margin} level={selected.worst} />
      </div>
      <p className="mt-2 max-w-[38ch] text-[14px] leading-relaxed text-ink-2 [text-wrap:pretty]">{verdict.detail}</p>

      {!isRecommended && (
        <p
          className="mt-4 rounded-[12px] px-3 py-2 text-[13px] font-medium"
          style={{ color: riskVar(selected.worst), background: `color-mix(in srgb, ${riskVar(selected.worst)} 11%, transparent)` }}
        >
          You’re viewing {selected.offset === 0 ? 'leaving now' : `leaving ${leave.day.toLowerCase()} at ${leave.time}`}: worst is{' '}
          {RISK_LEVELS[selected.worst].toLowerCase()}.
        </p>
      )}

      <JourneyRibbon plan={plan} selected={selected} />

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <CalendarButton
          event={{
            title: `Leave for ${destination || 'your trip'}`,
            startMs: selected.departMs,
            endMs: selected.arriveMs,
            details: [`${verdict.headline.replace(/\.$/, '')}.`, `Worst you'd meet leaving then: ${RISK_LEVELS[selected.worst].toLowerCase()}.`],
          }}
        />
        {actions}
        {!isRecommended && (
          <button
            type="button"
            onClick={onReset}
            className="press inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium text-brand shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--brand)_35%,transparent)] hover:bg-[color-mix(in_srgb,var(--brand)_8%,transparent)]"
          >
            <ArrowCounterClockwiseIcon size={12} weight="bold" /> Back to the best departure
          </button>
        )}
      </div>
    </section>
  );
}

/** Leave, the road coloured stretch by stretch, arrive. Re-drawn from the left when the departure changes. */
function JourneyRibbon({ plan, selected }: Readonly<{ plan: Plan; selected: Evaluation }>) {
  const reduce = useReducedMotion();
  const journey = plan.journeys[selected.journeyIndex]!;
  const leave = clockParts(selected.departMs, plan.createdMs);
  const arrive = clockParts(selected.arriveMs, plan.createdMs);
  const total = journey.distanceKm;

  return (
    <div className="mt-5 rounded-[16px] bg-sunken/70 p-3.5 shadow-[inset_0_0_0_1px_var(--line-2)]">
      <dl className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
        <div>
          <dt className="text-[11px] text-ink-3">Leave</dt>
          <dd className="font-mono text-[18px] font-medium leading-tight tnum text-ink">{selected.offset === 0 ? 'Now' : leave.time}</dd>
        </div>
        <div className="text-center">
          <dt className="text-[11px] text-ink-3">On the road</dt>
          <dd className="font-mono text-[12.5px] tnum text-ink-2">
            {duration(journey.totalS)}
            {journey.stops.length > 0 && <span className="text-ink-3"> · {journey.stops.length} stops</span>}
          </dd>
        </div>
        <div className="text-right">
          <dt className="text-[11px] text-ink-3">Arrive</dt>
          <dd className="font-mono text-[18px] font-medium leading-tight tnum text-ink">{arrive.time}</dd>
        </div>
      </dl>
      <div className="relative mt-3 flex items-center gap-2" aria-hidden>
        <span className="size-[11px] shrink-0 rounded-full border-[2.5px] border-ink bg-raised" />
        <span key={`${plan.createdMs}-${selected.journeyIndex}-${selected.offset}`} className="flex h-[7px] flex-1 gap-[2px] overflow-hidden rounded-full">
          {selected.readings.map((r, i) => (
            <motion.span
              key={i}
              className="h-full"
              style={{ width: `${(r.checkpoint.spanKm / total) * 100}%`, background: riskVar(lensLevel(r.assessment, 'all')), transformOrigin: 'left' }}
              initial={reduce ? false : { scaleX: 0, opacity: 0 }}
              animate={{ scaleX: 1, opacity: 1 }}
              transition={{ duration: 0.22, delay: (r.checkpoint.km / total) * 0.45 }}
            />
          ))}
        </span>
        <span className="h-[13px] w-[10px] shrink-0 rounded-t-[5px] rounded-b-[1.5px] bg-[linear-gradient(var(--milestone)_0_45%,var(--raised)_45%)] shadow-[inset_0_0_0_1.5px_var(--ink)]" />
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-ink-3">
        <span>{selected.offset === 0 ? 'Today' : leave.day}</span>
        <span>{arrive.day}</span>
      </div>
    </div>
  );
}
