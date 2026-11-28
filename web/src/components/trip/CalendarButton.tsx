import { CalendarPlusIcon, CheckIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { downloadIcs, tripIcs, type TripEvent } from '../../lib/calendar';
import { sfx } from '../../sound';
import { PRIMARY, QUIET } from './buttons';

/** Save the departure to the person's own calendar, with a re-check alarm and a time-to-go alarm. */
export function CalendarButton({
  event,
  label = 'Remind me',
  primary = false,
}: Readonly<{ event: Omit<TripEvent, 'url'>; label?: string; /** The answer's one primary action (a "wait" verdict). */ primary?: boolean }>) {
  const [saved, setSaved] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        downloadIcs('payanam-trip.ics', tripIcs({ ...event, url: window.location.href }));
        sfx.done();
        setSaved(true);
        window.setTimeout(() => setSaved(false), 2200);
      }}
      title="Download a calendar event with an alarm to re-check the forecast and one to leave"
      className={primary ? PRIMARY : QUIET}
    >
      {saved ? (
        <CheckIcon size={primary ? 15 : 13} weight="bold" className={primary ? '' : 'text-risk-0-ink'} aria-hidden />
      ) : (
        <CalendarPlusIcon size={primary ? 15 : 13} weight="bold" aria-hidden />
      )}
      <span aria-live="polite">{saved ? 'Calendar file saved' : label}</span>
    </button>
  );
}
