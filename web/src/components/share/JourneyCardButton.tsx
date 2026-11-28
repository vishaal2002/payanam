import { ImageSquareIcon } from '@phosphor-icons/react';
import { AnimatePresence } from 'motion/react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { config } from '../../config/env';
import { roadTraits, type RoadTraits } from '../../domain/fingerprint';
import type { StoryState } from '../../hooks/useStory';
import type { UnitSystem } from '../../lib/format';
import { cardModel, type CardModel } from '../../lib/journeyCard';
import { tripKey } from '../../lib/lastSeen';
import { tripToSearch, type TripRequest } from '../../lib/trip';
import type { Verdict } from '../../domain/verdict';
import type { Evaluation, Plan } from '../../domain/window';

const JourneyCardSheet = lazy(() => import('./JourneyCardSheet'));

interface JourneyCardButtonProps {
  plan: Plan;
  evaluation: Evaluation;
  /** Kept for compatibility: the card reads the verdict for the selected departure itself. */
  verdict?: Verdict;
  trip: TripRequest;
  story: StoryState;
  units: UnitSystem;
  /**
   * The road's traits, as the plan header draws its kolam (so the card's seal matches). Without
   * them the card works out what it can from the plan: distance, climb, ghats, passes, night share
   * and, once the story has loaded, borders.
   */
  traits?: RoadTraits | null;
}

/**
 * While the sheet is open, everything else on the page is `inert`: no focus, no clicks, nothing for
 * a screen reader to wander into. Returns the undo.
 */
function inertOthers(): () => void {
  const made: HTMLElement[] = [];
  for (const el of Array.from(document.body.children)) {
    if (el instanceof HTMLElement && !el.inert && !el.hasAttribute('data-journey-card')) {
      el.inert = true;
      made.push(el);
    }
  }
  return () => {
    for (const el of made) el.inert = false;
  };
}

/** Make a picture of this trip, at the departure on screen, to send to whoever is coming along. */
export function JourneyCardButton({ plan, evaluation, trip, story, units, traits }: Readonly<JourneyCardButtonProps>) {
  const [model, setModel] = useState<CardModel | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const open = model !== null;

  useEffect(() => {
    if (!open) return;
    const trigger = button.current;
    const undo = inertOthers();
    return () => {
      // Back to the page, and focus back where it was.
      undo();
      trigger?.focus();
    };
  }, [open]);

  const make = () => {
    const ready = story.status === 'ready';
    const rec = plan.evaluations[plan.recommended.journeyIndex]?.[plan.recommended.offset];
    setModel(
      cardModel({
        plan,
        evaluation,
        trip,
        places: ready ? story.places : [],
        borders: ready ? story.borders : [],
        units,
        link: `Plan yours at ${new URL(config.appUrl).host}`,
        url: `${config.appUrl}/${tripToSearch(trip)}`,
        traits:
          traits ??
          roadTraits(plan.journeys[evaluation.journeyIndex]!, {
            // Night share at the recommended departure, as the plan reads it, when it's on this route.
            evaluation: rec?.journeyIndex === evaluation.journeyIndex ? rec : evaluation,
            borders: ready ? story.borders.length : null,
          }),
        seed: tripKey(trip),
      }),
    );
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={make}
        aria-haspopup="dialog"
        title="A picture of this trip to send: when to leave, the road, and what's on the way"
        className="press inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:text-ink sm:min-h-10"
      >
        <ImageSquareIcon size={14} weight="bold" aria-hidden />
        Journey card
      </button>
      <AnimatePresence>
        {model && (
          <Suspense key="card" fallback={null}>
            <JourneyCardSheet model={model} onClose={() => setModel(null)} />
          </Suspense>
        )}
      </AnimatePresence>
    </>
  );
}
