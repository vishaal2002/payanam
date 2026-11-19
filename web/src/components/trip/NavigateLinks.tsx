import { NavigationArrowIcon } from '@phosphor-icons/react';
import type { Evaluation, Plan } from '../../domain/window';
import { appleMapsUrl, googleMapsUrl, midpoint, prefersAppleMaps, type NavTrip } from '../../lib/navigate';
import type { TripRequest } from '../../lib/trip';

const LINK =
  'press inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:text-ink';

/**
 * When it's time to go: open the trip in the navigation app, for turn-by-turn and live traffic.
 * Payanam decided when and which way; on an alternative route, a point halfway along it keeps the
 * app on the same road. Apple Maps is offered too on Apple devices.
 */
export function NavigateLinks({ plan, selected, trip }: Readonly<{ plan: Plan; selected: Evaluation; trip: TripRequest }>) {
  const journey = plan.journeys[selected.journeyIndex]!;
  const nav: NavTrip = {
    from: trip.from,
    to: trip.to,
    via: trip.via,
    mode: trip.mode,
    // The router's first route is what the app picks anyway; steer only onto an alternative.
    steer: selected.journeyIndex === 0 ? null : midpoint(journey.path),
  };
  const road = journey.summary ? `, by ${journey.summary}` : '';
  return (
    <>
      <a href={googleMapsUrl(nav)} target="_blank" rel="noopener noreferrer" className={LINK} title={`Open this trip in Google Maps${road}`}>
        <NavigationArrowIcon size={13} weight="bold" aria-hidden />
        Google Maps
      </a>
      {prefersAppleMaps() && (
        <a href={appleMapsUrl(nav)} target="_blank" rel="noopener noreferrer" className={LINK} title="Open this trip in Apple Maps">
          <NavigationArrowIcon size={13} weight="bold" aria-hidden />
          Apple Maps
        </a>
      )}
    </>
  );
}
