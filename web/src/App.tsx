import { ArrowClockwiseIcon, ArrowRightIcon, LinkSimpleIcon, PencilSimpleIcon, WarningCircleIcon } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatPlace } from './api/places';
import { Splash } from './components/brand/Splash';
import { RouteMap, type MapPadding } from './components/map/RouteMap';
import { DepartureStrip } from './components/timeline/DepartureStrip';
import { TripView } from './components/timeline/TripView';
import { AlongTheWay } from './components/trip/AlongTheWay';
import { Milestones } from './components/trip/Milestones';
import { RouteLedger } from './components/trip/RouteLedger';
import { RouteList } from './components/trip/RouteList';
import { TripForm } from './components/trip/TripForm';
import { VerdictCard } from './components/trip/VerdictCard';
import { KineticWords } from './components/ui/motion';
import { Wordmark } from './components/ui/Wordmark';
import type { Lens } from './domain/lenses';
import { MODES } from './domain/modes';
import { supplyFor } from './domain/supply';
import { verdictFor } from './domain/verdict';
import { bestRouteAt, type Plan } from './domain/window';
import { useMediaQuery } from './hooks/useMediaQuery';
import { usePlan, type PlanState } from './hooks/usePlan';
import { useStops } from './hooks/useStops';
import { useStory } from './hooks/useStory';
import { EXAMPLES } from './lib/examples';
import { defaultUnits, type UnitSystem } from './lib/format';
import { shouldPlayIntro } from './lib/brand';
import { MODE_ICON } from './lib/modeIcons';
import { EASE, rise, SPRING, stagger } from './lib/motion';
import { loadRecent, saveRecent, tripFromSearch, tripToSearch, type TripRequest } from './lib/trip';

const initialTrip = tripFromSearch(window.location.search);
/** Decided once per page load (StrictMode double-renders must not replay or skip it). */
const PLAY_INTRO = shouldPlayIntro();

/** Desktop layout: the planner floats left, the chart docks along the bottom. */
const PANEL_W = 424;
const CHART_H = 300;
const GAP = 16;

