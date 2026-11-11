import { CalendarPlusIcon, CheckIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { downloadIcs, tripIcs, type TripEvent } from '../../lib/calendar';
import { sfx } from '../../sound';

/** Save the departure to the person's own calendar, with a re-check alarm and a time-to-go alarm. */
export function CalendarButton({ event, label = 'Remind me' }: Readonly<{ event: Omit<TripEvent, 'url'>; label?: string }>) {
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
      className="press inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:text-ink"
    >
      {saved ? <CheckIcon size={13} weight="bold" className="text-[var(--tone-go)]" /> : <CalendarPlusIcon size={13} weight="bold" />}
      <span aria-live="polite">{saved ? 'Saved' : label}</span>
    </button>
  );
}
