import { motion, useReducedMotion, type Variants } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PhotoPlace, PlacePhoto } from '../../api/photos';
import { verdictAt } from '../../domain/answer';
import { bestMonthsText, roadTraits } from '../../domain/fingerprint';
import type { Lens } from '../../domain/lenses';
import { pauseAdvice, type PauseAdvice } from '../../domain/pause';
import { readCrossings } from '../../domain/rivers';
import { sinceLine } from '../../domain/since';
import { supplyFor, type Supply } from '../../domain/supply';
import type { Verdict } from '../../domain/verdict';
import type { Evaluation, Plan } from '../../domain/window';
import type { HazardsState } from '../../hooks/useHazards';
import { usePhotos } from '../../hooks/usePhotos';
import type { RiversState } from '../../hooks/useRivers';
import type { SeasonState } from '../../hooks/useSeason';
import type { StopsState } from '../../hooks/useStops';
import type { StoryState } from '../../hooks/useStory';
import type { UnitSystem } from '../../lib/format';
import { tripKey } from '../../lib/lastSeen';
import { EASE, SPRING } from '../../lib/motion';
import { rememberRoad } from '../../lib/recentRoads';
import type { TripRequest } from '../../lib/trip';
import type { MapFocus } from '../map/RouteMap';
import { DepartureStrip } from '../timeline/DepartureStrip';
import { PauseCard } from '../trip/PauseCard';
import { RouteList } from '../trip/RouteList';
import { SeasonPlanner } from '../trip/SeasonPlanner';
import { Answer } from './Answer';
import { publishTraits, readSince } from './roadMemory';
import { RoadStrip } from './RoadStrip';
import type { ReachState } from './useReach';

export interface PlanPanelsProps {
  plan: Plan;
  verdict: Verdict;
  evaluation: Evaluation;
  offset: number;
  journeyIndex: number;
  onOffset: (offset: number) => void;
  onSelectJourney: (i: number) => void;
  onReset: () => void;
  lens: Lens;
  onLens: (lens: Lens) => void;
  stops: StopsState;
  supply: Supply | null;
  story: StoryState;
  /** Official alerts (GDACS) touching the selected route. */
  hazards: HazardsState;
  /** Month by month, from climate averages: when this road is usually at its best. */
  season: SeasonState;
  /** Rivers the selected route crosses, with their forecast flow. */
  rivers: RiversState;
  trip: TripRequest | null;
  units: UnitSystem;
  /** Whether the road reaches the places asked for (worked out once, in App). */
  reach: ReachState | null;
  /** The time-distance chart, shown inline on phones (it docks beside the map on desktop). */
  inlineChart: ReactNode | null;
  /** Desktop: the departure scrubber lives in the map's dock, so the panel skips it. */
  docked: boolean;
  /** Point the map at a place the panel is talking about. */
  onFocus: (at: MapFocus | null) => void;
  /** Re-read the forecast (bypassing the cache) for the same trip. */
  onRefresh: () => void;
  /** The suggested break shown on the map and timeline, if any, and the switch for it. */
  shownBreak: PauseAdvice | null;
  onShowBreak: (advice: PauseAdvice | null) => void;
  /** Where the playhead is (preview or route hover), km along the selected route; null when none. */
  playheadKm: number | null;
  /** The strip reports the km under its reading line while it's in view; null when it's out of view. */
  onReadingKm: (km: number | null) => void;
  /** Start the "Preview the drive" playback, and whether it is running. */
  onPreview: () => void;
  previewing: boolean;
}

type SectionId = 'answer' | 'when' | 'road' | 'season';
const NO_PHOTOS: ReadonlyMap<string, PlacePhoto> = new Map();
const LABEL: Record<SectionId, string> = { answer: 'Answer', when: 'When', road: 'Road', season: 'Season' };

/** Layers arrive once per plan, gently: opacity and 8 px. */
const rise: Variants = { hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0, transition: SPRING.settle } };
const stagger: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.06, delayChildren: 0.04 } } };

/**
 * Everything about a ready plan, in four layers: the answer (with the worth-it break as its
 * alternative), when to leave (phones; desktop has the dock), the road as you'll drive it, and
 * another month. A sticky bar of at most four chips tracks where you are.
 */
