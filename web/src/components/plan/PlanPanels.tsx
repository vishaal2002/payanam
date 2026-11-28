import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { MapFocus } from '../map/RouteMap';
import { ForecastProvenance } from './ForecastProvenance';
import type { Lens } from '../../domain/lenses';
import type { Supply } from '../../domain/supply';
import type { Verdict } from '../../domain/verdict';
import type { Evaluation, Plan } from '../../domain/window';
import type { StopsState } from '../../hooks/useStops';
import type { StoryState } from '../../hooks/useStory';
import type { HazardsState } from '../../hooks/useHazards';
import { HazardAlert } from '../trip/HazardAlert';
import type { SeasonState } from '../../hooks/useSeason';
import { SeasonPlanner } from '../trip/SeasonPlanner';
import type { RiversState } from '../../hooks/useRivers';
import { RiverWatch } from '../trip/RiverWatch';
import type { UnitSystem } from '../../lib/format';
import { rise, SPRING, stagger } from '../../lib/motion';
import type { TripRequest } from '../../lib/trip';
import { DepartureStrip } from '../timeline/DepartureStrip';
import { AlongTheWay } from '../trip/AlongTheWay';
import { Milestones } from '../trip/Milestones';
import { ClosureNote, PassAlert } from '../trip/PassAlert';
import { PauseCard } from '../trip/PauseCard';
import type { PauseAdvice } from '../../domain/pause';
import { RouteLedger } from '../trip/RouteLedger';
import { RouteList } from '../trip/RouteList';
import { VerdictCard } from '../trip/VerdictCard';
import { NavigateLinks } from '../trip/NavigateLinks';
import { JourneyCardButton } from '../share/JourneyCardButton';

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
  playheadKm: number | null;          // preview or hover position, km along the selected route
  onReadingKm: (km: number | null) => void; // strip reading-line km while in view
  onPreview: () => void;              // start/toggle Preview the drive
  previewing: boolean;
}

const SECTIONS = [
  { id: 'verdict', label: 'Verdict' },
  { id: 'when', label: 'When' },
  { id: 'routes', label: 'Routes' },
  { id: 'road', label: 'Road' },
  { id: 'story', label: 'Story' },
  { id: 'season', label: 'Season' },
  { id: 'stones', label: 'Milestones' },
] as const;
type SectionId = (typeof SECTIONS)[number]['id'];
type Section = (typeof SECTIONS)[number];

/**
 * Everything about a ready plan, in reading order. Loaded on demand (it isn't needed on the first
 * screen), with a sticky contents bar that tracks where you are, so a long plan reads like a document.
 */
export default function PlanPanels(p: Readonly<PlanPanelsProps>) {
  const { plan, evaluation, units } = p;
  const sections = p.docked ? SECTIONS.filter((s) => s.id !== 'when') : SECTIONS;
  const active = useActiveSection(plan.createdMs, sections);

  return (
    <div>
      <SectionNav active={active} sections={sections} />
      <motion.div key={plan.createdMs} variants={stagger} initial="hidden" animate="show" className="space-y-6 pt-1">
        <Section id="verdict">
          <div className="space-y-3">
            <ClosureNote journey={plan.journeys[evaluation.journeyIndex]!} />
            <HazardAlert plan={plan} evaluation={evaluation} hazards={p.hazards} units={units} onFocus={p.onFocus} />
            <PassAlert plan={plan} evaluation={evaluation} units={units} />
            <VerdictCard
              plan={plan}
              verdict={p.verdict}
              selected={evaluation}
              isRecommended={p.offset === plan.recommended.offset && p.journeyIndex === plan.recommended.journeyIndex}
              onReset={p.onReset}
              destination={p.trip?.to.name ?? ''}
              actions={
                p.trip && (
                  <>
                    <NavigateLinks plan={plan} selected={evaluation} trip={p.trip} />
                    <JourneyCardButton plan={plan} evaluation={evaluation} verdict={p.verdict} trip={p.trip} story={p.story} units={units} />
                  </>
                )
              }
            />
            <PauseCard
              plan={plan}
              evaluation={evaluation}
              supply={p.supply}
              units={units}
              destination={p.trip?.to.name ?? ''}
              onFocus={p.onFocus}
              shown={p.shownBreak !== null}
              onShow={p.onShowBreak}
            />
            <ForecastProvenance plan={plan} onRefresh={p.onRefresh} />
          </div>
        </Section>
        {!p.docked && (
          <Section id="when">
            <div className="space-y-3">
              <DepartureStrip plan={plan} journeyIndex={p.journeyIndex} offset={p.offset} onOffset={p.onOffset} />
              {p.inlineChart && <div className="tile h-[300px] rounded-[20px] p-3">{p.inlineChart}</div>}
            </div>
          </Section>
        )}
        <Section id="routes">
          <RouteList plan={plan} offset={p.offset} journeyIndex={p.journeyIndex} onSelect={p.onSelectJourney} units={units} />
        </Section>
        <Section id="road">
          <div className="space-y-3">
            <RouteLedger plan={plan} evaluation={evaluation} lens={p.lens} onLens={p.onLens} stops={p.stops} supply={p.supply} units={units} />
            <RiverWatch plan={plan} evaluation={evaluation} rivers={p.rivers} units={units} onFocus={p.onFocus} />
          </div>
        </Section>
        <Section id="story">
          <AlongTheWay
            plan={plan}
            evaluation={evaluation}
            story={p.story}
            supply={p.supply}
            from={p.trip?.from.name ?? 'Start'}
            to={p.trip?.to.name ?? 'Destination'}
            units={units}
            onFocus={p.onFocus}
          />
        </Section>
        <Section id="season">
          <SeasonPlanner plan={plan} evaluation={evaluation} season={p.season} units={units} onFocus={p.onFocus} />
        </Section>
        <Section id="stones">
          <Milestones plan={plan} evaluation={evaluation} destination={p.trip?.to.name ?? ''} lens={p.lens} units={units} onFocus={p.onFocus} />
        </Section>
      </motion.div>
    </div>
  );
}

