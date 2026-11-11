import { LinkSimpleIcon } from '@phosphor-icons/react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Lens } from '../../domain/lenses';
import type { Supply } from '../../domain/supply';
import type { Verdict } from '../../domain/verdict';
import type { Evaluation, Plan } from '../../domain/window';
import type { StopsState } from '../../hooks/useStops';
import type { StoryState } from '../../hooks/useStory';
import type { UnitSystem } from '../../lib/format';
import { rise, SPRING, stagger } from '../../lib/motion';
import type { TripRequest } from '../../lib/trip';
import { DepartureStrip } from '../timeline/DepartureStrip';
import { AlongTheWay } from '../trip/AlongTheWay';
import { Milestones } from '../trip/Milestones';
import { PassAlert } from '../trip/PassAlert';
import { RouteLedger } from '../trip/RouteLedger';
import { RouteList } from '../trip/RouteList';
import { VerdictCard } from '../trip/VerdictCard';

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
  trip: TripRequest | null;
  units: UnitSystem;
  /** The time-distance chart, shown inline on phones (it docks beside the map on desktop). */
  inlineChart: ReactNode | null;
}

const SECTIONS = [
  { id: 'verdict', label: 'Verdict' },
  { id: 'when', label: 'When' },
  { id: 'routes', label: 'Routes' },
  { id: 'road', label: 'Road' },
  { id: 'story', label: 'Story' },
  { id: 'stones', label: 'Milestones' },
] as const;
type SectionId = (typeof SECTIONS)[number]['id'];

/**
 * Everything about a ready plan, in reading order. Loaded on demand (it isn't needed on the first
 * screen), with a sticky contents bar that tracks where you are, so a long plan reads like a document.
 */
export default function PlanPanels(p: Readonly<PlanPanelsProps>) {
  const { plan, evaluation, units } = p;
  const active = useActiveSection(plan.createdMs);

  return (
    <div>
      <SectionNav active={active} />
      <motion.div key={plan.createdMs} variants={stagger} initial="hidden" animate="show" className="space-y-6 pt-1">
        <Section id="verdict">
          <div className="space-y-3">
            <PassAlert plan={plan} evaluation={evaluation} units={units} />
            <VerdictCard
              plan={plan}
              verdict={p.verdict}
              selected={evaluation}
              isRecommended={p.offset === plan.recommended.offset && p.journeyIndex === plan.recommended.journeyIndex}
              onReset={p.onReset}
            />
          </div>
        </Section>
        <Section id="when">
          <div className="space-y-3">
            <DepartureStrip plan={plan} journeyIndex={p.journeyIndex} offset={p.offset} onOffset={p.onOffset} />
            {p.inlineChart && <div className="h-[300px] rounded-[22px] bg-raised p-3 shadow-[inset_0_0_0_1px_var(--line-2)]">{p.inlineChart}</div>}
          </div>
        </Section>
        <Section id="routes">
          <RouteList plan={plan} offset={p.offset} journeyIndex={p.journeyIndex} onSelect={p.onSelectJourney} units={units} />
        </Section>
        <Section id="road">
          <RouteLedger plan={plan} evaluation={evaluation} lens={p.lens} onLens={p.onLens} stops={p.stops} supply={p.supply} units={units} />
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
          />
        </Section>
        <Section id="stones">
          <Milestones plan={plan} evaluation={evaluation} destination={p.trip?.to.name ?? ''} lens={p.lens} units={units} />
        </Section>
        <motion.div variants={rise}>
          <ShareLink />
        </motion.div>
      </motion.div>
    </div>
  );
}

function Section({ id, children }: Readonly<{ id: SectionId; children: ReactNode }>) {
  return (
    <motion.section id={`plan-${id}`} data-plan-section={id} variants={rise} className="scroll-mt-16">
      {children}
    </motion.section>
  );
}

/** Which section is under the reading line (a band near the top of whatever is scrolling). */
function useActiveSection(planKey: number): SectionId {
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
        const first = SECTIONS.find((s) => visible.has(s.id));
        if (first) setActive(first.id);
      },
      { rootMargin: '-18% 0px -62% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [planKey]);
  return active;
}

function SectionNav({ active }: Readonly<{ active: SectionId }>) {
  const reduce = useReducedMotion();
  const bar = useRef<HTMLDivElement>(null);

  // Keep the active chip in view on narrow panels.
  useEffect(() => {
    bar.current?.querySelector<HTMLElement>(`[data-chip="${active}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  }, [active, reduce]);

  return (
    <nav
      aria-label="Plan sections"
      className="sticky top-0 z-10 -mx-5 mb-3 bg-[color-mix(in_srgb,var(--panel)_82%,transparent)] px-5 py-2 backdrop-blur-xl [mask-image:linear-gradient(to_bottom,black_80%,transparent)]"
    >
      <div ref={bar} className="flex gap-1 overflow-x-auto [scrollbar-width:none]">
        {SECTIONS.map((s) => {
          const on = s.id === active;
          return (
            <button
              key={s.id}
              type="button"
              data-chip={s.id}
              aria-current={on ? 'true' : undefined}
              onClick={() => document.getElementById(`plan-${s.id}`)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })}
              className={`press relative shrink-0 rounded-full px-3 py-1.5 text-[12px] font-medium ${on ? 'text-bg' : 'text-ink-2 hover:text-ink'}`}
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