export default function PlanPanels(p: Readonly<PlanPanelsProps>) {
  const { plan, evaluation, units, trip, journeyIndex } = p;
  const journey = plan.journeys[journeyIndex]!;
  const verdict = useMemo(() => verdictAt(plan, evaluation, units), [plan, evaluation, units]);
  const reach = p.reach;
  const storyReady = p.story.status === 'ready' ? p.story : null;
  const places = useMemo(() => storyReady?.places ?? [], [storyReady]);
  const borders = useMemo(() => storyReady?.borders ?? [], [storyReady]);

  // The worth-it break for the departure on screen, at a story place when one fits.
  const supplyStops = p.supply?.stops;
  const breakAdvice = useMemo(() => {
    const a = pauseAdvice(plan, evaluation.journeyIndex, evaluation.offset, supplyStops ?? [], places);
    // A break that makes you miss your "arrive by" isn't advice.
    return a && (plan.deadlineMs === null || a.paused.arriveMs <= plan.deadlineMs) ? a : null;
  }, [plan, evaluation.journeyIndex, evaluation.offset, supplyStops, places]);

  const photoPlaces = useMemo<PhotoPlace[]>(
    () => places.map((pl) => ({ key: String(pl.pageId), title: pl.title, wikidata: pl.wikidata ?? null, image: pl.image ?? null, lat: pl.lat, lng: pl.lng })),
    [places],
  );
  const photosState = usePhotos(photoPlaces, Boolean(storyReady));
  const photos = photosState.status === 'ready' ? photosState.photos : NO_PHOTOS;

  const shown = p.shownBreak ? p.shownBreak.paused : evaluation;
  const crossings = p.rivers.status === 'ready' ? p.rivers.crossings : null;
  const riverReadings = useMemo(() => (crossings ? readCrossings(crossings, shown, plan.createdMs) : []), [crossings, shown, plan.createdMs]);

  const since = useSince(plan, trip, p.verdict, units);
  useRoadMemory(p, journey);

  const rec = plan.evaluations[plan.recommended.journeyIndex]![plan.recommended.offset]!;
  const passShut = evaluation.readings.some((r) => r.checkpoint.passId && r.assessment?.levels.closure === 4);
  const seasonMatters = rec.worst >= 3 || passShut;
  const pick = usePick(p);

  const sections: SectionId[] = p.docked ? ['answer', 'road', 'season'] : ['answer', 'when', 'road', 'season'];
  const active = useActiveSection(plan.createdMs, sections);
  const unreachable = Boolean(reach?.sentence);
  const nearName = reach?.near ?? null;

  const season = (
    <Layer id="season">
      <SeasonPlanner plan={plan} evaluation={evaluation} season={p.season} units={units} onFocus={p.onFocus} matters={seasonMatters} />
    </Layer>
  );

  return (
    <div>
      <SectionNav active={active} sections={sections} />
      <motion.div key={plan.createdMs} variants={stagger} initial="hidden" animate="show" className="space-y-8 pt-2">
        <Layer id="answer">
          <Answer
            plan={plan}
            evaluation={evaluation}
            verdict={verdict}
            units={units}
            trip={trip}
            reach={reach}
            since={since}
            hazards={p.hazards}
            story={p.story}
            breakAdvice={breakAdvice}
            onShowBreak={p.onShowBreak}
            onFocus={p.onFocus}
            onReset={p.onReset}
            onPick={pick}
            onRefresh={p.onRefresh}
            showPreview={!p.docked}
            onPreview={p.onPreview}
            previewing={p.previewing}
          />
          {breakAdvice && !unreachable && (
            <PauseCard
              advice={breakAdvice}
              plan={plan}
              units={units}
              destination={trip?.to.name ?? ''}
              photo={breakAdvice.place ? photos.get(String(breakAdvice.place.pageId)) ?? null : null}
              onFocus={p.onFocus}
              shown={p.shownBreak !== null}
              onShow={p.onShowBreak}
            />
          )}
        </Layer>
        {seasonMatters && season}
        {!p.docked && (
          <Layer id="when">
            {/* The departure strip carries its own "When to leave" title. */}
            <div className="space-y-4">
              <DepartureStrip plan={plan} journeyIndex={journeyIndex} offset={p.offset} onOffset={p.onOffset} units={units} />
              {p.inlineChart && <div className="h-[300px]">{p.inlineChart}</div>}
              <RouteList plan={plan} offset={p.offset} journeyIndex={journeyIndex} onSelect={p.onSelectJourney} units={units} />
            </div>
          </Layer>
        )}
        <Layer id="road">
          {p.docked && plan.journeys.length > 1 && (
            <div className="mb-8">
              <RouteList plan={plan} offset={p.offset} journeyIndex={journeyIndex} onSelect={p.onSelectJourney} units={units} />
            </div>
          )}
          <RoadStrip
            plan={plan}
            evaluation={shown}
            journey={journey}
            from={trip?.from.name ?? 'the start'}
            to={trip?.to.name ?? 'the destination'}
            endTitle={unreachable ? `The road ends${nearName ? ` near ${nearName}` : ''}` : undefined}
            units={units}
            places={places}
            borders={borders}
            storyLoading={p.story.status === 'loading'}
            supply={p.supply}
            rivers={riverReadings}
            pause={p.shownBreak}
            photos={photos}
            lens={p.lens}
            onLens={p.onLens}
            onFocus={p.onFocus}
            playheadKm={p.playheadKm}
            onReadingKm={p.onReadingKm}
            onPreview={p.onPreview}
            previewing={p.previewing}
          />
        </Layer>
        {!seasonMatters && season}
      </motion.div>
    </div>
  );
}