export default function App() {
  const { state, run } = usePlan();
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [units, setUnits] = useState<UnitSystem>(defaultUnits);
  const [recent, setRecent] = useState<TripRequest[]>(() => (initialTrip ? saveRecent(initialTrip) : loadRecent()));
  const [editing, setEditing] = useState(!initialTrip);
  const [formKey, setFormKey] = useState(0);
  const [lens, setLens] = useState<Lens>('all');
  const [intro, setIntro] = useState(PLAY_INTRO);

  const plan = state.status === 'ready' ? state.plan : null;
  const trip = state.status === 'idle' ? initialTrip : state.trip;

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

  const start = useCallback(
    (t: TripRequest) => {
      window.history.replaceState(null, '', tripToSearch(t));
      setRecent(saveRecent(t));
      setEditing(false);
      void run(t);
    },
    [run],
  );

  // A shared link opens straight into its plan.
  useEffect(() => {
    if (initialTrip) void run(initialTrip);
  }, [run]);

  const journeyIndex = plan
    ? pinned ?? (offset === plan.recommended.offset ? plan.recommended.journeyIndex : bestRouteAt(plan, offset))
    : 0;
  const evaluation = plan?.evaluations[journeyIndex]?.[offset] ?? null;
  const stops = useStops(plan?.journeys[journeyIndex] ?? null, trip?.mode ?? 'car', plan?.createdMs ?? 0);
  // Re-read at every departure: which pumps and dhabas are open when you'll actually reach them.
  const supply = useMemo(
    () => (plan && evaluation && stops.status === 'ready' ? supplyFor(plan, evaluation, stops.stops, trip?.mode ?? 'car') : null),
    [plan, evaluation, stops, trip?.mode],
  );
  const story = useStory(plan?.journeys[journeyIndex] ?? null, plan?.createdMs ?? 0);
  const storyPlaces = story.status === 'ready' ? story.places : [];
  const verdict = useMemo(() => (plan ? verdictFor(plan, units) : null), [plan, units]);
  const loadingTrip = state.status === 'loading' ? state.trip : null;
  const pending = useMemo(() => (loadingTrip ? { from: loadingTrip.from, to: loadingTrip.to } : null), [loadingTrip]);

  const hasPlan = Boolean(plan);
  const padding = useMemo<MapPadding>(
    () =>
      isDesktop
        ? { topLeft: [PANEL_W + GAP + 36, 72], bottomRight: [36, hasPlan ? CHART_H + GAP + 28 : 36] }
        : { topLeft: [24, 64], bottomRight: [24, 52] },
    [isDesktop, hasPlan],
  );

  const pick = (t: TripRequest) => {
    setFormKey((k) => k + 1);
    start(t);
  };

  const tripView = plan && (
    <TripView plan={plan} journeyIndex={journeyIndex} offset={offset} onOffset={setOffset} units={units} />
  );

  return (
    <div className="relative min-h-dvh lg:h-dvh lg:overflow-hidden">
      <a
        href="#planner"
        className="sr-only z-[2100] rounded-lg bg-ink px-3 py-2 text-sm text-bg focus:not-sr-only focus:absolute focus:left-3 focus:top-3"
      >
        Skip to planner
      </a>

      {/* After the reveal the land settles under you: the map eases from a slight zoom to rest. */}
      <motion.main
        className="relative h-[54dvh] lg:absolute lg:inset-0 lg:h-auto"
        initial={PLAY_INTRO ? { scale: 1.08 } : false}
        animate={{ scale: intro ? 1.08 : 1 }}
        transition={{ duration: 1.3, ease: EASE.glide }}
      >
        <RouteMap
          plan={plan}
          evaluation={evaluation}
          pending={pending}
          onSelectJourney={setPinned}
          units={units}
          padding={padding}
          lens={lens}
          stops={supply?.stops ?? []}
          places={storyPlaces}
        />
      </motion.main>

      <motion.aside
        id="planner"
        // With the reveal, the iris is the entrance (and the wordmark must stay visible to fly in).
        initial={PLAY_INTRO ? false : { opacity: 0, x: isDesktop ? -24 : 0, y: isDesktop ? 0 : 24 }}
        animate={{ opacity: 1, x: 0, y: 0 }}
        transition={SPRING.travel}
        className="relative z-[600] -mt-7 flex flex-col rounded-t-[28px] bg-panel shadow-[0_-20px_40px_-24px_rgb(var(--shadow)/0.5)] lg:glass lg:absolute lg:bottom-4 lg:left-4 lg:top-4 lg:mt-0 lg:w-[424px] lg:rounded-[28px] lg:bg-transparent"
      >
        <header className="px-5 pb-3 pt-3 lg:pt-5">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line lg:hidden" aria-hidden />
          <div className="flex items-center justify-between">
            {intro ? (
              <span className="invisible" aria-hidden>
                <Wordmark />
              </span>
            ) : (
              <Wordmark shared={PLAY_INTRO} />
            )}
            <UnitToggle units={units} onChange={setUnits} />
          </div>
        </header>

        <div className="flex-1 space-y-5 px-5 pb-6 pt-2 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:[mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent)]">
          {editing || !trip ? (
            <>
              {state.status === 'idle' && <Intro />}
              <TripForm key={formKey} initial={trip} busy={state.status === 'loading'} units={units} onSubmit={start} />
            </>
          ) : (
            <TripSummary trip={trip} onEdit={() => setEditing(true)} />
          )}

          <Status state={state} onRetry={() => trip && start(trip)} />

          <AnimatePresence mode="wait">
            {plan && verdict && evaluation && (
              <motion.div key={plan.createdMs} variants={stagger} initial="hidden" animate="show" className="space-y-5">
                <motion.div variants={rise}>
                  <VerdictCard
                    plan={plan}
                    verdict={verdict}
                    selected={evaluation}
                    isRecommended={offset === plan.recommended.offset && journeyIndex === plan.recommended.journeyIndex}
                    onReset={() => setSelection({ plan, offset: plan.recommended.offset, pinned: null })}
                  />
                </motion.div>
                <motion.div variants={rise}>
                  <DepartureStrip plan={plan} journeyIndex={journeyIndex} offset={offset} onOffset={setOffset} />
                </motion.div>
                {!isDesktop && (
                  <motion.section variants={rise} className="h-[300px] rounded-[22px] bg-raised p-3 shadow-[inset_0_0_0_1px_var(--line-2)]">
                    {tripView}
                  </motion.section>
                )}
                <motion.div variants={rise}>
                  <RouteList plan={plan} offset={offset} journeyIndex={journeyIndex} onSelect={setPinned} units={units} />
                </motion.div>
                <motion.div variants={rise}>
                  <RouteLedger plan={plan} evaluation={evaluation} lens={lens} onLens={setLens} stops={stops} supply={supply} units={units} />
                </motion.div>
                <motion.div variants={rise}>
                  <AlongTheWay
                    plan={plan}
                    evaluation={evaluation}
                    story={story}
                    supply={supply}
                    from={trip?.from.name ?? 'Start'}
                    to={trip?.to.name ?? 'Destination'}
                    units={units}
                  />
                </motion.div>
                <motion.div variants={rise}>
                  <Milestones plan={plan} evaluation={evaluation} destination={trip?.to.name ?? ''} lens={lens} units={units} />
                </motion.div>
                <motion.div variants={rise}>
                  <ShareLink />
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {state.status === 'idle' && <Starters recent={recent} onPick={pick} />}
        </div>

        <footer className="px-5 pb-4 pt-2 text-[11px] leading-relaxed text-ink-3">
          Guidance, not a guarantee. Check official warnings before you go. Forecasts{' '}
          <a className="underline decoration-line underline-offset-2 hover:text-ink" href="https://open-meteo.com" target="_blank" rel="noreferrer">Open-Meteo</a>
          {' · '}Routes{' '}
          <a className="underline decoration-line underline-offset-2 hover:text-ink" href="https://project-osrm.org" target="_blank" rel="noreferrer">OSRM</a>
          {' · '}Map data © OpenStreetMap contributors
        </footer>
      </motion.aside>

      <AnimatePresence>
        {isDesktop && plan && (
          <motion.section
            key="chart"
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 40 }}
            transition={{ ...SPRING.travel, delay: 0.25 }}
            className="glass absolute bottom-4 right-4 z-[600] rounded-[26px] px-3 pt-3"
            style={{ left: PANEL_W + GAP * 2, height: CHART_H }}
          >
            <div className="h-full pb-2">{tripView}</div>
          </motion.section>
        )}
      </AnimatePresence>

      <AnimatePresence>{intro && <Splash key="splash" onDone={() => setIntro(false)} />}</AnimatePresence>
    </div>
  );
}

