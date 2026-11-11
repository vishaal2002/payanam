import { CheckIcon, CloudArrowDownIcon, LinkSimpleIcon, PencilSimpleIcon } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useState } from 'react';
import { MODES } from '../../domain/modes';
import type { Plan } from '../../domain/window';
import { clock, distance, duration, type UnitSystem } from '../../lib/format';
import { JOURNEY_SURFACE } from '../../lib/layout';
import { MODE_ICON } from '../../lib/modeIcons';
import { SPRING } from '../../lib/motion';
import type { TripRequest } from '../../lib/trip';
import { sfx } from '../../sound';


/**
 * The trip, as one object: the two ends joined by the road, how you travel, and what you can do
 * with it. It shares a layout id with the hero's composer, so the search becomes the journey.
 */
interface JourneyHeaderProps {
  trip: TripRequest;
  plan: Plan | null;
  units: UnitSystem;
  onEdit: () => void;
  /** Keep this plan on the device for when there's no signal. */
  onSaveOffline?: () => Promise<boolean>;
  /** Set when the plan on screen is a saved copy: when it was read. */
  savedMs?: number;
}

export function JourneyHeader({ trip, plan, units, onEdit, onSaveOffline, savedMs }: Readonly<JourneyHeaderProps>) {
  const reduce = useReducedMotion();
  const Icon = MODE_ICON[trip.mode];
  const fastest = plan ? plan.journeys.reduce((a, b) => (b.totalS < a.totalS ? b : a)) : null;

  return (
    <motion.div layoutId={JOURNEY_SURFACE} transition={SPRING.travel} className="tile rounded-[20px] p-1.5">
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...SPRING.settle, delay: reduce ? 0 : 0.22 }}
      >
        <div className="flex items-stretch gap-3 rounded-[15px] bg-sunken/60 py-2.5 pl-3 pr-2">
          {/* The road between the two ends. */}
          <div className="flex flex-col items-center py-1.5" aria-hidden>
            <span className="size-[10px] rounded-full border-[2.5px] border-ink bg-raised" />
            <span className="my-1 w-px flex-1 border-l border-dashed border-ink-3/70" />
            <span className="h-[12px] w-[9px] rounded-t-[5px] rounded-b-[1.5px] bg-[linear-gradient(var(--milestone)_0_45%,var(--raised)_45%)] shadow-[inset_0_0_0_1.5px_var(--ink)]" />
          </div>
          <div className="min-w-0 flex-1 space-y-2.5 py-0.5">
            <div className="min-w-0">
              <div className="truncate text-[14.5px] font-semibold leading-tight tracking-[-0.01em] text-ink">{trip.from.name}</div>
              {trip.from.detail && <div className="truncate text-[11.5px] text-ink-3">{trip.from.detail}</div>}
            </div>
            {!!trip.via?.length && (
              <div className="truncate text-[11.5px] text-ink-3">via {trip.via.map((v) => v.name).join(', ')}</div>
            )}
            <div className="min-w-0">
              <div className="truncate text-[14.5px] font-semibold leading-tight tracking-[-0.01em] text-ink">{trip.to.name}</div>
              {trip.to.detail && <div className="truncate text-[11.5px] text-ink-3">{trip.to.detail}</div>}
            </div>
          </div>
          <button
            type="button"
            onClick={onEdit}
            className="press inline-flex min-h-11 items-center gap-1.5 self-center rounded-full px-3.5 text-[12.5px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:bg-raised hover:text-ink"
          >
            <PencilSimpleIcon size={13} weight="bold" /> Edit
          </button>
        </div>
        <div className="flex items-center justify-between gap-2 px-2.5 pb-1 pt-2">
          <span className="inline-flex min-w-0 items-center gap-2 text-[12px] text-ink-2">
            <Icon size={15} weight="fill" className="shrink-0 text-ink" aria-hidden />
            <span className="font-medium">{MODES[trip.mode].label}</span>
            {fastest && (
              <span className="truncate font-mono text-[11px] tnum text-ink-3">
                {distance(fastest.distanceKm, units)} · {duration(fastest.totalS)}
              </span>
            )}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {onSaveOffline && !savedMs && <SaveOffline onSave={onSaveOffline} />}
            <ShareLink />
          </span>
        </div>
        {(trip.evRangeKm || plan?.deadlineMs) && (
          <p className="px-2.5 pb-1.5 text-[11.5px] text-ink-3">
            {[
              trip.evRangeKm ? `Electric, ${distance(trip.evRangeKm, units)} range` : null,
              plan?.deadlineMs ? `Arrive by ${clock(plan.deadlineMs, plan.createdMs)}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
        {savedMs !== undefined && (
          <p className="mx-2.5 mb-1.5 mt-1 rounded-[10px] bg-[color-mix(in_srgb,var(--tone-care)_14%,transparent)] px-2.5 py-1.5 text-[11.5px] leading-snug text-ink-2">
            Offline copy saved {clock(savedMs, plan?.createdMs ?? savedMs)}. Departures and weather are as they were then; plan again when you have signal.
          </p>
        )}
      </motion.div>
    </motion.div>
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
          sfx.done();
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          /* clipboard blocked: the URL bar still has the link */
        }
      }}
      className="press inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium text-ink-2 hover:bg-line-2/70 hover:text-ink"
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={copied ? 'y' : 'n'}
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.5, opacity: 0 }}
          transition={SPRING.snap}
          className="grid place-items-center"
        >
          {copied ? <CheckIcon size={13} weight="bold" className="text-risk-0" /> : <LinkSimpleIcon size={14} weight="bold" />}
        </motion.span>
      </AnimatePresence>
      <span aria-live="polite">{copied ? 'Link copied' : 'Share'}</span>
    </button>
  );
}

/** Save the plan to this device, so it opens on a ghat with no signal. */
function SaveOffline({ onSave }: Readonly<{ onSave: () => Promise<boolean> }>) {
  const [state, setState] = useState<'idle' | 'saved' | 'failed'>('idle');
  return (
    <button
      type="button"
      onClick={() => {
        void onSave().then((ok) => {
          if (ok) sfx.done();
          setState(ok ? 'saved' : 'failed');
        });
      }}
      disabled={state === 'saved'}
      title="Keep this plan on this device, for when there's no signal"
      className="press inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium text-ink-2 hover:text-ink disabled:opacity-80"
    >
      {state === 'saved' ? <CheckIcon size={13} weight="bold" className="text-risk-0" /> : <CloudArrowDownIcon size={14} weight="bold" />}
      <span aria-live="polite">{{ idle: 'Offline', saved: 'Saved', failed: 'Not saved' }[state]}</span>
    </button>
  );
}
