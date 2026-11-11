import { ArrowUpRightIcon, ClockCounterClockwiseIcon } from '@phosphor-icons/react';
import { motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';
import { haversineKm } from '../../domain/journey';
import { MODES } from '../../domain/modes';
import { EXAMPLES } from '../../lib/examples';
import { distance, type UnitSystem } from '../../lib/format';
import { MODE_ICON } from '../../lib/modeIcons';
import { EASE, SPRING } from '../../lib/motion';
import { tripToSearch, type TripRequest } from '../../lib/trip';
import { KineticWords } from '../ui/motion';

interface HeroProps {
  /** The journey composer (it morphs into the plan's header when a trip starts). */
  composer: ReactNode;
  recent: TripRequest[];
  units: UnitSystem;
  onPick: (t: TripRequest) => void;
  /** The brand lockup, placed where the splash hands it over. */
  brand: ReactNode;
  /** Wait for the reveal before the headline types itself in. */
  delay: number;
  /** The lockup is placed once (it carries the splash's shared layout ids). */
  isDesktop: boolean;
}

/**
 * The first screen. The map of the subcontinent is the stage; the question sits over it, the
 * composer under the question, and four real routes to start from as tickets.
 */
export function Hero({ composer, recent, units, onPick, brand, delay, isDesktop }: Readonly<HeroProps>) {
  const reduce = useReducedMotion();
  const after = (s: number) => (reduce ? 0 : delay + s);

  return (
    <motion.section
      aria-labelledby="hero-title"
      className="relative z-20 lg:pointer-events-none lg:absolute lg:inset-0"
      exit={{ opacity: 0, transition: { duration: 0.35, ease: EASE.depart } }}
    >
      {/* Desktop: the land fades under the copy so type always reads, and clears toward the map. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 hidden bg-[linear-gradient(90deg,rgb(var(--scrim)/0.94)_0%,rgb(var(--scrim)/0.82)_34%,rgb(var(--scrim)/0)_62%)] lg:block" />
      {/* பயணம், outlined and oversized, bleeding off the land. The brand's signature, once. */}
      <motion.span
        aria-hidden
        lang="ta"
        className="tamil-outline pointer-events-none absolute -bottom-[0.22em] left-8 hidden select-none text-[clamp(120px,10.5vw,200px)] leading-none lg:block [@media(max-height:900px)]:hidden"
        initial={reduce ? false : { opacity: 0, x: 60 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 1.6, ease: EASE.glide, delay: after(0.5) }}
      >
        பயணம்
      </motion.span>

      {isDesktop && <div className="pointer-events-auto absolute left-10 top-7">{brand}</div>}

      {/* The sheet on phones (the map sits fixed above it); a left-hand column on desktop. */}
      {/*
        Phones: a sheet under the fixed map. Desktop: a full-height left column. Its content centres
        with auto margins (not a transform), so on a short window it starts at the top and scrolls
        instead of overflowing both ends.
      */}
      <div className="rail relative mt-[44dvh] rounded-t-[28px] bg-panel px-4 pb-10 pt-3 shadow-[0_-24px_50px_-28px_rgb(var(--shadow)/0.5)] sm:px-6 md:mx-auto md:max-w-[720px] lg:pointer-events-auto lg:absolute lg:inset-y-0 lg:left-10 lg:mx-0 lg:mt-0 lg:flex lg:w-[min(760px,calc(100vw-500px))] lg:max-w-none lg:flex-col lg:overflow-y-auto lg:overscroll-contain lg:rounded-none lg:bg-transparent lg:px-0 lg:pb-5 lg:pt-[92px] lg:shadow-none short:pt-[76px]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line lg:hidden" aria-hidden />
        {!isDesktop && <div className="mb-5">{brand}</div>}

        <div className="lg:my-auto">
          <h1
            id="hero-title"
            className="display max-w-[15ch] pb-1.5 text-[clamp(36px,9vw,46px)] leading-[1.04] text-ink lg:max-w-none lg:text-[clamp(44px,min(4.9vw,9.4vh),76px)] lg:leading-[1.02]"
          >
            <KineticWords text="Know when to leave," delay={after(0)} />{' '}
            <em className="text-ink-3">
              <KineticWords text="and which way." delay={after(0.32)} stretch={104} />
            </em>
          </h1>
          <motion.p
            className="mt-4 max-w-[46ch] text-[15px] leading-relaxed text-ink-2 [text-wrap:pretty] lg:text-[16px] short:mt-2.5 short:text-[14.5px]"
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...SPRING.settle, delay: after(0.6) }}
          >
            Weather, air, daylight, heat and hill roads, read for the hour you reach each stretch, across every departure in the next two days.
          </motion.p>

          <motion.div
            className="mt-7 short:mt-4"
            initial={reduce ? false : { opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...SPRING.travel, delay: after(0.72) }}
          >
            {composer}
          </motion.div>

          <Tickets recent={recent} units={units} onPick={onPick} delay={after(0.95)} />
        </div>

        <p className="mt-8 max-w-[60ch] shrink-0 text-[11px] leading-relaxed text-ink-3 lg:mt-5 lg:pt-1">
          Guidance, not a guarantee. Check official warnings before you go.
        </p>
      </div>
    </motion.section>
  );
}