function UnitToggle({ units, onChange }: Readonly<{ units: UnitSystem; onChange: (u: UnitSystem) => void }>) {
  return (
    <div className="relative flex items-center rounded-xl bg-bg/70 p-0.5 text-xs shadow-[inset_0_0_0_1px_var(--line-2)]" role="radiogroup" aria-label="Units">
      {(['metric', 'imperial'] as const).map((u) => (
        <button
          key={u}
          type="button"
          role="radio"
          aria-checked={units === u}
          onClick={() => onChange(u)}
          className={`press relative rounded-[10px] px-2.5 py-1 font-medium ${units === u ? 'text-bg' : 'text-ink-2 hover:text-ink'}`}
        >
          {units === u && (
            <motion.span layoutId="unit-pill" className="absolute inset-0 rounded-[10px] bg-ink" transition={SPRING.snap} aria-hidden />
          )}
          <span className="relative">{u === 'metric' ? 'km' : 'mi'}</span>
        </button>
      ))}
    </div>
  );
}

function Intro() {
  return (
    <div className="pb-1 pt-1">
      <h1 className="display pb-1 text-[38px] leading-[1.04] text-ink">
        <KineticWords text="Know when to leave," />{' '}
        <em className="text-ink-3">
          <KineticWords text="and which way." delay={0.3} />
        </em>
      </h1>
      <p className="mt-3 max-w-[38ch] text-[14px] leading-relaxed text-ink-2 [text-wrap:pretty]">
        Weather, air, daylight, heat and hill roads along your route, read for the hour you reach each
        stretch, across every departure in the next two days.
      </p>
    </div>
  );
}

function TripSummary({ trip, onEdit }: Readonly<{ trip: TripRequest; onEdit: () => void }>) {
  const Icon = MODE_ICON[trip.mode];
  return (
    <div className="flex items-center gap-3 rounded-[18px] bg-raised px-3.5 py-3 shadow-[inset_0_0_0_1px_var(--line-2)]">
      <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-ink text-bg">
        <Icon size={20} weight="fill" aria-label={MODES[trip.mode].label} />
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <div className="truncate font-semibold text-ink">{formatPlace(trip.from)}</div>
        <div className="truncate text-ink-3">to {formatPlace(trip.to)}</div>
      </div>
      <button type="button" onClick={onEdit} className="press inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-brand hover:bg-line-2">
        <PencilSimpleIcon size={12} /> Edit
      </button>
    </div>
  );
}

const STAGE_TEXT = {
  routes: 'Finding routes',
  forecast: 'Reading the hourly forecast at every checkpoint',
} as const;

