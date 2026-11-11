import { CoffeeIcon, MapPinIcon } from '@phosphor-icons/react';
import { motion, useReducedMotion } from 'motion/react';
import { useMemo } from 'react';
import { RISK_LEVELS } from '../../domain/modes';
import { pauseAdvice, type PauseAdvice } from '../../domain/pause';
import type { Supply } from '../../domain/supply';
import type { Evaluation, Plan } from '../../domain/window';
import { clock, distance, duration, type UnitSystem } from '../../lib/format';
import { EASE } from '../../lib/motion';
import { riskVar } from '../../lib/riskStyle';
import { sfx } from '../../sound';
import type { MapFocus } from '../map/RouteMap';
import { CalendarButton } from './CalendarButton';

interface PauseCardProps {
  plan: Plan;
  evaluation: Evaluation;
  supply: Supply | null;
  units: UnitSystem;
  destination: string;
  onFocus: (at: MapFocus | null) => void;
  /** The break is on the map and timeline. */
  shown: boolean;
  onShow: (advice: PauseAdvice | null) => void;
}

const STOP_WORD: Record<string, string> = { fuel: 'fuel stop', ev: 'charging point', food: 'place to eat', toilets: 'toilets' };

/**
 * "Wait it out on the way": when leaving at the hour you picked runs into weather that will move
 * on, a break part-way can dodge it and still beat waiting at home. Two ribbons on one clock show
 * the trade: straight through (and what you'd meet), and with the break (and what you'd meet then).
 */
export function PauseCard({ plan, evaluation, supply, units, destination, onFocus, shown, onShow }: Readonly<PauseCardProps>) {
  const stops = supply?.stops;
  const advice = useMemo(
    () => pauseAdvice(plan, evaluation.journeyIndex, evaluation.offset, stops ?? []),
    [plan, evaluation.journeyIndex, evaluation.offset, stops],
  );
  // A break that makes you miss your "arrive by" isn't advice.
  if (!advice || (plan.deadlineMs !== null && advice.paused.arriveMs > plan.deadlineMs)) return null;
  return <Advice advice={advice} plan={plan} units={units} destination={destination} onFocus={onFocus} shown={shown} onShow={onShow} />;
}

function Advice({ advice, plan, units, destination, onFocus, shown, onShow }: Readonly<{
  advice: PauseAdvice;
  plan: Plan;
  units: UnitSystem;
  destination: string;
  onFocus: (at: MapFocus | null) => void;
  shown: boolean;
  onShow: (advice: PauseAdvice | null) => void;
}>) {
  const { base, paused, at, stop, startMs, endMs, waitAtHome } = advice;
  const now = plan.createdMs;
  const leave = base.offset === 0 ? 'Leave now' : `Leave at ${clock(base.departMs, now)}`;
  const onRoad = at.road ? ' on ' + at.road : '';
  const where = stop ? `at ${stop.name}` : `near the ${distance(at.km, units)} mark${onRoad}`;
  const kind = stop ? STOP_WORD[stop.kind] : null;
  const breakS = (endMs - startMs) / 1000;
  const saving = waitAtHome ? duration((waitAtHome.arriveMs - paused.arriveMs) / 1000) : null;
  const place = stop ?? at;

  return (
    <section aria-labelledby="pause-title" className="tile rounded-[20px] p-4">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-[12px] bg-brand/12 text-brand">
          <CoffeeIcon size={18} weight="duotone" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="label text-ink-3">Or wait it out on the way</p>
          <h3 id="pause-title" className="title mt-0.5 text-[17px] leading-snug text-ink">
            {leave}, and take a {duration(breakS)} break {where}
          </h3>
        </div>
      </div>

      <p className="mt-2.5 text-[13px] leading-relaxed text-ink-2">
        Stop from {clock(startMs, now)} to {clock(endMs, now)}
        {kind && <> ({kind}{stop?.open ? ', open when you get there' : ''})</>}. The worst you’d meet drops from{' '}
        <b className="font-semibold" style={{ color: riskVar(base.worst) }}>
          {RISK_LEVELS[base.worst].toLowerCase()}
        </b>{' '}
        to{' '}
        <b className="font-semibold" style={{ color: riskVar(paused.worst) }}>
          {RISK_LEVELS[paused.worst].toLowerCase()}
        </b>
        , and you reach {destination || 'your destination'} at {clock(paused.arriveMs, now)}
        {saving ? <>, {saving} sooner than waiting at home.</> : <>. No later departure in the window is this calm.</>}
      </p>

      <Ribbons base={base} paused={paused} startMs={startMs} endMs={endMs} now={now} />

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={shown}
          onClick={() => {
            sfx.tap();
            onShow(shown ? null : advice);
            if (!shown) onFocus({ lat: place.lat, lng: place.lng });
          }}
          className={`press inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium ${
            shown ? 'bg-ink text-bg' : 'text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:text-ink'
          }`}
        >
          <MapPinIcon size={13} weight="bold" /> {shown ? 'On the map' : 'Show on the map'}
        </button>
        <CalendarButton
          label="Add to calendar"
          event={{
            title: `Leave for ${destination || 'your trip'}`,
            startMs: base.departMs,
            endMs: paused.arriveMs,
            details: [
              `${leave}. Break ${where} from ${clock(startMs, now)} to ${clock(endMs, now)}.`,
              `Arrive about ${clock(paused.arriveMs, now)}.`,
            ],
          }}
        />
      </div>
    </section>
  );
}

