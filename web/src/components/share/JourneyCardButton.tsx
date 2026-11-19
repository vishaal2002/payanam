import { ImageSquareIcon } from '@phosphor-icons/react';
import { AnimatePresence } from 'motion/react';
import { lazy, Suspense, useState } from 'react';
import type { StoryState } from '../../hooks/useStory';
import type { UnitSystem } from '../../lib/format';
import { cardModel, type CardModel } from '../../lib/journeyCard';
import type { TripRequest } from '../../lib/trip';
import type { Verdict } from '../../domain/verdict';
import type { Evaluation, Plan } from '../../domain/window';

const JourneyCardSheet = lazy(() => import('./JourneyCardSheet'));

interface JourneyCardButtonProps {
  plan: Plan;
  evaluation: Evaluation;
  verdict: Verdict;
  trip: TripRequest;
  story: StoryState;
  units: UnitSystem;
}

/** Make a picture of this trip, at the departure on screen, to send to whoever is coming along. */
export function JourneyCardButton({ plan, evaluation, verdict, trip, story, units }: Readonly<JourneyCardButtonProps>) {
  const [model, setModel] = useState<CardModel | null>(null);
  const open = () =>
    setModel(
      cardModel({
        plan,
        evaluation,
        verdict,
        trip,
        places: story.status === 'ready' ? story.places : [],
        borders: story.status === 'ready' ? story.borders : [],
        units,
        link: `Plan yours at ${window.location.host}`,
      }),
    );
  return (
    <>
      <button
        type="button"
        onClick={open}
        title="A picture of this trip to send: when to leave, the road, and what's on the way"
        className="press inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:text-ink"
      >
        <ImageSquareIcon size={13} weight="bold" aria-hidden />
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
