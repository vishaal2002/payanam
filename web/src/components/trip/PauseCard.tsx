import { CoffeeIcon, MapPinIcon } from '@phosphor-icons/react';
import { motion, useReducedMotion } from 'motion/react';
import type { PlacePhoto } from '../../api/photos';
import { RISK_LEVELS } from '../../domain/modes';
import type { PauseAdvice } from '../../domain/pause';
import type { Evaluation, Plan } from '../../domain/window';
import { clock, clockAt, clockLater, clockParts, distance, duration, type UnitSystem } from '../../lib/format';
import { EASE } from '../../lib/motion';
import { riskVar } from '../../lib/riskStyle';
import { sfx } from '../../sound';
import type { MapFocus } from '../map/RouteMap';
import { Photo } from '../ui/Photo';
import { QUIET } from './buttons';
import { CalendarButton } from './CalendarButton';

interface PauseCardProps {
  /** From `pauseAdvice`, with the story's places, for the departure on screen. */
  advice: PauseAdvice;
  plan: Plan;
  units: UnitSystem;
  destination: string;
  /** The place's photo, when it has an honest one. */
  photo: PlacePhoto | null;
  onFocus: (at: MapFocus | null) => void;
  /** The break is on the map and timeline. */
  shown: boolean;
  onShow: (advice: PauseAdvice | null) => void;
}

/** "", "tomorrow ", "on Sat ": the day in front of a time in a sentence. */
function dayIn(ms: number, nowMs: number): string {
  const { day } = clockParts(ms, nowMs);
  if (day === 'Today') return '';
  return day === 'Tomorrow' ? 'tomorrow ' : `on ${day} `;
}

/** "at 6:30", "tomorrow at 6:30", "on Sat at 6:30". */
function timeIn(ms: number, nowMs: number): string {
  return `${dayIn(ms, nowMs)}at ${clockParts(ms, nowMs).time}`;
}

/** "tomorrow from 7:03 to 7:33", the day said once. */
function range(a: number, b: number, nowMs: number): string {
  const same = clockParts(a, nowMs).day === clockParts(b, nowMs).day;
  const end = same ? clockParts(b, nowMs).time : `${dayIn(b, nowMs)}${clockParts(b, nowMs).time}`;
  return `${dayIn(a, nowMs)}from ${clockParts(a, nowMs).time} to ${end}`;
}

const STOP_WORD: Record<string, string> = { fuel: 'fuel stop', ev: 'charging point', food: 'place to eat', toilets: 'toilets' };

/**
 * "Wait somewhere worth it", the alternative under the answer: when the departure on screen runs
 * into weather that will move on, a break part-way can dodge it and still beat waiting at home.
 * When a place from the story near the road fits the break window, the break is spent there (with
 * its photo); otherwise at a mapped stop or the bare point. The break's length is the weather's,
 * never a visit time, and places have no listed hours. Two ribbons on one clock show the trade.
 */
