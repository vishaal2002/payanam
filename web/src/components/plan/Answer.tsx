import {
  ArrowCounterClockwiseIcon,
  CheckCircleIcon,
  ClockCounterClockwiseIcon,
  ClockIcon,
  CoffeeIcon,
  HandPalmIcon,
  MapTrifoldIcon,
  PauseIcon,
  PlayIcon,
  SignpostIcon,
  WarningIcon,
  type Icon,
} from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { wayOut, type SelectedVerdict, type WayOut } from '../../domain/answer';
import { RISK_LEVELS } from '../../domain/modes';
import type { PauseAdvice } from '../../domain/pause';
import type { VerdictTone } from '../../domain/verdict';
import type { Evaluation, Plan } from '../../domain/window';
import type { HazardsState } from '../../hooks/useHazards';
import type { StoryState } from '../../hooks/useStory';
import { clockParts, duration, type UnitSystem } from '../../lib/format';
import { EASE } from '../../lib/motion';
import type { TripRequest } from '../../lib/trip';
import { sfx } from '../../sound';
import type { MapFocus } from '../map/RouteMap';
import { JourneyCardButton } from '../share/JourneyCardButton';
import { PRIMARY, QUIET } from '../trip/buttons';
import { CalendarButton } from '../trip/CalendarButton';
import { NavigateMenu } from '../trip/NavigateLinks';
import { ConditionChips } from './ConditionChips';
import { ForecastProvenance } from './ForecastProvenance';
import { RollingText } from './RollingText';
import type { ReachState } from './useReach';

const TONE: Record<VerdictTone, { label: string; icon: Icon; ink: string; glow: string }> = {
  go: { label: 'Go', icon: CheckCircleIcon, ink: 'var(--risk-0-ink)', glow: 'var(--tone-go)' },
  care: { label: 'Go with care', icon: WarningIcon, ink: 'var(--risk-1-ink)', glow: 'var(--tone-care)' },
  wait: { label: 'Wait', icon: ClockIcon, ink: 'var(--brand)', glow: 'var(--tone-wait)' },
  hold: { label: 'Hold', icon: HandPalmIcon, ink: 'var(--risk-3-ink)', glow: 'var(--tone-hold)' },
};

export interface AnswerProps {
  plan: Plan;
  evaluation: Evaluation;
  verdict: SelectedVerdict;
  units: UnitSystem;
  trip: TripRequest | null;
  reach: ReachState | null;
  /** "Since yesterday 9:10 PM: ..." when something material moved since the last visit. */
  since: string | null;
  hazards: HazardsState;
  story: StoryState;
  /** The worth-it break for this departure, if there is one (a hold's way out can be to take it). */
  breakAdvice: PauseAdvice | null;
  onShowBreak: (advice: PauseAdvice | null) => void;
  onFocus: (at: MapFocus | null) => void;
  onReset: () => void;
  /** Select a departure and route together. */
  onPick: (offset: number, journeyIndex: number) => void;
  onRefresh: () => void;
  /** Phones: the preview button lives here (desktop has the dock's). */
  showPreview: boolean;
  onPreview: () => void;
  previewing: boolean;
}

/** "6:30 AM", "tomorrow 6:30 AM", "Sat 6:30 AM": a time in the middle of a sentence. */
function at(ms: number, nowMs: number): string {
  const { time, day } = clockParts(ms, nowMs);
  if (day === 'Today') return time;
  return day === 'Tomorrow' ? `tomorrow ${time}` : `${day} ${time}`;
}

/**
 * The answer, first and the only raised card: the verdict for the departure you're looking at, the
 * leave and arrive times rolling as you scrub, what the road has (alerts, passes) as chips, and one
 * primary action chosen by the verdict. The words crossfade when the departure changes; the card
 * itself stays put.
 */