function Layer({ id, children }: Readonly<{ id: SectionId; children: ReactNode }>) {
  return (
    <motion.section id={`plan-${id}`} data-plan-section={id} tabIndex={-1} variants={rise} className="scroll-mt-20 outline-none">
      {children}
    </motion.section>
  );
}

/**
 * Select a departure and a route together. The app's setters each start from the selection as it
 * was rendered, so when both change, the route is pinned first and the hour set once that's in.
 */
function usePick(p: Readonly<PlanPanelsProps>) {
  const latest = useRef(p);
  useEffect(() => {
    latest.current = p;
  });
  return useCallback((offset: number, journeyIndex: number) => {
    const cur = latest.current;
    if (journeyIndex === cur.journeyIndex) return cur.onOffset(offset);
    if (offset === cur.offset) return cur.onSelectJourney(journeyIndex);
    cur.onSelectJourney(journeyIndex);
    requestAnimationFrame(() => requestAnimationFrame(() => latest.current.onOffset(offset)));
  }, []);
}

/** "Since yesterday 9:10 PM: ..." from the snapshot stored before this plan, read once per plan. */
function useSince(plan: Plan, trip: TripRequest | null, verdict: Verdict, units: UnitSystem): string | null {
  // `readSince` is idempotent per plan (StrictMode's double render reads the stored snapshot once,
  // then saves this plan's), so it's safe to derive here.
  const read = useMemo(() => (trip ? readSince(plan, trip, verdict.tone) : null), [plan, trip, verdict.tone]);
  if (!read?.prev) return null;
  return sinceLine(read.prev, read.now, units, plan.createdMs);
}

/**
 * The road's traits, for the header's kolam and the home's "Your roads": worked out from the plan,
 * and filled in as rivers, borders, stops and the season load. Read at the recommended departure,
 * so scrubbing doesn't redraw the kolam.
 */
function useRoadMemory(p: Readonly<PlanPanelsProps>, journey: Plan['journeys'][number]) {
  const { plan, trip, journeyIndex, stops, rivers, season, story } = p;
  const recAt = plan.evaluations[journeyIndex]![plan.recommended.offset]!;
  const recSupply = useMemo(
    () => (trip && stops.status === 'ready' ? supplyFor(plan, recAt, stops.stops, trip.mode, trip.evRangeKm ?? null) : null),
    [plan, recAt, stops, trip],
  );
  // Plain values first: the loading states are fresh objects on every render, the counts aren't.
  const riverCount = rivers.status === 'ready' ? rivers.crossings.length : null;
  const borderCount = story.status === 'ready' ? story.borders.length : null;
  const bestMonths = season.status === 'ready' && season.journeyId === journey.id ? bestMonthsText(season.outlook) : null;
  const gapKm = recSupply ? (recSupply.gap ? recSupply.gap.toKm - recSupply.gap.fromKm : 0) : null;
  const traits = useMemo(
    () => roadTraits(journey, { evaluation: recAt, rivers: riverCount, borders: borderCount, bestMonths, supplyGapKm: gapKm }),
    [journey, recAt, riverCount, borderCount, bestMonths, gapKm],
  );
  const best = plan.recommended.journeyIndex;
  useEffect(() => {
    if (!trip) return;
    publishTraits(tripKey(trip), traits);
    // Only the recommended road is "your road"; trying another route doesn't replace it.
    if (journeyIndex === best) rememberRoad(trip, traits);
  }, [trip, traits, journeyIndex, best]);
}

