import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react';
import { RISK_LEVELS } from '../../domain/modes';
import type { Verdict } from '../../domain/verdict';
import type { Evaluation, Plan } from '../../domain/window';
import { clockHero, clockParts, duration } from '../../lib/format';
import { riskVar } from '../../lib/riskStyle';
import { MarginGauge } from '../ui/MarginGauge';
import { KineticWords, TiltSurface } from '../ui/motion';

interface VerdictCardProps {
  plan: Plan;
  verdict: Verdict;
  selected: Evaluation;
  isRecommended: boolean;
  onReset: () => void;
}

const TONE_LABEL: Record<Verdict['tone'], string> = {
  go: 'Go',
  care: 'Go with care',
  wait: 'Wait',
  hold: 'Hold',
};

export function VerdictCard({ plan, verdict, selected, isRecommended, onReset }: Readonly<VerdictCardProps>) {
  const journey = plan.journeys[selected.journeyIndex]!;
  const tone = `var(--tone-${verdict.tone})`;
  const leave = clockParts(selected.departMs, plan.createdMs);
  const arrive = clockParts(selected.arriveMs, plan.createdMs);
  // "Wait" verdicts lead with the time itself: it's the answer, so it gets the hero type.
  const rec = plan.evaluations[plan.recommended.journeyIndex]![plan.recommended.offset]!;
  const hero = verdict.tone === 'wait' ? clockHero(rec.departMs) : null;
  const recDay = clockParts(rec.departMs, plan.createdMs).day;
  const waitFor = duration((rec.departMs - plan.createdMs) / 1000);

  return (
    <TiltSurface className="rounded-[28px]">
    {/* Double bezel: a tray (outer shell) holding the plate (inner core), with concentric radii. */}
    <section aria-live="polite" className="rounded-[28px] bg-ink/[0.035] p-1.5 shadow-[inset_0_0_0_1px_var(--line-2)]">
    <div className="relative overflow-hidden rounded-[22px] bg-raised p-5 shadow-[inset_0_1px_0_rgb(255_255_255/0.5),0_18px_40px_-26px_rgb(var(--shadow)/0.55)]">
      {/* The verdict's colour as light falling on the card. */}
      <div
        className="pointer-events-none absolute -left-16 -top-24 size-72 rounded-full opacity-30 blur-3xl"
        style={{ background: tone }}
        aria-hidden
      />
      <div className="relative">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span
              className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] font-semibold"
              style={{ color: tone, background: `color-mix(in srgb, ${tone} 13%, transparent)` }}
            >
              <span className="size-1.5 rounded-[2px]" style={{ background: tone }} aria-hidden />
              {TONE_LABEL[verdict.tone]}
            </span>
            {hero ? (
              <h2 className="mt-3 text-ink" aria-label={verdict.headline}>
                <span className="block text-[13px] font-medium text-ink-2" aria-hidden>
                  Leave {recDay === 'Today' ? 'today' : recDay === 'Tomorrow' ? 'tomorrow' : `on ${recDay}`} at
                </span>
                <span className="display mt-0.5 flex items-baseline gap-1.5 leading-none tnum" aria-hidden>
                  <span className="text-[56px] tracking-[-0.045em]">
                    <KineticWords key={hero.main} text={hero.main} />
                  </span>
                  {hero.period && <span className="text-[20px] font-[560] tracking-[-0.01em] text-ink-2">{hero.period}</span>}
                </span>
                <span className="mt-2 block font-mono text-[11.5px] tnum text-ink-3" aria-hidden>
                  in {waitFor}
                </span>
              </h2>
            ) : (
              <h2 className="display mt-2.5 text-[31px] leading-[1.02] text-ink">
                <KineticWords key={verdict.headline} text={verdict.headline} />
              </h2>
            )}
          </div>
          <MarginGauge value={selected.margin} level={selected.worst} />
        </div>
        <p className="mt-3 max-w-[36ch] text-[14px] leading-relaxed text-ink-2 [text-wrap:pretty]">{verdict.detail}</p>

        {!isRecommended && (
          <p
            className="mt-4 rounded-xl px-3 py-2 text-[13px] font-medium"
            style={{ color: riskVar(selected.worst), background: `color-mix(in srgb, ${riskVar(selected.worst)} 11%, transparent)` }}
          >
            You’re viewing {selected.offset === 0 ? 'leaving now' : `leaving ${leave.day.toLowerCase()} at ${leave.time}`}: worst is{' '}
            {RISK_LEVELS[selected.worst].toLowerCase()}.
          </p>
        )}

        <dl className="mt-5 grid grid-cols-3 divide-x divide-line-2 rounded-2xl bg-bg/60 py-3">
          <Stat label="Leave" value={selected.offset === 0 ? 'Now' : leave.time} sub={selected.offset === 0 ? undefined : leave.day} />
          <Stat label="Arrive" value={arrive.time} sub={arrive.day} />
          <Stat label="On the road" value={duration(journey.totalS)} sub={journey.stops.length ? `${journey.stops.length} stops` : undefined} />
        </dl>

        {!isRecommended && (
          <button
            type="button"
            onClick={onReset}
            className="press mt-3 inline-flex items-center gap-1.5 rounded-lg px-1 text-xs font-medium text-brand hover:underline"
          >
            <ArrowCounterClockwiseIcon size={12} /> Back to the recommended departure
          </button>
        )}
      </div>
    </div>
    </section>
    </TiltSurface>
  );
}

function Stat({ label, value, sub }: Readonly<{ label: string; value: string; sub?: string }>) {
  return (
    <div className="min-w-0 px-3 sm:px-3.5">
      <dt className="text-[11px] text-ink-3">{label}</dt>
      <dd className="mt-0.5 whitespace-nowrap font-mono text-[13px] font-medium tnum text-ink sm:text-[15px]">{value}</dd>
      {sub && <dd className="text-[11px] text-ink-3">{sub}</dd>}
    </div>
  );
}
