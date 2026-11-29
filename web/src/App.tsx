import { KeyboardIcon, MapTrifoldIcon, XIcon } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { BrandReplay } from './components/brand/BrandReplay';
import { Splash } from './components/brand/Splash';
import { Hero } from './components/home/Hero';
import type { MapFocus, MapPadding } from './components/map/RouteMap';
import { JourneyHeader } from './components/plan/JourneyHeader';
import { PlanError, PlanLoader } from './components/plan/PlanStatus';
import { MobileSheet } from './components/shell/MobileSheet';
import { PreviewHud } from './components/shell/PreviewHud';
import { Settings } from './components/shell/Settings';
import { ShortcutHelp } from './components/shell/ShortcutHelp';
import { TripForm } from './components/trip/TripForm';
import { Wordmark } from './components/ui/Wordmark';
import { verdictAt } from './domain/answer';
import { useReach } from './components/plan/useReach';
import type { Lens } from './domain/lenses';
import { readCrossings } from './domain/rivers';
import { buildStrip } from './domain/strip';
import { supplyFor } from './domain/supply';
import { verdictFor } from './domain/verdict';
import { bestRouteAt, evaluate, type Plan } from './domain/window';
import type { PauseAdvice } from './domain/pause';
import { useHazards } from './hooks/useHazards';
import { useHotkeys } from './hooks/useHotkeys';
import { useMediaQuery } from './hooks/useMediaQuery';
import { usePlan } from './hooks/usePlan';
import { usePreview } from './hooks/usePreview';
import { useStops } from './hooks/useStops';
import { useRivers } from './hooks/useRivers';
import { useSeason } from './hooks/useSeason';
import { useStory } from './hooks/useStory';
import { useViewport } from './hooks/useViewport';
import { shouldPlayIntro } from './lib/brand';
import { defaultUnits, type UnitSystem } from './lib/format';
import { DOCK_H, GAP, HUD_H, JOURNEY_SURFACE, lowerSnap, PANEL_W, sheetSnaps, type SheetSnap } from './lib/layout';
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
const loadThumb = () => import('./components/timeline/TimeThumb');
const PlanPanels = lazy(loadPanels);
// The map engine (Leaflet, MapLibre and the basemap style) is the heaviest part of the app. It starts
// loading at once and arrives while the splash plays, so the first paint only waits for the shell.
const RouteMap = lazy(() => import('./components/map/RouteMap').then((m) => ({ default: m.RouteMap })));
const TripView = lazy(() => loadTripView().then((m) => ({ default: m.TripView })));
const TimeDock = lazy(() => loadDock().then((m) => ({ default: m.TimeDock })));
const TimeThumb = lazy(() => loadThumb().then((m) => ({ default: m.TimeThumb })));

const initialTrip = tripFromSearch(window.location.search);
/** Decided once per page load (StrictMode double-renders must not replay or skip it). */
const PLAY_INTRO = shouldPlayIntro(Boolean(initialTrip));

const TONE_INK = { go: 'var(--risk-0-ink)', care: 'var(--risk-1-ink)', wait: 'var(--brand)', hold: 'var(--risk-3-ink)' } as const;
const TONE_LABEL = { go: 'Go', care: 'Go with care', wait: 'Wait', hold: 'Hold' } as const;
/** Until the thumb has measured itself. */
const THUMB_GUESS = 88;

const preload = () => {
  void loadPanels();
  void loadTripView();
  void loadDock();
  void loadThumb();
};

/** Move focus to an element that may not take focus by itself (a heading, a panel). */
function focusTarget(el: HTMLElement | null) {
  if (!el) return;
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
}

/** The plan's heading when it has one (the planner's own h1), else the planner itself. */
const planHeading = () => {
  const root = document.getElementById('planner');
  return root?.querySelector<HTMLElement>('h1') ?? root;
};