function Section({ id, children }: Readonly<{ id: SectionId; children: ReactNode }>) {
  return (
    <motion.section id={`plan-${id}`} data-plan-section={id} variants={rise} className="scroll-mt-20">
      {children}
    </motion.section>
  );
}

/** Which section is under the reading line (a band near the top of whatever is scrolling). */
function useActiveSection(planKey: number, sections: readonly Section[]): SectionId {
  const [active, setActive] = useState<SectionId>('verdict');
  useEffect(() => {
    const visible = new Set<SectionId>();
    const els = [...document.querySelectorAll<HTMLElement>('[data-plan-section]')];
    // The root is the viewport: it accounts for clipping by the panel's own scroller on desktop.
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const id = (e.target as HTMLElement).dataset.planSection as SectionId;
          if (e.isIntersecting) visible.add(id);
          else visible.delete(id);
        }
        const first = sections.find((s) => visible.has(s.id));
        if (first) setActive(first.id);
      },
      { rootMargin: '-18% 0px -62% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [planKey, sections]);
  return active;
}

function SectionNav({ active, sections }: Readonly<{ active: SectionId; sections: readonly Section[] }>) {
  const reduce = useReducedMotion();
  const bar = useRef<HTMLDivElement>(null);

  // Keep the active chip in view on narrow panels.
  useEffect(() => {
    bar.current?.querySelector<HTMLElement>(`[data-chip="${active}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  }, [active, reduce]);

  return (
    <nav
      aria-label="Plan sections"
      className="sticky top-0 z-10 -mx-4 mb-3 bg-[color-mix(in_srgb,var(--panel)_84%,transparent)] px-4 py-2 backdrop-blur-xl sm:-mx-5 sm:px-5 [mask-image:linear-gradient(to_bottom,black_80%,transparent)]"
    >
      <div ref={bar} className="rail flex gap-1 overflow-x-auto rounded-full bg-sunken/70 p-1 shadow-[inset_0_0_0_1px_var(--line-2)]">
        {sections.map((s) => {
          const on = s.id === active;
          return (
            <button
              key={s.id}
              type="button"
              data-chip={s.id}
              aria-current={on ? 'true' : undefined}
              onClick={() => document.getElementById(`plan-${s.id}`)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })}
              className={`press relative min-h-8 shrink-0 rounded-full px-3 text-[12px] font-medium ${on ? 'text-bg' : 'text-ink-2 hover:text-ink'}`}
            >
              {on && <motion.span layoutId="plan-nav-pill" className="absolute inset-0 rounded-full bg-ink" transition={SPRING.snap} aria-hidden />}
              <span className="relative">{s.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
