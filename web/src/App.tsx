import { XIcon } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrandReplay } from './components/brand/BrandReplay';
import { Splash } from './components/brand/Splash';
import { Hero } from './components/home/Hero';
import type { MapFocus, MapPadding } from './components/map/RouteMap';
import { JourneyHeader } from './components/plan/JourneyHeader';
import { PlanError, PlanLoader } from './components/plan/PlanStatus';
import { Settings } from './components/shell/Settings';
import { TripForm } from './components/trip/TripForm';
import { Wordmark } from './components/ui/Wordmark';
import type { Lens } from './domain/lenses';
import { supplyFor } from './domain/supply';
import { verdictFor } from './domain/verdict';
import { bestRouteAt, evaluate, type Plan } from './domain/window';
import type { PauseAdvice } from './domain/pause';
import { useHazards } from './hooks/useHazards';
import { useMediaQuery } from './hooks/useMediaQuery';
import { usePlan } from './hooks/usePlan';
import { useStops } from './hooks/useStops';
import { useRivers } from './hooks/useRivers';
import { useSeason } from './hooks/useSeason';
import { useStory } from './hooks/useStory';
import { useViewport } from './hooks/useViewport';
import { shouldPlayIntro } from './lib/brand';
import { defaultUnits, type UnitSystem } from './lib/format';
import { DOCK_H, GAP, JOURNEY_SURFACE, PANEL_W, SHEET_TOP } from './lib/layout';
import { EASE, SPRING } from './lib/motion';
import { saveTrip } from './lib/offline';
import { whenCorridorReady } from './lib/rememberCorridor';
import { loadRecent, saveRecent, tripFromSearch, tripToSearch, type TripRequest } from './lib/trip';
import { sfx } from './sound';
import { weather } from './weather';

// Plan screens and the chart aren't needed for the first paint: they load when planning starts.
const loadPanels = () => import('./components/plan/PlanPanels');
const loadTripView = () => import('./components/timeline/TripView');
const loadDock = () => import('./components/timeline/TimeDock');
const PlanPanels = lazy(loadPanels);
// The map engine (Leaflet, MapLibre and the basemap style) is the heaviest part of the app. It starts
// loading at once and arrives while the splash plays, so the first paint only waits for the shell.
const RouteMap = lazy(() => import('./components/map/RouteMap').then((m) => ({ default: m.RouteMap })));
const TripView = lazy(() => loadTripView().then((m) => ({ default: m.TripView })));
const TimeDock = lazy(() => loadDock().then((m) => ({ default: m.TimeDock })));

const initialTrip = tripFromSearch(window.location.search);
/** Decided once per page load (StrictMode double-renders must not replay or skip it). */
const PLAY_INTRO = shouldPlayIntro();
const TEMP_Q = new URLSearchParams(window.location.search);
const TEMP_PH = TEMP_Q.get('ph');
const TEMP_FOLLOW = TEMP_Q.get('follow') === '1';
const TEMP_SKY = TEMP_Q.get('sky') as 'night' | null;


