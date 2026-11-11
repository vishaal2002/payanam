import {
  BuildingsIcon,
  ChargingStationIcon,
  CastleTurretIcon,
  CloudFogIcon,
  CloudLightningIcon,
  CloudRainIcon,
  FactoryIcon,
  FlagCheckeredIcon,
  ForkKnifeIcon,
  GasPumpIcon,
  MapPinIcon,
  MoonStarsIcon,
  MountainsIcon,
  NavigationArrowIcon,
  SignpostIcon,
  SnowflakeIcon,
  SunHorizonIcon,
  ThermometerColdIcon,
  ThermometerHotIcon,
  TreeEvergreenIcon,
  WavesIcon,
  WindIcon,
  type Icon,
} from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { wikiUrl } from '../../api/wiki';
import { RISK_LEVELS } from '../../domain/modes';
import { buildStory, pointAtKm, type PlaceKind, type StoryEvent } from '../../domain/story';
import type { MapFocus } from '../map/RouteMap';
import { NOTABLE_GAP_KM, RANGE_MARGIN, type Supply } from '../../domain/supply';
import type { Factor } from '../../domain/risk';
import { FACTOR_LABEL } from '../../domain/verdict';
import type { Evaluation, Plan } from '../../domain/window';
import type { StoryState } from '../../hooks/useStory';
import { clockParts, distance, type UnitSystem } from '../../lib/format';
import { EASE, SPRING } from '../../lib/motion';
import { riskVar } from '../../lib/riskStyle';

interface AlongTheWayProps {
  plan: Plan;
  evaluation: Evaluation;
  story: StoryState;
  /** Stops checked against their hours at your ETA; null until they load. */
  supply: Supply | null;
  from: string;
  to: string;
  units: UnitSystem;
  /** Ring the line's spot on the map while it's hovered. */
  onFocus: (at: MapFocus | null) => void;
}

const PLACE_ICON: Record<PlaceKind, Icon> = {
  water: WavesIcon,
  heritage: CastleTurretIcon,
  nature: TreeEvergreenIcon,
  town: BuildingsIcon,
  other: MapPinIcon,
};