export function Answer(p: Readonly<AnswerProps>) {
  const { plan, evaluation: e, verdict, units, trip, reach } = p;
  const reduce = useReducedMotion();
  const now = plan.createdMs;
  const unreachable = Boolean(reach?.sentence);
  const tone = TONE[verdict.tone];
  const ToneIcon = unreachable ? SignpostIcon : tone.icon;
  const headline = unreachable ? reach!.headline! : verdict.headline;
  const detail = unreachable ? `${reach!.rest} The times below are to the road’s end.` : verdict.detail;
  const fix = !unreachable && verdict.tone === 'hold' && !verdict.offBest ? wayOut(plan, e, units) : null;
  const leave = clockParts(e.departMs, now);
  const arrive = clockParts(e.arriveMs, now);
  // The board line's first two clauses are the leave and arrive times, shown big above it.
  // An unreachable plan has no verdict to summarise: its conditions are only to the road's end.
  const clauses = unreachable ? [] : verdict.boardLine.split(' · ').slice(2);
  const announce = useAnnouncement(plan.createdMs, unreachable ? reach!.sentence! : `${verdict.headline}. ${verdict.boardLine}.`);

  const event = trip && {
    title: `Leave for ${trip.to.name}`,
    startMs: e.departMs,
    endMs: e.arriveMs,
    details: [`${verdict.headline.replace(/\.$/, '')}.`, `Worst you'd meet leaving then: ${RISK_LEVELS[e.worst].toLowerCase()}.`],
  };

  let primary: ReactNode = null;
  if (verdict.offBest) {
    primary = (
      <button type="button" onClick={p.onReset} className={PRIMARY}>
        <ArrowCounterClockwiseIcon size={15} weight="bold" aria-hidden /> Back to the best departure
      </button>
    );
  } else if (unreachable) {
    primary = null;
  } else if (verdict.tone === 'hold') {
    primary = fix && <FixButton fix={fix} plan={plan} breakAdvice={p.breakAdvice} onPick={p.onPick} onShowBreak={p.onShowBreak} onFocus={p.onFocus} />;
  } else if (verdict.tone === 'wait') {
    primary = event && <CalendarButton primary event={event} />;
  } else if (trip) {
    primary = <NavigateMenu plan={plan} selected={e} trip={trip} />;
  }
  const navSecondary = trip && !unreachable && verdict.offBest && verdict.tone !== 'hold';
  // No reminder to leave into a hold; a wait's reminder is already the primary action.
  const calendarSecondary = event && !unreachable && verdict.tone !== 'hold' && !(verdict.tone === 'wait' && !verdict.offBest);

  return (
    <section aria-label={headline} className="relative isolate rounded-[24px] bg-raised p-5 shadow-[inset_0_0_0_1px_var(--line-2),0_24px_48px_-32px_rgb(var(--shadow)/0.55)]">
      <p role="status" className="sr-only">
        {announce}
      </p>
      {/* The verdict's colour as light falling on the card, over a corner of pulli. */}
      <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit]" aria-hidden>
        <motion.div
          className="absolute -right-20 -top-24 size-72 rounded-full blur-3xl"
          animate={{ background: unreachable ? 'var(--ink-3)' : tone.glow }}
          transition={{ duration: 0.4 }}
          style={{ opacity: 0.2 }}
        />
        <div className="pulli absolute right-0 top-0 h-40 w-48 opacity-60 [mask-image:radial-gradient(circle_at_top_right,black,transparent_70%)]" />
      </div>

      <p className="flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: unreachable ? 'var(--ink-2)' : tone.ink }}>
        <ToneIcon size={15} weight="fill" aria-hidden />
        {unreachable ? 'Planned to the road’s end' : tone.label}
        {verdict.offBest && !unreachable && <span className="font-medium text-ink-3">· not the suggested time</span>}
      </p>

      <Crossfade k={headline} reduce={Boolean(reduce)}>
        <h2 className="display mt-2 text-[clamp(30px,8.6vw,40px)] leading-[1.04] text-ink">
          {headline}
        </h2>
      </Crossfade>
      <Crossfade k={detail} reduce={Boolean(reduce)}>
        <p className="mt-2.5 max-w-[62ch] text-[15px] leading-relaxed text-ink-2">{detail}</p>
      </Crossfade>

      <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-line-2 pt-4">
        <div>
          <dt className="text-[13px] text-ink-3">Leave</dt>
          <dd className="mt-0.5">
            {e.offset === 0 ? (
              <span className="font-mono text-[26px] font-medium leading-none text-ink">Now</span>
            ) : (
              <RollingText text={leave.time} value={e.departMs} className="font-mono text-[26px] font-medium leading-none text-ink" />
            )}
            <span className="mt-1 block text-[13px] text-ink-3">{e.offset === 0 ? 'Today' : leave.day}</span>
          </dd>
        </div>
        <div>
          <dt className="text-[13px] text-ink-3">{unreachable ? 'At the road’s end' : 'Arrive'}</dt>
          <dd className="mt-0.5">
            <RollingText text={arrive.time} value={e.arriveMs} className="font-mono text-[26px] font-medium leading-none text-ink" />
            <span className="mt-1 block text-[13px] text-ink-3">
              {arrive.day} · {duration((e.arriveMs - e.departMs) / 1000)}
            </span>
          </dd>
        </div>
      </dl>
      {clauses.length > 0 && (
        <p className="mt-3 font-mono text-[13px] leading-snug text-ink-2">
          <span className="sr-only">{verdict.boardLine}</span>
          <span aria-hidden>{clauses.join(' · ')}</span>
        </p>
      )}

      {p.since && (
        <p className="mt-3 flex gap-2 text-[13.5px] leading-snug text-ink-2">
          <ClockCounterClockwiseIcon size={15} weight="bold" className="mt-0.5 shrink-0 text-ink-3" aria-hidden />
          <span>{p.since}</span>
        </p>
      )}

      <ConditionChips plan={plan} evaluation={e} hazards={p.hazards} units={units} onFocus={p.onFocus} />

      {fix && <p className="mt-4 max-w-[62ch] text-[14px] leading-relaxed text-ink">{fix.sentence}</p>}
      {!fix && !unreachable && verdict.tone === 'hold' && !verdict.offBest && (
        <p className="mt-4 max-w-[62ch] text-[14px] leading-relaxed text-ink-2">No other hour, route or break in the next two days brings it down.</p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {primary}
        {navSecondary && <NavigateMenu plan={plan} selected={e} trip={trip} quiet />}
        {calendarSecondary && <CalendarButton event={event} label="Add to calendar" />}
        {p.showPreview && (
          <button
            type="button"
            aria-pressed={p.previewing}
            onClick={() => {
              sfx.tap();
              p.onPreview();
            }}
            className={`${QUIET} ${p.previewing ? 'bg-ink text-bg shadow-none hover:text-bg' : ''}`}
          >
            {p.previewing ? <PauseIcon size={13} weight="fill" aria-hidden /> : <PlayIcon size={13} weight="fill" aria-hidden />}
            {p.previewing ? 'Previewing' : 'Preview the drive'}
          </button>
        )}
        {trip && !unreachable && <JourneyCardButton plan={plan} evaluation={e} verdict={verdict} trip={trip} story={p.story} units={units} />}
      </div>

      <ForecastProvenance plan={plan} onRefresh={p.onRefresh} />
    </section>
  );
}

/** The way out of a hold, as the action: leave at another hour, take another route, or take the break. */
function FixButton({
  fix,
  plan,
  breakAdvice,
  onPick,
  onShowBreak,
  onFocus,
}: Readonly<{
  fix: WayOut;
  plan: Plan;
  breakAdvice: PauseAdvice | null;
  onPick: (offset: number, journeyIndex: number) => void;
  onShowBreak: (advice: PauseAdvice | null) => void;
  onFocus: (at: MapFocus | null) => void;
}>) {
  if (fix.kind === 'break') {
    if (!breakAdvice) return null;
    const place = breakAdvice.place ?? breakAdvice.stop ?? breakAdvice.at;
    return (
      <button
        type="button"
        onClick={() => {
          sfx.tap();
          onShowBreak(breakAdvice);
          onFocus({ lat: place.lat, lng: place.lng });
          document.getElementById('plan-break')?.focus();
        }}
        className={PRIMARY}
      >
        <CoffeeIcon size={15} weight="bold" aria-hidden /> Show the break
      </button>
    );
  }
  const label =
    fix.kind === 'route'
      ? `Take route ${String.fromCharCode(65 + plan.journeys[fix.journeyIndex]!.engineRank)}`
      : fix.offset === 0
        ? 'Leave now instead'
        : `Leave ${at(fix.evaluation.departMs, plan.createdMs)} instead`;
  const Glyph = fix.kind === 'route' ? MapTrifoldIcon : ClockIcon;
  return (
    <button
      type="button"
      onClick={() => {
        sfx.select();
        onPick(fix.offset, fix.journeyIndex);
      }}
      className={PRIMARY}
    >
      <Glyph size={15} weight="bold" aria-hidden /> {label}
    </button>
  );
}

/** Words that re-read in place: the old line fades up and out as the new one settles (opacity and 4 px). */
function Crossfade({ k, reduce, children }: Readonly<{ k: string; reduce: boolean; children: ReactNode }>) {
  if (reduce) return <>{children}</>;
  return (
    <div className="relative">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.div
          key={k}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.22, ease: EASE.glide }}
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/**
 * The headline, told to screen readers once per plan. The status region mounts empty and is filled a
 * moment later, so it's announced; scrubbing the departure doesn't re-announce (the text is on screen).
 */
function useAnnouncement(planKey: number, text: string): string {
  const [said, setSaid] = useState<{ key: number; text: string }>({ key: 0, text: '' });
  const latest = useRef(text);
  useEffect(() => {
    latest.current = text;
  });
  useEffect(() => {
    // Only a new plan is announced; the text of that moment is what's said.
    const t = window.setTimeout(() => setSaid((s) => (s.key === planKey ? s : { key: planKey, text: latest.current })), 600);
    return () => window.clearTimeout(t);
  }, [planKey]);
  return said.key === planKey ? said.text : '';
}