export function PauseCard({ advice, plan, units, destination, photo, onFocus, shown, onShow }: Readonly<PauseCardProps>) {
  const { base, paused, at, stop, place, startMs, endMs, waitAtHome } = advice;
  const saving = waitAtHome ? duration((waitAtHome.arriveMs - paused.arriveMs) / 1000) : null;
  const now = plan.createdMs;
  const leaveAt = clockParts(base.departMs, now);
  const leaveDay = leaveAt.day === 'Today' ? '' : leaveAt.day === 'Tomorrow' ? ' tomorrow' : ` on ${leaveAt.day}`;
  const leave = base.offset === 0 ? 'Leave now' : `Leave${leaveDay} at ${leaveAt.time}`;
  const breakS = (endMs - startMs) / 1000;
  const spot = place ?? stop ?? at;
  const where = place ? place.title : stop ? `at ${stop.name || 'a mapped stop'}` : `near the ${distance(at.km, units)} mark${at.road ? ` on ${at.road}` : ''}`;
  const kind = !place && stop ? STOP_WORD[stop.kind] : null;

  return (
    <section id="plan-break" tabIndex={-1} aria-labelledby="pause-title" className="mt-8 outline-none">
      <h2 className="title plan-title text-ink">
        Or wait <em>somewhere worth it</em>
      </h2>
      <div className="mt-3 flex gap-3.5">
        {place && photo ? (
          <Photo info={photo} sizes="96px" ratio={1} credit="none" units={units} className="w-24 shrink-0" />
        ) : (
          <span className="grid size-12 shrink-0 place-items-center rounded-[12px] bg-brand/12 text-brand">
            <CoffeeIcon size={22} weight="duotone" aria-hidden />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h3 id="pause-title" className="text-[16px] font-semibold leading-snug tracking-[-0.01em] text-ink">
            {place ? (
              <>
                {duration(breakS)} at {where}
              </>
            ) : (
              <>
                {duration(breakS)} break {where}
              </>
            )}
          </h3>
          <p className="mt-0.5 font-mono text-[13px] text-ink-3">
            {place
              ? `${distance(place.km, units, 0)} in · ${place.offKm < 0.8 ? 'by the road' : `${distance(place.offKm, units)} off the road`} · hours not listed`
              : `${range(startMs, endMs, now)}${kind ? ` · ${kind}${stop?.open ? ', open then' : ''}` : ''}`}
          </p>
        </div>
      </div>
      {place && photo && <PhotoCredit photo={photo} units={units} />}

      <p className="mt-3 max-w-[62ch] text-[14px] leading-relaxed text-ink-2">
        {leave}, and stop {range(startMs, endMs, now)}. The worst you’d meet drops from{' '}
        <b className="font-semibold" style={{ color: `var(--risk-${base.worst}-ink)` }}>
          {RISK_LEVELS[base.worst].toLowerCase()}
        </b>{' '}
        to{' '}
        <b className="font-semibold" style={{ color: `var(--risk-${paused.worst}-ink)` }}>
          {RISK_LEVELS[paused.worst].toLowerCase()}
        </b>
        , and you reach {destination || 'your destination'} {timeIn(paused.arriveMs, now)}
        {saving ? `, ${saving} sooner than waiting at home.` : '. No later departure in the window is this calm.'}
      </p>

      <Ribbons base={base} paused={paused} startMs={startMs} endMs={endMs} now={now} />

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={shown}
          onClick={() => {
            sfx.tap();
            onShow(shown ? null : advice);
            if (!shown) onFocus({ lat: spot.lat, lng: spot.lng });
          }}
          className={`${QUIET} ${shown ? 'bg-ink text-bg shadow-none hover:text-bg' : ''}`}
        >
          <MapPinIcon size={13} weight="bold" aria-hidden /> {shown ? 'On the map' : 'Show on the map'}
        </button>
        <CalendarButton
          label="Add to calendar"
          event={{
            title: `Leave for ${destination || 'your trip'}`,
            startMs: base.departMs,
            endMs: paused.arriveMs,
            details: [
              `${leave}. Break ${place ? `at ${place.title}` : where} ${range(startMs, endMs, now)}.`,
              `Arrive about ${clockLater(paused.arriveMs, now)}.`,
            ],
          }}
        />
      </div>
    </section>
  );
}

/** The credit, always visible, under the row. */
function PhotoCredit({ photo, units }: Readonly<{ photo: PlacePhoto; units: UnitSystem }>) {
  const near = photo.kind === 'near' ? `Photo taken ${distance(Math.max(0.1, (photo.distanceM ?? 0) / 1000), units)} from the place. ` : '';
  return (
    <p className="mt-1.5 text-[13px] leading-snug text-ink-3">
      {near}
      <a href={photo.credit.sourceUrl} target="_blank" rel="noreferrer" className="underline decoration-line underline-offset-2 hover:text-ink">
        Photo: {photo.credit.artist} · {photo.credit.license}
      </a>
    </p>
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
      <div className="grid grid-cols-[112px_1fr_auto] items-center gap-2.5">
        <span className="truncate text-[13px] text-ink-3">{label}</span>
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
              className="absolute -inset-y-[5px] grid place-items-center rounded-[6px] border border-dashed border-ink-3/60 bg-panel"
              style={{ left: x(startMs), width: `calc(${x(endMs)} - ${x(startMs)})` }}
            >
              <CoffeeIcon size={11} weight="bold" className="text-ink-2" aria-hidden />
            </span>
          )}
        </div>
        <span className="font-mono text-[13px] tnum text-ink-2">{clock(e.arriveMs, now)}</span>
      </div>
    );
  };

  return (
    <div
      className="mt-4 space-y-3"
      role="img"
      aria-label={`Straight through, the worst you'd meet is ${RISK_LEVELS[base.worst].toLowerCase()} and you'd arrive ${clockAt(base.arriveMs, now)}. With the break, the worst is ${RISK_LEVELS[paused.worst].toLowerCase()} and you'd arrive at ${clock(paused.arriveMs, now)}.`}
    >
      {row(base, 'Straight through', false)}
      {row(paused, 'With the break', true)}
    </div>
  );
}