const FACTOR_ICON: Record<Factor, Icon> = {
  closure: SnowflakeIcon,
  wind: WindIcon,
  rain: CloudRainIcon,
  snow: SnowflakeIcon,
  thunder: CloudLightningIcon,
  visibility: CloudFogIcon,
  ghat: MountainsIcon,
  air: FactoryIcon,
  heat: ThermometerHotIcon,
  cold: ThermometerColdIcon,
  dark: MoonStarsIcon,
  glare: SunHorizonIcon,
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** How each kind of supply is spoken about in the story. */
const SUPPLY_WORDS = {
  fuel: { what: 'fuel', name: 'Fuel station', before: 'Fill up before you leave', icon: GasPumpIcon },
  ev: { what: 'charging', name: 'Charging station', before: 'Charge up before you leave', icon: ChargingStationIcon },
  food: { what: 'food or water', name: 'Food stop', before: 'Carry water and something to eat', icon: ForkKnifeIcon },
} as const;

function describeEvent(ev: StoryEvent, from: string, to: string, units: UnitSystem) {
  switch (ev.kind) {
    case 'depart':
      return { icon: NavigationArrowIcon, title: `Leave ${from}`, detail: '', tone: 'ink' as const };
    case 'arrive':
      return { icon: FlagCheckeredIcon, title: `Arrive in ${to}`, detail: '', tone: 'ink' as const };
    case 'border':
      return {
        icon: SignpostIcon,
        title: ev.border.international ? `Cross into ${ev.border.to}` : `Enter ${ev.border.to}`,
        detail: `Leaving ${ev.border.from}`,
        tone: 'brand' as const,
      };
    case 'sunrise':
      return { icon: SunHorizonIcon, title: 'Sunrise', detail: 'Daylight from about here', tone: 'sun' as const };
    case 'sunset':
      return { icon: SunHorizonIcon, title: 'Sunset', detail: 'Lights on from about here', tone: 'sun' as const };
    case 'summit':
      return {
        icon: MountainsIcon,
        title: 'Highest point',
        detail: `${Math.round(units === 'imperial' ? ev.elevationM * 3.28084 : ev.elevationM).toLocaleString()} ${units === 'imperial' ? 'ft' : 'm'} above sea level`,
        tone: 'ink' as const,
      };
    case 'weather':
      return {
        icon: FACTOR_ICON[ev.factor],
        title: cap(FACTOR_LABEL[ev.factor]),
        detail: `${RISK_LEVELS[ev.level]} from here`,
        tone: 'risk' as const,
      };
    case 'pass': {
      const { pass, status } = ev;
      const height = `${Math.round(units === 'imperial' ? pass.elevationM * 3.28084 : pass.elevationM).toLocaleString()} ${units === 'imperial' ? 'ft' : 'm'}`;
      const note = status === 'open' ? cap(pass.season) : status === 'closed' ? `Usually snowbound then; ${pass.season}` : `May still be shut; ${pass.season}`;
      return {
        icon: status === 'open' ? MountainsIcon : SnowflakeIcon,
        title: `Cross ${pass.name}, ${height}`,
        detail: note,
        tone: status === 'open' ? ('brand' as const) : ('risk' as const),
      };
    }
    case 'supply': {
      const { gap, key, rangeKm } = ev;
      const s = SUPPLY_WORDS[key];
      const len = distance(gap.toKm - gap.fromKm, units);
      const short = rangeKm != null && gap.toKm - gap.fromKm > rangeKm * RANGE_MARGIN;
      const range = short ? `More than ${Math.round(RANGE_MARGIN * 100)}% of your ${distance(rangeKm, units)} range` : null;
      if (!gap.before) {
        return {
          icon: s.icon,
          title: `No open ${s.what} for the first ${len}`,
          detail: range ? `${range}. ${s.before}` : s.before,
          tone: short ? ('risk' as const) : ('care' as const),
        };
      }
      const b = gap.before;
      const state = b.open === true ? 'open when you pass' : 'hours not listed, likely open';
      return {
        icon: s.icon,
        title: `Last open ${s.what} for ${len}`,
        detail: [b.name || s.name, state, range ?? (key === 'ev' ? 'check the connector before you rely on it' : null)].filter(Boolean).join(' · '),
        tone: short ? ('risk' as const) : ('care' as const),
      };
    }
    case 'place': {
      const p = ev.place;
      const where = p.offKm < 0.8 ? 'by the road' : `${distance(p.offKm, units)} off the road`;
      return {
        icon: PLACE_ICON[p.kind],
        title: p.title,
        detail: [p.description && cap(p.description), where].filter(Boolean).join(' · '),
        tone: 'ink' as const,
      };
    }
  }
}

/**
 * The trip as a story: what you pass, and the moment you pass it. Re-timed live as the departure
 * changes; each clock rolls to its new time, so dragging the window reads like turning a dial.
 */
export function AlongTheWay({ plan, evaluation, story, supply, from, to, units, onFocus }: Readonly<AlongTheWayProps>) {
  const reduce = useReducedMotion();
  const journey = plan.journeys[evaluation.journeyIndex]!;
  const ready = story.status === 'ready';
  const supplyGap =
    supply?.gap && (supply.beyondRange || supply.gap.toKm - supply.gap.fromKm >= NOTABLE_GAP_KM[supply.key])
      ? { key: supply.key, gap: supply.gap, rangeKm: supply.rangeKm }
      : null;
  // Cheap (one pass over ~50 checkpoints), so it's simply rebuilt as the departure moves.
  const events = buildStory(journey, evaluation, ready ? story.places : [], ready ? story.borders : [], supplyGap);

  return (
    <section aria-labelledby="along-heading">
      <h3 id="along-heading" className="mb-3 flex items-baseline justify-between gap-3">
        <span className="title text-ink">
          Along <em>the way</em>
        </span>
        <span className={`truncate text-xs font-normal ${story.status === 'loading' ? 'animate-pulse text-ink-3' : 'text-ink-3'}`}>
          {story.status === 'loading' ? 'Finding places on your road…' : story.status === 'error' ? 'Places unavailable' : 'Timed for your departure'}
        </span>
      </h3>
      <div className="tile relative rounded-[20px] px-2 py-3">
        {/* The road: a rail that draws itself down the list. */}
        <motion.span
          key={`${plan.createdMs}-${journey.id}`}
          aria-hidden
          className="absolute bottom-6 left-[77px] top-6 w-[4px] origin-top bg-[radial-gradient(circle,var(--line)_1.4px,transparent_1.9px)] bg-[length:4px_8px]"
          initial={reduce ? false : { scaleY: 0 }}
          animate={{ scaleY: 1 }}
          transition={{ duration: 0.9, ease: EASE.glide }}
        />
        <ol className="relative">
          <AnimatePresence initial={false}>
            {events.map((ev, i) => {
              const d = describeEvent(ev, from, to, units);
              const at = clockParts(ev.ms, plan.createdMs);
              // Name the day where it changes (and at the start if it isn't today); otherwise show the distance.
              const prevDay = i > 0 ? clockParts(events[i - 1]!.ms, plan.createdMs).day : 'Today';
              const newDay = at.day !== prevDay;
              const key = ev.kind === 'place' ? `p${ev.place.pageId}` : ev.kind === 'border' ? `b${ev.border.to}` : ev.kind === 'weather' ? `w${ev.km}` : ev.kind === 'supply' ? 'supply' : ev.kind === 'pass' ? `x${ev.pass.id}` : ev.kind;
              const color = d.tone === 'risk' && ev.kind === 'weather'
                ? riskVar(ev.level)
                : d.tone === 'risk' && ev.kind === 'pass'
                  ? riskVar(ev.status === 'closed' ? 4 : 3)
                : d.tone === 'care'
                  ? 'var(--risk-1)'
                  : d.tone === 'brand'
                  ? 'var(--brand)'
                  : d.tone === 'sun'
                    ? 'var(--milestone)'
                    : 'var(--ink)';
              const end = ev.kind === 'depart' || ev.kind === 'arrive';
              const RowIcon = d.icon;
              return (
                <motion.li
                  key={key}
                  layout={reduce ? false : 'position'}
                  initial={reduce ? false : { opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0, transition: { ...SPRING.settle, delay: Math.min(i, 10) * 0.04 } }}
                  exit={{ opacity: 0, transition: { duration: 0.15 } }}
                  onMouseEnter={() => onFocus(ev.kind === 'place' ? { lat: ev.place.lat, lng: ev.place.lng } : pointAtKm(journey, ev.km))}
                  onMouseLeave={() => onFocus(null)}
                  onFocus={() => onFocus(ev.kind === 'place' ? { lat: ev.place.lat, lng: ev.place.lng } : pointAtKm(journey, ev.km))}
                  onBlur={() => onFocus(null)}
                  className="grid grid-cols-[60px_24px_1fr] items-start gap-x-2.5 rounded-[14px] px-1 py-2 transition-colors duration-200 hover:bg-sunken"
                >
                  <div className="pt-0.5 text-right">
                    <div className="relative h-[17px] overflow-hidden font-mono text-[12.5px] font-medium tnum text-ink">
                      <AnimatePresence mode="popLayout" initial={false}>
                        <motion.span
                          key={at.time}
                          className="absolute right-0"
                          initial={reduce ? false : { y: '-100%', opacity: 0 }}
                          animate={{ y: '0%', opacity: 1 }}
                          exit={reduce ? { opacity: 0 } : { y: '100%', opacity: 0 }}
                          transition={{ duration: 0.32, ease: EASE.glide }}
                        >
                          {at.time}
                        </motion.span>
                      </AnimatePresence>
                    </div>
                    <div className="font-mono text-[10px] text-ink-3 tnum">
                      {newDay ? at.day : ev.km >= 0.5 ? distance(ev.km, units) : ''}
                    </div>
                  </div>
                  <span
                    className={`relative z-[1] mt-[1px] grid size-6 place-items-center rounded-full ${end ? 'bg-ink text-bg' : 'bg-raised'}`}
                    style={end ? undefined : { color, boxShadow: `inset 0 0 0 1.5px color-mix(in srgb, ${color} 55%, transparent)` }}
                  >
                    <RowIcon size={13} weight={end ? 'fill' : 'duotone'} />
                  </span>
                  <div className="flex min-w-0 items-start gap-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-semibold leading-snug text-ink">
                        {ev.kind === 'place' ? (
                          <a href={wikiUrl(ev.place.title)} target="_blank" rel="noreferrer" className="decoration-line underline-offset-2 hover:underline">
                            {d.title}
                          </a>
                        ) : (
                          d.title
                        )}
                      </div>
                      {d.detail && <div className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-ink-3">{d.detail}</div>}
                    </div>
                    {ev.kind === 'place' && ev.place.thumbnail && (
                      <img
                        src={ev.place.thumbnail}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="size-11 shrink-0 rounded-[12px] object-cover shadow-[inset_0_0_0_1px_var(--line-2)]"
                      />
                    )}
                  </div>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ol>
      </div>
      <p className="mt-2 text-[11px] text-ink-3">
        Places from{' '}
        <a className="underline decoration-line underline-offset-2 hover:text-ink" href="https://www.wikipedia.org" target="_blank" rel="noreferrer">
          Wikipedia
        </a>{' '}
        (CC BY-SA), borders from OpenStreetMap. Sunrise and sunset are worked out for where you’ll be.
      </p>
    </section>
  );
}
