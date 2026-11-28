import { motion, useReducedMotion } from 'motion/react';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { EASE, SPRING } from '../../lib/motion';
import { loadRoads, type RecentRoad } from '../../lib/recentRoads';
import type { UnitSystem } from '../../lib/format';
import type { TripRequest } from '../../lib/trip';
import { KineticWords } from '../ui/motion';
import { Starts } from './Starts';

interface HeroProps {
  /** The journey composer (it morphs into the plan's header when a trip starts). */
  composer: ReactNode;
  /** Trips started in this browser (older entries may have no kolam traits yet). */
  recent: TripRequest[];
  units: UnitSystem;
  onPick: (t: TripRequest) => void;
  /** The brand lockup, placed where the splash hands it over. */
  brand: ReactNode;
  /** Wait for the reveal before the headline types itself in. */
  delay: number;
  /** The lockup is placed once (it carries the splash's shared layout ids). */
  isDesktop: boolean;
  /** Roads planned before, with their kolam traits. Read from this browser when not given. */
  roads?: RecentRoad[];
}

/**
 * The desktop scrim: the land fades under the copy column (its right edge is `--col`), stays nearly
 * opaque across it, then clears toward the map, so map labels never run through the type.
 */
const SCRIM: CSSProperties = {
  ['--col' as string]: 'calc(40px + min(760px, 100vw - 500px))',
  background: [
    'linear-gradient(90deg,',
    'rgb(var(--scrim) / 0.96) 0,',
    'rgb(var(--scrim) / 0.92) calc(var(--col) - 40px),',
    'rgb(var(--scrim) / 0.6) calc(var(--col) + 60px),',
    'rgb(var(--scrim) / 0) calc(var(--col) + 260px))',
  ].join(' '),
};

/**
 * The first screen. The map of the subcontinent is the stage; the question sits over it, the
 * composer under the question, then your roads (each with its kolam) and a few real ones to try.
 *
 * On phones it's a sheet under the fixed map, tightened so "Find my window" is on screen without
 * scrolling on a 360 by 740 phone; desktop is a full-height column over a scrim.
 */
export function Hero({ composer, recent, units, onPick, brand, delay, isDesktop, roads: given }: Readonly<HeroProps>) {
  const reduce = useReducedMotion();
  const after = (s: number) => (reduce ? 0 : delay + s);
  const [stored] = useState(() => (given ? [] : loadRoads()));
  const roads = given ?? stored;

  return (
    <motion.section
      aria-labelledby="hero-title"
      className="relative z-20 lg:pointer-events-none lg:absolute lg:inset-0"
      exit={{ opacity: 0, transition: { duration: 0.35, ease: EASE.depart } }}
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 hidden lg:block" style={SCRIM} />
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

      {/*
        Phones: a sheet under the fixed map. Desktop: a full-height left column. Its content centres
        with auto margins (not a transform), so on a short window it starts at the top and scrolls
        instead of overflowing both ends.
      */}
      <div className="rail relative mt-[44dvh] rounded-t-[28px] bg-panel px-4 pb-10 pt-2 shadow-[0_-24px_50px_-28px_rgb(var(--shadow)/0.5)] sm:px-6 md:mx-auto md:max-w-[720px] lg:pointer-events-auto lg:absolute lg:inset-y-0 lg:left-10 lg:mx-0 lg:mt-0 lg:flex lg:w-[min(760px,calc(100vw-500px))] lg:max-w-none lg:flex-col lg:overflow-y-auto lg:overscroll-contain lg:[mask-image:linear-gradient(to_bottom,black_calc(100%-36px),transparent)] lg:rounded-none lg:bg-transparent lg:px-0 lg:pb-5 lg:pt-[96px] lg:shadow-none short:pt-[80px]">
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-line lg:hidden" aria-hidden />
        {!isDesktop && <div className="mb-3 flex min-h-11 items-center md:mb-6">{brand}</div>}

        <div className="lg:my-auto">
          <h1
            id="hero-title"
            className="display max-w-[17ch] pb-1 text-[clamp(27px,7.4vw,34px)] leading-[1.05] text-ink md:max-w-none md:text-[52px] md:leading-[1.03] lg:max-w-none lg:text-[clamp(44px,min(5.2vw,9vh),84px)] lg:leading-[1.02]"
          >
            <KineticWords text="Know when to leave," delay={after(0)} />{' '}
            <em className="text-ink-3">
              <KineticWords text="and which way." delay={after(0.32)} stretch={104} />
            </em>
          </h1>
          <motion.p
            className="mt-2 max-w-[44ch] text-[14.5px] leading-snug text-ink-2 [text-wrap:pretty] md:mt-4 md:text-[15px] md:leading-relaxed lg:max-w-[46ch] lg:text-[16px] short:mt-2.5 short:text-[15px] [@media(max-height:760px)_and_(max-width:1023px)]:hidden"
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...SPRING.settle, delay: after(0.6) }}
          >
            <span className="md:hidden">Weather, air and hill roads, read for the hour you reach each stretch.</span>
            <span className="hidden md:inline">
              Weather, air, daylight, heat and hill roads, read for the hour you reach each stretch, across every departure in the next two days.
            </span>
          </motion.p>

          <motion.div
            className="mt-4 md:mt-7 short:mt-4"
            initial={reduce ? false : { opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...SPRING.travel, delay: after(0.72) }}
          >
            {composer}
          </motion.div>

          <Starts roads={roads} recent={recent} units={units} onPick={onPick} delay={after(0.95)} />
        </div>

        <p className="mt-8 max-w-[60ch] shrink-0 text-[12px] leading-relaxed text-ink-3 lg:mt-5 lg:pt-1">
          Guidance, not a guarantee. Check official warnings before you go.
        </p>
      </div>
    </motion.section>
  );
}