function Status({ state, onRetry }: Readonly<{ state: PlanState; onRetry: () => void }>) {
  if (state.status === 'loading') {
    return (
      <div className="space-y-4" role="status">
        <div className="rounded-[22px] bg-raised p-5 shadow-[inset_0_0_0_1px_var(--line-2)]">
          <RouteTracer />
          <div className="shimmer mt-4 h-4 w-16 rounded-md" />
          <div className="shimmer mt-3 h-9 w-3/4 rounded-lg" />
          <div className="shimmer mt-3 h-3 w-full rounded" />
          <div className="shimmer mt-2 h-3 w-2/3 rounded" />
          <div className="mt-5 space-y-2.5 border-t border-line-2 pt-4">
            {(['routes', 'forecast'] as const).map((s) => {
              const done = s === 'routes' && state.stage === 'forecast';
              const active = s === state.stage;
              return (
                <div key={s} className={`flex items-center gap-2.5 text-sm ${active ? 'text-ink' : 'text-ink-3'}`}>
                  <span className={`size-2 rounded-full ${active ? 'animate-pulse bg-brand' : done ? 'bg-risk-0' : 'bg-line'}`} />
                  {STAGE_TEXT[s]}
                </div>
              );
            })}
          </div>
        </div>
        <div className="shimmer h-36 rounded-[22px]" />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="rounded-[22px] bg-raised p-4 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--risk-3)_40%,transparent)]" role="alert">
        <div className="flex gap-2.5">
          <WarningCircleIcon size={18} weight="fill" className="mt-0.5 shrink-0 text-risk-3" />
          <div className="text-sm text-ink">{state.message}</div>
        </div>
        {state.retryable && (
          <button type="button" onClick={onRetry} className="press mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline">
            <ArrowClockwiseIcon size={12} /> Try again
          </button>
        )}
      </div>
    );
  }
  return null;
}

function Starters({ recent, onPick }: Readonly<{ recent: TripRequest[]; onPick: (t: TripRequest) => void }>) {
  const items = [
    ...recent.slice(0, 2).map((t) => ({ title: 'Recent', trip: t })),
    ...EXAMPLES.filter((e) => !recent.some((r) => tripToSearch(r) === tripToSearch(e.trip))),
  ].slice(0, 4);
  return (
    <section>
      <h3 className="mb-2.5 text-[15px] font-semibold tracking-[-0.01em] text-ink">Or try one</h3>
      <motion.ul variants={stagger} initial="hidden" animate="show" className="grid grid-cols-2 gap-2">
        {items.map(({ title, trip }) => {
          const Icon = MODE_ICON[trip.mode];
          return (
            <motion.li key={tripToSearch(trip)} variants={rise}>
              <button
                type="button"
                onClick={() => onPick(trip)}
                className="press group flex h-full w-full flex-col rounded-[18px] bg-raised/70 p-3 text-left shadow-[inset_0_0_0_1px_var(--line-2)] hover:-translate-y-0.5 hover:bg-raised hover:shadow-[inset_0_0_0_1px_var(--line),0_14px_28px_-18px_rgb(var(--shadow)/0.6)]"
              >
                <span className="flex items-center justify-between">
                  <Icon size={18} weight="duotone" className="text-ink-2" />
                  <ArrowRightIcon size={13} className="text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
                </span>
                <span className="mt-3 text-[13px] font-semibold leading-snug text-ink">
                  {trip.from.name} <span className="text-ink-3">→</span> {trip.to.name}
                </span>
                <span className="mt-0.5 text-[11px] text-ink-3">{title}</span>
              </button>
            </motion.li>
          );
        })}
      </motion.ul>
    </section>
  );
}

function ShareLink() {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(window.location.href);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          /* clipboard blocked: the URL bar still has the link */
        }
      }}
      className="press inline-flex items-center gap-1.5 rounded-lg px-1 text-xs font-medium text-ink-2 hover:text-ink"
    >
      <LinkSimpleIcon size={14} /> {copied ? 'Link copied' : 'Copy a link to this trip'}
    </button>
  );
}

/** Loading, in the brand's own terms: a road being traced between two ends, over and over. */
function RouteTracer() {
  const d = 'M6 26 C 60 26 70 8 120 10 S 190 30 240 18 S 300 6 334 12';
  return (
    <svg viewBox="0 0 340 36" className="h-9 w-full" aria-hidden>
      <path d={d} fill="none" stroke="var(--line)" strokeWidth={5} strokeLinecap="round" />
      <motion.path
        d={d}
        fill="none"
        stroke="var(--brand)"
        strokeWidth={2.5}
        strokeLinecap="round"
        initial={{ pathLength: 0, pathOffset: 0 }}
        animate={{ pathLength: [0, 0.45, 0], pathOffset: [0, 0.3, 1] }}
        transition={{ duration: 1.8, ease: EASE.route, repeat: Infinity }}
      />
      <circle cx={6} cy={26} r={4} fill="var(--ink)" />
      <circle cx={334} cy={12} r={4} fill="var(--raised)" stroke="var(--ink)" strokeWidth={2} />
    </svg>
  );
}