/** Straight through, and with the break, on one clock: the gap is the break, the colours what you'd meet. */
function Ribbons({ base, paused, startMs, endMs, now }: Readonly<{ base: Evaluation; paused: Evaluation; startMs: number; endMs: number; now: number }>) {
  const reduce = useReducedMotion();
  const t0 = base.departMs;
  const span = Math.max(base.arriveMs, paused.arriveMs) - t0;
  const x = (ms: number) => `${((ms - t0) / span) * 100}%`;

  const row = (e: Evaluation, label: string, gap: boolean) => {
    // Each reading paints from its own time to the next one's; the break leaves a hole.
    const parts = e.readings.map((r, i) => {
      const next = e.readings[i + 1]?.etaMs ?? e.arriveMs;
      // The stretch after the stop is driven once the break is over.
      const from = gap && r.etaMs >= startMs && r.etaMs < endMs ? endMs : r.etaMs;
      return { from, to: Math.max(from, next), level: r.assessment?.level ?? null };
    });
    return (
      <div className="grid grid-cols-[96px_1fr_auto] items-center gap-2.5">
        <span className="truncate text-[11.5px] text-ink-3">{label}</span>
        <div className="relative h-[9px]">
          {parts.map((p, i) => (
            <motion.span
              key={i}
              className="absolute inset-y-0 first:rounded-l-full last:rounded-r-full"
              style={{ left: x(p.from), width: `calc(${x(p.to)} - ${x(p.from)})`, background: riskVar(p.level), transformOrigin: 'left' }}
              initial={reduce ? false : { scaleX: 0, opacity: 0 }}
              animate={{ scaleX: 1, opacity: 1 }}
              transition={{ duration: 0.4, ease: EASE.glide, delay: 0.1 + (i / parts.length) * 0.5 }}
            />
          ))}
          {gap && (
            <span
              className="absolute -inset-y-[5px] grid place-items-center rounded-[6px] border border-dashed border-ink-3/60 bg-raised"
              style={{ left: x(startMs), width: `calc(${x(endMs)} - ${x(startMs)})` }}
            >
              <CoffeeIcon size={11} weight="bold" className="text-ink-2" aria-hidden />
            </span>
          )}
        </div>
        <span className="font-mono text-[11.5px] tnum text-ink-2">{clock(e.arriveMs, now)}</span>
      </div>
    );
  };

  return (
    <div
      className="mt-4 space-y-3 rounded-[16px] bg-sunken/70 p-3.5 shadow-[inset_0_0_0_1px_var(--line-2)]"
      role="img"
      aria-label={`Straight through you'd arrive at ${clock(base.arriveMs, now)}; with the break, at ${clock(paused.arriveMs, now)} in milder conditions.`}
    >
      {row(base, 'Straight through', false)}
      {row(paused, 'With the break', true)}
    </div>
  );
}