export default function App() {
  const reduce = useReducedMotion() ?? false;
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
  // The map settles from its slight zoom only once the splash's iris has finished opening.
  const [irisDone, setIrisDone] = useState(!PLAY_INTRO);
  const [dockOpen, setDockOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  // Phones and tablets: the plan sheet's snap, and the pinned time thumb's height.
  const [snap, setSnap] = useState<SheetSnap>('half');
  const [thumbH, setThumbH] = useState(THUMB_GUESS);
  // Where the auto goes, by source: the route under the pointer, the chart under the pointer, the strip's reading line.
  const [hoverKm, setHoverKm] = useState<number | null>(null);
  const [chartHoverKm, setChartHoverKm] = useState<number | null>(null);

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
  const toBest = () => plan && setSelection({ plan, offset: plan.recommended.offset, pinned: null });

  // What the panel is pointing at on the map; it belongs to one plan too.
  const [focusFor, setFocusFor] = useState<{ plan: Plan | null; at: MapFocus | null }>({ plan: null, at: null });
  const focus = focusFor.plan === plan ? focusFor.at : null;
  const snapRef = useRef(snap);
  useEffect(() => {
    snapRef.current = snap;
  }, [snap]);
  const onFocus = useCallback(
    (at: MapFocus | null) => {
      setFocusFor({ plan, at });
      // A row or a hazard pointing at the map: lower a full sheet to half, so the map is there to see.
      if (at && !isDesktop && snapRef.current === 'full') setSnap('half');
    },
    [plan, isDesktop],
  );
  // The strip's reading line, for this plan only.
  const [readingFor, setReadingFor] = useState<{ plan: Plan | null; km: number | null }>({ plan: null, km: null });
  const readingKm = readingFor.plan === plan ? readingFor.km : null;
  const onReadingKm = useCallback((km: number | null) => setReadingFor({ plan, km }), [plan]);

  const start = useCallback(
    (t: TripRequest) => {
      preload();
      window.history.replaceState(null, '', tripToSearch(t));
      setRecent(saveRecent(t));
      setEditing(false);
      setSnap('half');
      sfx.depart();
      void run(t);
    },
    [run],
  );

  // A shared link opens straight into its plan.
  useEffect(() => {
    if (initialTrip) {
      preload();
      void run(initialTrip);
    }
  }, [run]);

  const journeyIndex = plan
    ? pinned ?? (offset === plan.recommended.offset ? plan.recommended.journeyIndex : bestRouteAt(plan, offset))
    : 0;
  const evaluation = plan?.evaluations[journeyIndex]?.[offset] ?? null;
  const journey = plan?.journeys[journeyIndex] ?? null;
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
  const stops = useStops(journey, trip?.mode ?? 'car', plan?.createdMs ?? 0);
  // Re-read at every departure: which pumps and dhabas are open when you'll actually reach them.
  const supply = useMemo(
    () => (plan && evaluation && stops.status === 'ready' ? supplyFor(plan, evaluation, stops.stops, trip?.mode ?? 'car', trip?.evRangeKm ?? null) : null),
    [plan, evaluation, stops, trip?.mode, trip?.evRangeKm],
  );
  const story = useStory(journey, plan?.createdMs ?? 0);
  const storyPlaces = story.status === 'ready' ? story.places : [];
  const hazards = useHazards(plan, journeyIndex);
  const season = useSeason(plan, journeyIndex);
  const rivers = useRivers(plan, journeyIndex);
  const verdict = useMemo(() => (plan ? verdictFor(plan, units) : null), [plan, units]);
  // The answer for the departure on screen, for the sheet's header.
  const selected = useMemo(() => (plan && mapEvaluation ? verdictAt(plan, mapEvaluation, units) : null), [plan, mapEvaluation, units]);
  // Does the road reach the places asked for? If not, nothing anywhere may sound like a verdict.
  const reach = useReach(plan ? trip : null, plan?.journeys[journeyIndex] ?? null, units);
  const unreachable = Boolean(reach?.sentence);
  // The plan's answer, heard once per plan: it sounds like its verdict.
  const announced = useRef<Plan | null>(null);
  useEffect(() => {
    if (!plan || !verdict || !reach || announced.current === plan) return;
    announced.current = plan;
    sfx.ready(unreachable ? 'care' : verdict.tone);
  }, [plan, verdict, reach, unreachable]);
  useEffect(() => {
    if (state.status === 'error') sfx.error();
  }, [state.status]);
  const loadingTrip = state.status === 'loading' ? state.trip : null;
  const pending = useMemo(() => (loadingTrip ? { from: loadingTrip.from, to: loadingTrip.to } : null), [loadingTrip]);
  const ends = useMemo(
    () => (trip && !idle ? { from: trip.from.name, to: trip.to.name, via: (trip.via ?? []).map((v) => ({ name: v.name, lat: v.lat, lng: v.lng })) } : null),
    [trip, idle],
  );

  /* ---------- Preview the drive ---------- */
  const fromName = trip?.from.name ?? 'Start';
  const toName = trip?.to.name ?? 'Destination';
  const buildModel = useCallback(
    () =>
      plan && mapEvaluation
        ? buildStrip({
            plan,
            evaluation: mapEvaluation,
            from: fromName,
            to: toName,
            units,
            places: story.status === 'ready' ? story.places : undefined,
            borders: story.status === 'ready' ? story.borders : undefined,
            supply,
            rivers: rivers.status === 'ready' ? readCrossings(rivers.crossings, mapEvaluation, plan.createdMs) : undefined,
            pause: shownBreak,
          })
        : null,
    [plan, mapEvaluation, fromName, toName, units, story, supply, rivers, shownBreak],
  );
  const preview = usePreview({ evaluation: mapEvaluation, totalKm: journey?.distanceKm ?? 0, buildModel, reduce });
  const { stop: stopPreview, start: startPreview, active: previewing } = preview;
  // A new plan ends any preview of the old one.
  useEffect(() => {
    stopPreview();
  }, [plan, stopPreview]);
  /** The dock's play and the answer's preview button: start it, or stop it. */
  const togglePreview = useCallback(() => (previewing ? stopPreview() : startPreview()), [previewing, stopPreview, startPreview]);
  // Phones: the preview needs the map, so the sheet sits at peek while it plays and comes back after.
  // Moving the sheet yourself ends the preview.
  const sheetSnap: SheetSnap = previewing ? 'peek' : snap;
  const onSheetSnap = useCallback(
    (s: SheetSnap) => {
      if (previewing) stopPreview();
      setSnap(s);
    },
    [previewing, stopPreview],
  );

  // The auto on the map: the preview, else the pointer (chart, then route), else the strip's reading line.
  const pointerKm = chartHoverKm ?? hoverKm;
  const playhead =
    preview.km !== null
      ? { km: preview.km, follow: !reduce }
      : pointerKm !== null
        ? { km: pointerKm }
        : readingKm !== null
          ? { km: readingKm, follow: false }
          : null;

  /* ---------- Layout ---------- */
  const hasPlan = Boolean(plan);
  const showThumb = !isDesktop && Boolean(plan && mapEvaluation) && !editing;
  const snaps = useMemo(() => sheetSnaps(viewport.h, showThumb ? thumbH : 0), [viewport.h, showThumb, thumbH]);
  const dockH = dockOpen ? DOCK_H.expanded : DOCK_H.collapsed;
  const heroW = Math.min(760, viewport.w - 500);
  const sheetCover = previewing ? snaps.peek + HUD_H : snaps[snap];
  const padding = useMemo<MapPadding>(() => {
    // Phones: clear the sheet at its snap, but never pad past the map (a full sheet would leave the
    // camera nothing to fit into); there the route keeps its place behind the sheet.
    if (!isDesktop) return { topLeft: [28, 76], bottomRight: [28, Math.round(Math.min(idle ? viewport.h * 0.56 : sheetCover + 24, viewport.h * 0.62))] };
    if (idle) return { topLeft: [heroW + 120, 60], bottomRight: [70, 60] };
    return { topLeft: [PANEL_W + GAP + 48, 80], bottomRight: [80, hasPlan ? dockH + GAP + 48 + (previewing ? HUD_H + GAP : 0) : 48] };
  }, [isDesktop, idle, hasPlan, dockH, heroW, viewport.h, sheetCover, previewing]);
  const controls = useMemo(
    () => (isDesktop ? { right: GAP, bottom: hasPlan ? dockH + GAP * 2 : GAP * 2 } : { right: 12, top: 'calc(max(12px, env(safe-area-inset-top)) + 52px)' }),
    [isDesktop, hasPlan, dockH],
  );

  /* ---------- Focus ---------- */
  // When a plan for a new trip is on screen, focus moves to its heading (a refresh keeps focus where it is).
  const focusedTrip = useRef<string | null>(null);
  const tripKey = trip ? tripToSearch(trip) : null;
  useEffect(() => {
    if (!plan || !tripKey || focusedTrip.current === tripKey) return;
    focusedTrip.current = tripKey;
    const raf = requestAnimationFrame(() => focusTarget(planHeading()));
    return () => cancelAnimationFrame(raf);
  }, [plan, tripKey]);

  const skip = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    if (idle) focusTarget(document.getElementById('hero-title'));
    else {
      if (!isDesktop && snap === 'peek') setSnap('half');
      focusTarget(planHeading());
    }
  };

  /* ---------- Keyboard ---------- */
  const closeHelp = useCallback(() => setHelpOpen(false), []);
  useHotkeys({
    onHelp: () => setHelpOpen(true),
    onStep: plan
      ? (h) => {
          const last = (plan.evaluations[journeyIndex]?.length ?? 1) - 1;
          const next = Math.max(0, Math.min(last, offset + h));
          if (next !== offset) {
            sfx.detent(plan.evaluations[journeyIndex]![next]!.worst);
            setOffset(next);
          }
        }
      : undefined,
    onBest: plan ? toBest : undefined,
    onRoute: plan ? (i) => plan.journeys[i] && setPinned(i) : undefined,
    onPreview: plan ? preview.toggle : undefined,
    onEscape: () => {
      if (previewing) {
        stopPreview();
        return true;
      }
      if (!isDesktop && !idle) {
        const lower = lowerSnap(snapRef.current);
        if (lower) {
          setSnap(lower);
          return true;
        }
      }
      if (isDesktop && dockOpen) {
        setDockOpen(false);
        return true;
      }
      return false;
    },
  });

  const pick = (t: TripRequest) => {
    setFormKey((k) => k + 1);
    start(t);
  };
  // Stable, so a resize mid-splash doesn't restart it.
  const endIntro = useCallback(() => setIntro(false), []);
  const replayIntro = () => {
    setIrisDone(false);
    setHandoff(true);
    setIntro(true);
  };
  const edit = () => {
    setEditing(true);
    setSnap('full');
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

  const planBody = (
    <>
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
                className="press grid size-11 place-items-center rounded-full text-ink-2 hover:bg-line-2/70 hover:text-ink"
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
          onEdit={edit}
          savedMs={state.status === 'ready' ? state.savedMs : undefined}
          onSaveOffline={
            plan
              ? () => {
                  const j = plan.journeys[journeyIndex];
                  // Only a trip saved for offline fetches the map under its route (OpenFreeMap fair use).
                  if (j) whenCorridorReady(j.path);
                  return saveTrip({
                    trip,
                    plan,
                    stops: stops.status === 'ready' && j ? { journeyId: j.id, list: stops.stops } : null,
                  });
                }
              : undefined
          }
        />
      )}

      {state.status === 'loading' && <PlanLoader state={state} />}
      {state.status === 'error' && <PlanError state={state} onRetry={() => start(state.trip)} onEdit={edit} onSwitchMode={(mode) => start({ ...state.trip, mode })} />}

      {plan && verdict && evaluation && (
        <Suspense fallback={<div className="shimmer h-64 rounded-[20px]" />}>
          <PlanPanels
            reach={reach}
            plan={plan}
            verdict={verdict}
            evaluation={evaluation}
            offset={offset}
            journeyIndex={journeyIndex}
            onOffset={setOffset}
            onSelectJourney={setPinned}
            onReset={toBest}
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
            playheadKm={preview.km ?? pointerKm}
            onReadingKm={onReadingKm}
            onPreview={togglePreview}
            previewing={previewing}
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
    </>
  );

  const footer = (
    <footer className="px-4 pb-4 pt-2 text-[12px] leading-relaxed text-ink-3 sm:px-5">
      Guidance, not a guarantee. Check official warnings before you go. Data sources are listed in settings.
    </footer>
  );

  /** Phones: what the sheet shows at peek, and the drag surface at every snap. */
  const sheetHeader = (
    <div className="mx-auto flex w-full max-w-[720px] items-start gap-3 px-4 pb-3 sm:px-5">
      <div className="min-w-0 flex-1">
        {editing ? (
          <p className="title pt-1 text-ink">
            Change <em>the trip</em>
          </p>
        ) : unreachable && reach ? (
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold text-ink-2">Planned to the road’s end</p>
            <p className="display mt-0.5 line-clamp-2 text-[21px] leading-tight text-ink">{reach.headline}</p>
            <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-ink-2">{reach.rest}</p>
          </div>
        ) : selected && plan ? (
          <>
            <p className="text-[12.5px] font-semibold" style={{ color: TONE_INK[selected.tone] }}>
              {TONE_LABEL[selected.tone]}
            </p>
            <p className="display mt-0.5 line-clamp-1 text-[21px] leading-tight text-ink">{selected.headline}</p>
            <p className="mt-1 line-clamp-2 font-mono text-[13px] leading-snug text-ink-2 tnum">{selected.boardLine}</p>
          </>
        ) : state.status === 'error' ? (
          <p className="title pt-1 text-ink">
            Couldn’t plan <em>this trip</em>
          </p>
        ) : (
          <>
            <p className="text-[12.5px] font-semibold text-ink-3">Reading the road</p>
            <p className="display mt-0.5 line-clamp-1 text-[21px] leading-tight text-ink">
              {fromName} to {toName}
            </p>
          </>
        )}
      </div>
      {sheetSnap !== 'peek' && !editing && (
        <button
          type="button"
          onClick={() => setSnap('peek')}
          className="press inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:text-ink"
        >
          <MapTrifoldIcon size={15} weight="bold" />
          Map
        </button>
      )}
    </div>
  );

  return (
    <div className={idle ? 'relative flow-root min-h-dvh lg:h-dvh lg:overflow-hidden' : 'relative h-dvh overflow-hidden'}>
      <a
        href={idle ? '#hero-title' : '#planner'}
        onClick={skip}
        className="sr-only z-40 rounded-lg bg-ink px-3 py-2 text-sm text-bg focus:not-sr-only focus:absolute focus:left-3 focus:top-3"
      >
        Skip to the planner
      </a>

      {/* The land. After the reveal it settles under you, easing from a slight zoom to rest. */}
      <motion.div
        className="fixed inset-0 z-0 h-dvh lg:absolute lg:h-auto"
        initial={PLAY_INTRO && !reduce ? { scale: 1.08 } : false}
        animate={{ scale: !reduce && (intro || !irisDone) ? 1.08 : 1 }}
        transition={intro ? { duration: 0 } : { duration: 1.4, ease: EASE.glide }}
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
            playhead={playhead}
            onRouteHover={setHoverKm}
            skyTone={preview.sky}
          />
        </Suspense>
      </motion.div>

      <main>
        <AnimatePresence>
          {idle && !intro && <Hero key="hero" composer={composer} recent={recent} units={units} onPick={pick} brand={brand} delay={0.1} isDesktop={isDesktop} />}
        </AnimatePresence>

        <AnimatePresence>
          {!idle &&
            (isDesktop ? (
              <motion.aside
                key="planner"
                id="planner"
                aria-label="Your journey"
                tabIndex={-1}
                initial={reduce || intro ? false : { opacity: 0, x: -28 }}
                animate={{ opacity: 1, x: 0 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, x: -28, transition: { duration: 0.25, ease: EASE.depart } }}
                transition={SPRING.travel}
                className="glass absolute bottom-4 left-4 top-4 z-20 flex w-[420px] flex-col rounded-[28px] outline-none"
              >
                <header className="px-5 pb-3 pt-5">
                  <div className="flex min-h-11 items-center justify-between">{brand}</div>
                </header>
                <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 pb-6 pt-1 [mask-image:linear-gradient(to_bottom,black_calc(100%-32px),transparent)]">
                  {planBody}
                </div>
                {footer}
              </motion.aside>
            ) : (
              <MobileSheet
                key="sheet"
                id="planner"
                label="Your journey"
                snap={sheetSnap}
                onSnap={onSheetSnap}
                snaps={snaps}
                bottomInset={showThumb ? thumbH : 0}
                header={sheetHeader}
              >
                <div className="mx-auto w-full max-w-[720px]">
                  <div className="space-y-5 px-4 pb-2 pt-1 sm:px-5">{planBody}</div>
                  {/* The mark signs off the sheet: up top it would sit between the answer and the trip. */}
                  <div className="flex min-h-11 items-center px-4 pt-4 sm:px-5">{brand}</div>
                  {footer}
                </div>
              </MobileSheet>
            ))}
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
                onExpanded={(open) => {
                  setChartHoverKm(null);
                  setDockOpen(open);
                }}
                pause={shownBreak?.paused.pause}
                style={{ left: PANEL_W + GAP * 2, right: GAP, bottom: GAP }}
                onPreview={togglePreview}
                previewing={previewing}
                onHoverKm={setChartHoverKm}
              />
            </Suspense>
          )}
        </AnimatePresence>

        {showThumb && plan && mapEvaluation && (
          <Suspense fallback={null}>
            <TimeThumb
              plan={plan}
              journeyIndex={journeyIndex}
              offset={offset}
              onOffset={setOffset}
              onBest={toBest}
              units={units}
              evaluation={mapEvaluation}
              onPreview={togglePreview}
              previewing={previewing}
              onHeight={setThumbH}
            />
          </Suspense>
        )}

        {/* The preview's clock: above the dock on desktop, above the time thumb on phones. */}
        <div
          className={`pointer-events-none z-[26] flex justify-center px-3 ${isDesktop ? 'absolute' : 'fixed inset-x-0'}`}
          style={isDesktop ? { left: PANEL_W + GAP * 2, right: GAP, bottom: dockH + GAP * 2 } : { bottom: thumbH + 8 }}
        >
          <AnimatePresence>
            {previewing && plan && mapEvaluation && (
              <PreviewHud
                key="hud"
                preview={preview}
                departMs={mapEvaluation.departMs}
                arriveMs={mapEvaluation.arriveMs}
                nowMs={plan.createdMs}
                units={units}
              />
            )}
          </AnimatePresence>
        </div>
      </main>

      {/* Settings: over the map, top right, on every screen, so it's always in reach. */}
      <div className="fixed right-3 top-[max(12px,env(safe-area-inset-top))] z-30 flex gap-2 lg:absolute lg:right-4 lg:top-4">
        {isDesktop && hasPlan && (
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            aria-label="Keyboard shortcuts"
            aria-haspopup="dialog"
            className="press glass grid size-11 place-items-center rounded-full text-ink-2 hover:text-ink"
          >
            <KeyboardIcon size={19} weight="duotone" />
          </button>
        )}
        <Settings units={units} onUnits={setUnits} onReplayIntro={replayIntro} />
      </div>

      <ShortcutHelp open={helpOpen} onClose={closeHelp} />

      <AnimatePresence onExitComplete={() => setIrisDone(true)}>{intro && <Splash key="splash" onDone={endIntro} />}</AnimatePresence>
    </div>
  );
}
