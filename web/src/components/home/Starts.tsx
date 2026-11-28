import { ArrowUpRightIcon, ClockCounterClockwiseIcon } from '@phosphor-icons/react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useId, useState } from 'react';
import { traitsLegend } from '../../domain/fingerprint';
import { haversineKm } from '../../domain/journey';
import { MODES } from '../../domain/modes';
import { EXAMPLES } from '../../lib/examples';
import { distance, type UnitSystem } from '../../lib/format';
import { tripKey } from '../../lib/lastSeen';
import { MODE_ICON } from '../../lib/modeIcons';
import { SPRING } from '../../lib/motion';
import type { RecentRoad } from '../../lib/recentRoads';
import type { TripRequest } from '../../lib/trip';
import { Kolam } from '../brand/Kolam';

/** Cards in the row: four fill the desktop grid and two rows of two on tablets. */
const MAX_CARDS = 4;

/** Kolams already drawn in this page's life: a road draws itself once, then it's simply there. */
const drawn = new Set<string>();

type Card =
  | { kind: 'road'; road: RecentRoad; key: string }
  | { kind: 'recent'; trip: TripRequest; key: string }
  | { kind: 'example'; trip: TripRequest; title: string; key: string };

/** "Today", "Yesterday", "3 days ago", then the date. */
function plannedWhen(ms: number, nowMs: number): string {
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((day(nowMs) - day(ms)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(ms);
}

/** Your roads first (with their kolams), then trips started before they could be drawn, then roads to try. */
function cards(roads: readonly RecentRoad[], recent: readonly TripRequest[]): Card[] {
  const seen = new Set<string>();
  const out: Card[] = [];
  const add = (c: Card) => {
    if (seen.has(c.key) || out.length >= MAX_CARDS) return;
    seen.add(c.key);
    out.push(c);
  };
  for (const road of roads) add({ kind: 'road', road, key: tripKey(road.trip) });
  for (const trip of recent.slice(0, 2)) add({ kind: 'recent', trip, key: tripKey(trip) });
  for (const e of EXAMPLES) add({ kind: 'example', trip: e.trip, title: e.title, key: tripKey(e.trip) });
  return out;
}

/** A row of pulli, the ticket's tear line. */
function Tear() {
  return (
    <span aria-hidden className="mt-auto block pb-2.5 pt-3">
      <span className="block h-[3px] bg-[radial-gradient(circle,var(--line)_1.2px,transparent_1.6px)] bg-[length:7px_3px]" />
    </span>
  );
}

function Stub({ text }: Readonly<{ text: string }>) {
  return (
    <span className="flex items-center justify-between gap-2">
      {/* One line: the ticket's punched notches sit on the tear line, a fixed height above the foot. */}
      <span className="min-w-0 truncate text-[13px] leading-snug text-ink-2">{text}</span>
      <ArrowUpRightIcon size={14} weight="bold" aria-hidden className="shrink-0 text-ink-3 transition-transform duration-300 ease-[var(--ease-glide)] group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-ink" />
    </span>
  );
}

function Ends({ trip }: Readonly<{ trip: TripRequest }>) {
  return (
    <span className="block text-[15px] font-semibold leading-tight tracking-[-0.01em] text-ink [text-wrap:balance]">
      {trip.from.name}
      <span className="mx-1.5 inline-block text-ink-3">→</span>
      {trip.to.name}
    </span>
  );
}

const ticket =
  'ticket press group flex h-full min-h-11 w-full flex-col rounded-[14px] bg-raised p-3.5 text-left shadow-[inset_0_0_0_1px_var(--line-2)] hover:-translate-y-1';

/** A road you planned: its kolam, its ends, and the plain-words legend the kolam is drawn from. */
function RoadTicket({ road, units, onPick }: Readonly<{ road: RecentRoad; units: UnitSystem; onPick: (t: TripRequest) => void }>) {
  const legendId = useId();
  const { trip, traits } = road;
  const key = tripKey(trip);
  // Decided once per card: a re-render mustn't flip it.
  const [draw] = useState(() => !drawn.has(key));
  useEffect(() => {
    drawn.add(key);
  }, [key]);
  const [now] = useState(() => Date.now());
  const Icon = MODE_ICON[trip.mode];
  const legend = traitsLegend(traits, units);
  return (
    <button
      type="button"
      onClick={() => onPick(trip)}
      aria-label={`Plan ${trip.from.name} to ${trip.to.name} by ${MODES[trip.mode].label.toLowerCase()} again`}
      aria-describedby={legendId}
      className={ticket}
    >
      <span className="flex items-start justify-between gap-2">
        <Kolam traits={traits} seed={key} size={52} draw={draw} className="-m-1 shrink-0" />
        <span className="flex flex-col items-end gap-1 text-ink-3">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-medium">
            <Icon size={14} weight="fill" aria-hidden />
            {MODES[trip.mode].label}
          </span>
          <span className="font-mono text-[12px] tnum">{plannedWhen(road.savedMs, now)}</span>
        </span>
      </span>
      <span className="mt-3">
        <Ends trip={trip} />
      </span>
      {/* Each trait holds together on a line ("720 m climb"); the interpuncts are where it breaks. */}
      <span id={legendId} className="mt-1.5 block text-[13px] leading-snug text-ink-3 tnum">
        {legend.split(' · ').map((part, i) => (
          <span key={part}>
            {i > 0 && ' · '}
            <span className="whitespace-nowrap">{part}</span>
          </span>
        ))}
      </span>
      <Tear />
      <Stub text="Plan it again" />
    </button>
  );
}

/** An example, or a trip started before its road could be remembered. */
function PlainTicket({ trip, title, isRecent, units, onPick }: Readonly<{ trip: TripRequest; title: string; isRecent: boolean; units: UnitSystem; onPick: (t: TripRequest) => void }>) {
  const Icon = MODE_ICON[trip.mode];
  const apart = haversineKm([trip.from.lng, trip.from.lat], [trip.to.lng, trip.to.lat]);
  const mode = MODES[trip.mode].label;
  return (
    <button
      type="button"
      onClick={() => onPick(trip)}
      aria-label={`${isRecent ? 'Plan again' : 'Plan'} ${trip.from.name} to ${trip.to.name} by ${mode.toLowerCase()}${isRecent ? '' : `: ${title}`}`}
      className={ticket}
    >
      <span className="flex items-center justify-between gap-2 text-ink-3">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-[12px] font-medium">
          {isRecent ? <ClockCounterClockwiseIcon size={14} weight="bold" aria-hidden /> : <Icon size={14} weight="fill" className="shrink-0" aria-hidden />}
          <span>{mode}</span>
        </span>
        <span className="shrink-0 font-mono text-[12px] tnum">{distance(apart, units, 0)}</span>
      </span>
      <span className="mt-4">
        <Ends trip={trip} />
      </span>
      <Tear />
      <Stub text={title} />
    </button>
  );
}

/**
 * Where to start: your roads first, each with the kolam drawn from the plan you last saw, then
 * Indian roads to try, one per way of travelling. First-time visitors see only the examples.
 */
export function Starts({
  roads,
  recent,
  units,
  onPick,
  delay,
}: Readonly<{ roads: readonly RecentRoad[]; recent: readonly TripRequest[]; units: UnitSystem; onPick: (t: TripRequest) => void; delay: number }>) {
  const reduce = useReducedMotion();
  const headingId = useId();
  const list = cards(roads, recent);
  const yours = list.filter((c) => c.kind !== 'example').length;
  let heading = (
    <>
      Start from <em>a road</em>
    </>
  );
  if (yours && yours === list.length) {
    heading = (
      <>
        Your <em>roads</em>
      </>
    );
  } else if (yours) {
    heading = (
      <>
        Your roads, <em>and a few to try</em>
      </>
    );
  }

  return (
    <section aria-labelledby={headingId} className="@container mt-6 short:mt-4 lg:mt-7">
      <h2 id={headingId} className="title mb-3 text-[17px] text-ink">
        {heading}
      </h2>
      <ul className="rail -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-2.5 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:scroll-px-6 sm:px-6 @min-[480px]:mx-0 @min-[480px]:grid @min-[480px]:grid-cols-2 @min-[480px]:overflow-visible @min-[480px]:px-0 @min-[720px]:grid-cols-4">
        {list.map((c, i) => (
          <motion.li
            key={c.key}
            className="w-[min(232px,72vw)] shrink-0 snap-start @min-[480px]:w-auto"
            initial={reduce ? false : { opacity: 0, y: 18, rotate: -1.5 }}
            animate={{ opacity: 1, y: 0, rotate: 0 }}
            transition={{ ...SPRING.settle, delay: delay + i * 0.07 }}
          >
            {c.kind === 'road' ? (
              <RoadTicket road={c.road} units={units} onPick={onPick} />
            ) : (
              <PlainTicket trip={c.trip} title={c.kind === 'example' ? c.title : 'Plan it again'} isRecent={c.kind === 'recent'} units={units} onPick={onPick} />
            )}
          </motion.li>
        ))}
      </ul>
    </section>
  );
}