export default function App() {
  const reduce = useReducedMotion();
  const { state, run } = usePlan();
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const viewport = useViewport();
  const [units, setUnits] = useState<UnitSystem>(defaultUnits);
  const [recent, setRecent] = useState<TripRequest[]>(() => (initialTrip ? saveRecent(initialTrip) : loadRecent()));
  const [editing, setEditing] = useState(!initialTrip);
  const [formKey, setFormKey] = useState(0);
  const [lens, setLens] = useState<Lens>('all');
  const [intro, setIntro] = useState(PLAY_INTRO);
  const [handoff, setHandoff] = useState(PLAY_INTRO);
  const [dockOpen, setDockOpen] = useState(false);
  const [TEMP_HOVER, setTempHover] = useState<number | null>(null);

  const plan = state.status === 'ready' ? state.plan : null;
  const trip = state.status === 'idle' ? initialTrip : state.trip;
  const idle = state.status === 'idle';

  // Selection belongs to one plan: a new plan starts at its recommendation without an effect.
  const [selection, setSelection] = useState<{ plan: Plan | null; offset: number; pinned: number | null }>({
    plan: null,
    offset: 0,
    pinned: null,
  });
  const current = selection.plan === plan ? selection : { plan, offset: plan?.recommended.offset ?? 0, pinned: null };
  const { offset, pinned } = current;
  const setOffset = (o: number) => setSelection({ ...current, offset: o });
  const setPinned = (p: number | null) => setSelection({ ...current, pinned: p });

  // What the panel is pointing at on the map; it belongs to one plan too.
  const [focusFor, setFocusFor] = useState<{ plan: Plan | null; at: MapFocus | null }>({ plan: null, at: null });
  const focus = focusFor.plan === plan ? focusFor.at : null;
  const onFocus = useCallback((at: MapFocus | null) => setFocusFor({ plan, at }), [plan]);

  const start = useCallback(
    (t: TripRequest) => {
      void loadPanels();
      void loadTripView();
      void loadDock();
      window.history.replaceState(null, '', tripToSearch(t));
      setRecent(saveRecent(t));
      setEditing(false);
      sfx.depart();
      void run(t);
    },
    [run],
  );

  // A shared link opens straight into its plan.
  useEffect(() => {
    if (initialTrip) {
      void loadPanels();
      void loadTripView();
      void loadDock();
      void run(initialTrip);
    }
  }, [run]);

  const journeyIndex = plan
    ? pinned ?? (offset === plan.recommended.offset ? plan.recommended.journeyIndex : bestRouteAt(plan, offset))
    : 0;
  const evaluation = plan?.evaluations[journeyIndex]?.[offset] ?? null;
  // A suggested break, shown on the map and the timeline: only for the departure it was worked out for.
  const [breakFor, setBreakFor] = useState<{ plan: Plan | null; journeyIndex: number; offset: number; advice: PauseAdvice } | null>(null);
  const shownBreak = breakFor && breakFor.plan === plan && breakFor.journeyIndex === journeyIndex && breakFor.offset === offset ? breakFor.advice : null;
  const onShowBreak = useCallback(
    (advice: PauseAdvice | null) => setBreakFor(advice ? { plan, journeyIndex, offset, advice } : null),
    [plan, journeyIndex, offset],
  );
  const mapEvaluation = useMemo(
    () => (plan && shownBreak ? evaluate(plan, journeyIndex, offset, shownBreak.paused.pause) : evaluation),
    [plan, shownBreak, journeyIndex, offset, evaluation],
  );
  const stops = useStops(plan?.journeys[journeyIndex] ?? null, trip?.mode ?? 'car', plan?.createdMs ?? 0);
  // Re-read at every departure: which pumps and dhabas are open when you'll actually reach them.
  const supply = useMemo(
    () => (plan && evaluation && stops.status === 'ready' ? supplyFor(plan, evaluation, stops.stops, trip?.mode ?? 'car', trip?.evRangeKm ?? null) : null),
    [plan, evaluation, stops, trip?.mode, trip?.evRangeKm],
  );
  const story = useStory(plan?.journeys[journeyIndex] ?? null, plan?.createdMs ?? 0);
  const storyPlaces = story.status === 'ready' ? story.places : [];
  const hazards = useHazards(plan, journeyIndex);
  const season = useSeason(plan, journeyIndex);
  const rivers = useRivers(plan, journeyIndex);
  const verdict = useMemo(() => (plan ? verdictFor(plan, units) : null), [plan, units]);
  // The plan's answer, heard once per plan: it sounds like its verdict.
  const announced = useRef<Plan | null>(null);
  useEffect(() => {
    if (!plan || !verdict || announced.current === plan) return;
    announced.current = plan;
    sfx.ready(verdict.tone);
  }, [plan, verdict]);
  useEffect(() => {
    if (state.status === 'error') sfx.error();
  }, [state.status]);
  const loadingTrip = state.status === 'loading' ? state.trip : null;
  const pending = useMemo(() => (loadingTrip ? { from: loadingTrip.from, to: loadingTrip.to } : null), [loadingTrip]);
  const ends = useMemo(
    () => (trip && !idle ? { from: trip.from.name, to: trip.to.name, via: (trip.via ?? []).map((v) => ({ name: v.name, lat: v.lat, lng: v.lng })) } : null),
    [trip, idle],
  );

  const hasPlan = Boolean(plan);
  const dockH = dockOpen ? DOCK_H.expanded : DOCK_H.collapsed;
  const heroW = Math.min(760, viewport.w - 500);
  const padding = useMemo<MapPadding>(() => {
    if (!isDesktop) return { topLeft: [28, 76], bottomRight: [28, Math.round(viewport.h * (1 - SHEET_TOP)) + 36] };
    if (idle) return { topLeft: [heroW + 120, 60], bottomRight: [70, 60] };
    return { topLeft: [PANEL_W + GAP + 48, 80], bottomRight: [80, hasPlan ? dockH + GAP + 48 : 48] };
  }, [isDesktop, idle, hasPlan, dockH, heroW, viewport.h]);
  const controls = useMemo(
    () => (isDesktop ? { right: GAP, bottom: hasPlan ? dockH + GAP * 2 : GAP * 2 } : { right: 12, top: 12 }),
    [isDesktop, hasPlan, dockH],
  );

  const pick = (t: TripRequest) => {
    setFormKey((k) => k + 1);
    start(t);
  };
  const replayIntro = () => {
    setHandoff(true);
    setIntro(true);
  };

  const brand = intro ? (
    <span className="invisible" aria-hidden>
      <Wordmark />
    </span>
  ) : (
    <BrandReplay onReplay={replayIntro}>
      <Wordmark shared={handoff} />
    </BrandReplay>
  );

  const composer = (
    <motion.div layoutId={JOURNEY_SURFACE} transition={SPRING.travel}>
      <TripForm key={formKey} variant="wide" initial={trip} busy={false} units={units} onSubmit={start} />
    </motion.div>
  );

  return (
    <div className="relative flow-root min-h-dvh lg:h-dvh lg:overflow-hidden">
      <a
        href={idle ? '#hero-title' : '#planner'}
        className="sr-only z-40 rounded-lg bg-ink px-3 py-2 text-sm text-bg focus:not-sr-only focus:absolute focus:left-3 focus:top-3"
      >
        Skip to the planner
      </a>

      {/* The land. After the reveal it settles under you, easing from a slight zoom to rest. */}
      <motion.main
        className="fixed inset-0 z-0 h-dvh lg:absolute lg:h-auto"
        initial={PLAY_INTRO ? { scale: 1.08 } : false}
        animate={{ scale: intro ? 1.08 : 1 }}
        transition={{ duration: 1.4, ease: EASE.glide }}
      >
        <Suspense fallback={null}>
        <RouteMap
          plan={plan}
          evaluation={mapEvaluation}
          breakAt={shownBreak}
          pending={pending}
          onSelectJourney={setPinned}
          units={units}
          padding={padding}
          lens={lens}
          stops={supply?.stops ?? []}
          places={storyPlaces}
          ends={ends}
          focus={focus}
          controls={controls}
          playhead={TEMP_HOVER !== null ? { km: TEMP_HOVER } : TEMP_PH ? { km: +TEMP_PH, follow: TEMP_FOLLOW } : null}
          onRouteHover={setTempHover}
          skyTone={TEMP_SKY}
        />
        </Suspense>
      </motion.main>

      <AnimatePresence>
        {idle && !intro && <Hero key="hero" composer={composer} recent={recent} units={units} onPick={pick} brand={brand} delay={0.1} isDesktop={isDesktop} />}
      </AnimatePresence>

      <AnimatePresence>
        {!idle && (
          <motion.aside
            key="planner"
            id="planner"
            aria-label="Your journey"
            initial={reduce || intro ? false : { opacity: 0, x: isDesktop ? -28 : 0, y: isDesktop ? 0 : 40 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            transition={SPRING.travel}
            className="relative z-20 mt-[44dvh] flex flex-col rounded-t-[28px] bg-panel shadow-[0_-24px_50px_-28px_rgb(var(--shadow)/0.5)] md:mx-auto md:w-full md:max-w-[720px] lg:glass lg:absolute lg:bottom-4 lg:left-4 lg:top-4 lg:mt-0 lg:mx-0 lg:w-[420px] lg:max-w-none lg:rounded-[28px] lg:bg-transparent"
          >
            <header className="px-4 pb-3 pt-3 sm:px-5 lg:pt-5">
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line lg:hidden" aria-hidden />
              <div className="flex min-h-11 items-center justify-between">{brand}</div>
            </header>

            <div className="flex-1 space-y-5 px-4 pb-6 pt-1 sm:px-5 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:[mask-image:linear-gradient(to_bottom,black_calc(100%-32px),transparent)]">
              {editing || !trip ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="title text-ink">
                      Change <em>the trip</em>
                    </h2>
                    {trip && (
                      <button
                        type="button"
                        onClick={() => setEditing(false)}
                        aria-label="Keep the current trip"
                        className="press grid size-9 place-items-center rounded-full text-ink-2 hover:bg-line-2/70 hover:text-ink"
                      >
                        <XIcon size={15} weight="bold" />
                      </button>
                    )}
                  </div>
                  <TripForm key={formKey} initial={trip} busy={state.status === 'loading'} units={units} onSubmit={start} />
                </div>
              ) : (
                <JourneyHeader
                  trip={trip}
                  plan={plan}
                  units={units}
                  onEdit={() => setEditing(true)}
                  savedMs={state.status === 'ready' ? state.savedMs : undefined}
                  onSaveOffline={
                    plan
                      ? () => {
                          const journey = plan.journeys[journeyIndex];
                          // Only a trip saved for offline fetches the map under its route (OpenFreeMap fair use).
                          if (journey) whenCorridorReady(journey.path);
                          return saveTrip({
                            trip,
                            plan,
                            stops: stops.status === 'ready' && journey ? { journeyId: journey.id, list: stops.stops } : null,
                          });
                        }
                      : undefined
                  }
                />
              )}

              {state.status === 'loading' && <PlanLoader state={state} />}
              {state.status === 'error' && <PlanError state={state} onRetry={() => start(state.trip)} onEdit={() => setEditing(true)} />}

              {plan && verdict && evaluation && (
                <Suspense fallback={<div className="shimmer h-64 rounded-[20px]" />}>
                  <PlanPanels
                    plan={plan}
                    verdict={verdict}
                    evaluation={evaluation}
                    offset={offset}
                    journeyIndex={journeyIndex}
                    onOffset={setOffset}
                    onSelectJourney={setPinned}
                    onReset={() => setSelection({ plan, offset: plan.recommended.offset, pinned: null })}
                    lens={lens}
                    onLens={setLens}
                    stops={stops}
                    supply={supply}
                    story={story}
                    hazards={hazards}
                    season={season}
                    rivers={rivers}
                    trip={trip}
                    units={units}
                    docked={isDesktop}
                    onFocus={onFocus}
                    shownBreak={shownBreak}
                    onShowBreak={onShowBreak}
                    onRefresh={() => {
                      // A refresh means a new read: drop cached cells so every point is fetched again.
                      weather.clear();
                      if (trip) start(trip);
                    }}
                    inlineChart={
                      isDesktop ? null : (
                        <Suspense fallback={<div className="shimmer h-full rounded-[18px]" />}>
                          <TripView plan={plan} journeyIndex={journeyIndex} offset={offset} onOffset={setOffset} units={units} pause={shownBreak?.paused.pause} />
                        </Suspense>
                      )
                    }
                  />
                </Suspense>
              )}
            </div>

            <footer className="px-4 pb-4 pt-2 text-[11px] leading-relaxed text-ink-3 sm:px-5">
              Guidance, not a guarantee. Check official warnings before you go. Data sources are listed in settings.
            </footer>
          </motion.aside>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isDesktop && plan && (
          <Suspense key="dock" fallback={null}>
            <TimeDock
              plan={plan}
              journeyIndex={journeyIndex}
              offset={offset}
              onOffset={setOffset}
              units={units}
              expanded={dockOpen}
              onExpanded={setDockOpen}
              pause={shownBreak?.paused.pause}
              style={{ left: PANEL_W + GAP * 2, right: GAP, bottom: GAP }}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Phones and tablets: in the sheet's header row (it scrolls with the sheet). Desktop: top right over the map. */}
      <div className="absolute right-4 top-[calc(44dvh+20px)] z-30 md:right-[max(16px,calc(50%-344px))] lg:right-4 lg:top-4">
        <Settings units={units} onUnits={setUnits} onReplayIntro={replayIntro} />
      </div>

      <AnimatePresence>{intro && <Splash key="splash" onDone={() => setIntro(false)} />}</AnimatePresence>
    </div>
  );
}