/** Starting points as boarding-pass stubs: your recent trips first, then Indian roads, one per way of travelling. */
function Tickets({ recent, units, onPick, delay }: Readonly<{ recent: TripRequest[]; units: UnitSystem; onPick: (t: TripRequest) => void; delay: number }>) {
  const reduce = useReducedMotion();
  const items = [
    ...recent.slice(0, 2).map((t) => ({ title: 'Recent', recent: true, trip: t })),
    ...EXAMPLES.filter((e) => !recent.some((r) => tripToSearch(r) === tripToSearch(e.trip))).map((e) => ({ ...e, recent: false })),
  ].slice(0, 4);

  return (
    <section aria-label="Start from a route" className="mt-7 short:mt-4">
      <ul className="rail -mx-4 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:mx-0 lg:grid lg:grid-cols-4 lg:overflow-visible lg:px-0">
        {items.map(({ title, trip, recent: isRecent }, i) => {
          const Icon = MODE_ICON[trip.mode];
          const apart = haversineKm([trip.from.lng, trip.from.lat], [trip.to.lng, trip.to.lat]);
          return (
            <motion.li
              key={tripToSearch(trip)}
              className="w-[200px] shrink-0 snap-start lg:w-auto"
              initial={reduce ? false : { opacity: 0, y: 18, rotate: -1.5 }}
              animate={{ opacity: 1, y: 0, rotate: 0 }}
              transition={{ ...SPRING.settle, delay: delay + i * 0.07 }}
            >
              <button
                type="button"
                onClick={() => onPick(trip)}
                aria-label={`Plan ${trip.from.name} to ${trip.to.name} by ${MODES[trip.mode].label.toLowerCase()}`}
                className="ticket press group flex h-full w-full flex-col rounded-[14px] bg-raised p-3.5 text-left shadow-[inset_0_0_0_1px_var(--line-2)] hover:-translate-y-1"
              >
                <span className="flex items-center justify-between gap-2 text-ink-3">
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-medium">
                    {isRecent ? <ClockCounterClockwiseIcon size={13} weight="bold" /> : <Icon size={14} weight="fill" className="shrink-0" />}
                    <span className="truncate">{isRecent ? `Recent · ${MODES[trip.mode].label}` : MODES[trip.mode].label}</span>
                  </span>
                  <span className="shrink-0 font-mono text-[10.5px] tnum text-ink-3">{distance(apart, units, 0)}</span>
                </span>
                <span className="mt-4 block text-[14px] font-semibold leading-tight tracking-[-0.01em] text-ink">
                  {trip.from.name}
                  <span className="mx-1.5 inline-block text-ink-3">→</span>
                  {trip.to.name}
                </span>
                {/* The tear line: a row of pulli, then the stub. */}
                <span aria-hidden className="mt-auto block pb-3 pt-3 short:hidden">
                  <span className="block h-[3px] bg-[radial-gradient(circle,var(--line)_1.2px,transparent_1.6px)] bg-[length:7px_3px]" />
                </span>
                <span className="flex items-center justify-between gap-2 short:hidden">
                  <span className="truncate text-[11.5px] text-ink-2">{isRecent ? 'Plan it again' : title}</span>
                  <ArrowUpRightIcon size={14} weight="bold" className="shrink-0 text-ink-3 transition-transform duration-300 ease-[var(--ease-glide)] group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-ink" />
                </span>
              </button>
            </motion.li>
          );
        })}
      </ul>
    </section>
  );
}