/**
 * Which layer is under the reading line (30% down whatever scrolls). Once the scroller hits its
 * end, the last layer is active, so short final layers still light their chip.
 */
function useActiveSection(planKey: number, sections: readonly SectionId[]): SectionId {
  const [active, setActive] = useState<SectionId>('answer');
  const key = sections.join(',');
  useEffect(() => {
    const ids = key.split(',') as SectionId[];
    const first = document.querySelector<HTMLElement>('[data-plan-section]');
    const scroller = scrollParent(first);
    const target: HTMLElement | Window = scroller ?? window;
    let raf = 0;
    const read = () => {
      raf = 0;
      const top = scroller ? scroller.getBoundingClientRect().top : 0;
      const h = scroller ? scroller.clientHeight : window.innerHeight;
      const atEnd = scroller
        ? scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4
        : window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4;
      const line = top + h * 0.3;
      let current: SectionId = ids[0]!;
      for (const id of ids) {
        const el = document.getElementById(`plan-${id}`);
        if (el && el.getBoundingClientRect().top <= line) current = id;
      }
      if (atEnd) {
        // At the end, the lowest layer that's in view wins.
        const visible = ids.filter((id) => {
          const r = document.getElementById(`plan-${id}`)?.getBoundingClientRect();
          return r && r.top < top + h;
        });
        current = visible[visible.length - 1] ?? current;
      }
      setActive(current);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    read();
    target.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      target.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [planKey, key]);
  return sections.includes(active) ? active : sections[0]!;
}

function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight + 1) return p;
  }
  return null;
}

/** Move whatever scrolls the plan so a layer's top sits under the sticky bar; nothing else moves. */
function scrollToLayer(id: SectionId, reduce: boolean) {
  const el = document.getElementById(`plan-${id}`);
  if (!el) return;
  const nav = document.querySelector<HTMLElement>('[data-plan-nav]');
  const offset = (nav?.offsetHeight ?? 0) + 8;
  const scroller = scrollParent(el);
  const behavior: ScrollBehavior = reduce ? 'auto' : 'smooth';
  if (scroller) {
    scroller.scrollTo({ top: scroller.scrollTop + el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - offset, behavior });
  } else {
    window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - offset, behavior });
  }
  el.focus({ preventScroll: true });
}

function SectionNav({ active, sections }: Readonly<{ active: SectionId; sections: readonly SectionId[] }>) {
  const reduce = Boolean(useReducedMotion());
  const bar = useRef<HTMLDivElement>(null);

  // Keep the active chip in view on narrow panels, moving only the chip bar.
  useEffect(() => {
    const b = bar.current;
    const chip = b?.querySelector<HTMLElement>(`[data-chip="${active}"]`);
    if (!b || !chip) return;
    const left = chip.offsetLeft - (b.clientWidth - chip.offsetWidth) / 2;
    b.scrollTo({ left: Math.max(0, left), behavior: reduce ? 'auto' : 'smooth' });
  }, [active, reduce]);

  return (
    <nav aria-label="Plan sections" data-plan-nav className="sticky top-0 z-20 -mx-4 bg-panel px-4 pb-2 pt-2 shadow-[0_1px_0_0_var(--line-2)] sm:-mx-5 sm:px-5">
      <div ref={bar} className="rail flex gap-1 overflow-x-auto rounded-full bg-sunken p-1 shadow-[inset_0_0_0_1px_var(--line-2)]">
        {sections.map((s) => {
          const on = s === active;
          return (
            <button
              key={s}
              type="button"
              data-chip={s}
              aria-current={on ? 'true' : undefined}
              onClick={() => scrollToLayer(s, reduce)}
              className={`press relative min-h-11 flex-1 shrink-0 rounded-full px-3.5 text-[13px] font-medium ${on ? 'text-bg' : 'text-ink-2 hover:text-ink'}`}
            >
              {on && (
                <motion.span
                  layoutId="plan-nav-pill"
                  className="absolute inset-0 rounded-full bg-ink"
                  transition={reduce ? { duration: 0 } : { ...SPRING.snap, ease: EASE.glide }}
                  aria-hidden
                />
              )}
              <span className="relative">{LABEL[s]}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
