import { ArrowRightIcon, CheckIcon, CloudArrowDownIcon, LinkSimpleIcon, PencilSimpleIcon } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useId, useMemo, useState } from 'react';
import { roadTraits, traitsLegend, type RoadTraits } from '../../domain/fingerprint';
import { MODES } from '../../domain/modes';
import type { Plan } from '../../domain/window';
import { useDestinationPhoto } from '../../hooks/useDestinationPhoto';
import { clock, clockLater, distance, duration, type UnitSystem } from '../../lib/format';
import { tripKey } from '../../lib/lastSeen';
import { JOURNEY_SURFACE } from '../../lib/layout';
import { MODE_ICON } from '../../lib/modeIcons';
import { EASE, SPRING } from '../../lib/motion';
import type { TripRequest } from '../../lib/trip';
import { sfx } from '../../sound';
import { Kolam } from '../brand/Kolam';
import { Photo } from '../ui/Photo';
import { useRoadTraits } from './roadMemory';

/**
 * The trip, as one object: a photo of where you're going (when Wikimedia has an honest one), the
 * two ends, how you travel and how far, the road's kolam, and what you can do with it. It shares a
 * layout id with the hero's composer, so the search becomes the journey.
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

const CONTROL =
  'press inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:bg-raised hover:text-ink disabled:opacity-80';

/** The banner's frame: Wikivoyage banners are about 7:1, too thin for a panel; portraits too tall. */
const bannerRatio = (w: number, h: number) => Math.min(3.4, Math.max(2.4, w / h));

export function JourneyHeader({ trip, plan, units, onEdit, onSaveOffline, savedMs }: Readonly<JourneyHeaderProps>) {
  const reduce = useReducedMotion();
  const Icon = MODE_ICON[trip.mode];
  const best = plan ? plan.journeys[plan.recommended.journeyIndex]! : null;
  const fastest = plan ? plan.journeys.reduce((a, b) => (b.totalS < a.totalS ? b : a)) : null;
  const shown = best ?? fastest;
  const photo = useDestinationPhoto({ name: trip.to.name, lat: trip.to.lat, lng: trip.to.lng, region: trip.to.detail || undefined });
  const banner = photo.status === 'ready' ? photo.photo : null;

  const key = tripKey(trip);
  const published = useRoadTraits(key);
  const traits = useMemo(() => published ?? (best ? roadTraits(best) : null), [published, best]);
  const legend = traits ? traitsLegend(traits, units) : null;

  const extras = [
    trip.via?.length ? `Via ${trip.via.map((v) => v.name).join(', ')}` : null,
    trip.evRangeKm ? `Electric, ${distance(trip.evRangeKm, units)} range` : null,
    plan?.deadlineMs ? `Arrive by ${clockLater(plan.deadlineMs, plan.createdMs)}` : null,
  ].filter(Boolean);

  return (
    <motion.div layoutId={JOURNEY_SURFACE} transition={SPRING.travel}>
      <h1 id="plan-title" tabIndex={-1} className="sr-only">
        {trip.from.name} to {trip.to.name}
      </h1>
      <AnimatePresence initial={false}>
        {banner && (
          <motion.div
            key={banner.file}
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, ease: EASE.glide }}
            className="relative -mx-4 -mt-1 mb-1 sm:-mx-5"
          >
            <Photo
              info={banner}
              sizes="(min-width: 1024px) 420px, (min-width: 768px) 720px, 100vw"
              ratio={bannerRatio(banner.width, banner.height)}
              priority
              fade
              units={units}
              alt={`${trip.to.name}${banner.kind === 'near' ? ', nearby' : ''}`}
              className="[&>div]:rounded-none"
            />
            {/* A firmer foot, so the names set over it read on any photo. */}
            <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-b from-transparent to-panel" />
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div
        initial={reduce ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...SPRING.settle, delay: reduce ? 0 : 0.18 }}
        className={banner ? 'relative -mt-8' : ''}
      >
        {/* From and to, joined by the road. */}
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5" aria-hidden>
          <span className="display text-[24px] leading-tight text-ink">{trip.from.name}</span>
          <ArrowRightIcon size={16} weight="bold" className="shrink-0 self-center text-ink-3" />
          <span className="display text-[24px] leading-tight text-ink">{trip.to.name}</span>
        </p>
        {(trip.from.detail || trip.to.detail) && (
          <p className="mt-0.5 text-[13px] text-ink-3">
            {[trip.from.detail, trip.to.detail].filter(Boolean).join(' to ')}
          </p>
        )}

        {/* Mode, distance, time: wraps onto a second line rather than cutting anything off. */}
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-2">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
            <Icon size={15} weight="fill" aria-hidden />
            {MODES[trip.mode].label}
          </span>
          {shown && (
            <span className="font-mono tnum">
              {distance(shown.distanceKm, units)} · {duration(shown.totalS)}
            </span>
          )}
          {extras.length > 0 && <span className="basis-full">{extras.join(' · ')}</span>}
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {traits && legend && <RoadMark traits={traits} seed={key} legend={legend} />}
          <span className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <button type="button" onClick={onEdit} className={CONTROL}>
              <PencilSimpleIcon size={13} weight="bold" aria-hidden /> Edit
            </button>
            <ShareLink />
            {onSaveOffline && savedMs === undefined && <SaveOffline onSave={onSaveOffline} />}
          </span>
        </div>

        {savedMs !== undefined && (
          <p className="mt-3 rounded-[12px] bg-[color-mix(in_srgb,var(--tone-care)_14%,transparent)] px-3 py-2 text-[13px] leading-snug text-ink-2">
            Offline copy saved {clock(savedMs, plan?.createdMs ?? savedMs)}. Departures and weather are as they were then; plan again when you have signal.
          </p>
        )}
      </motion.div>
    </motion.div>
  );
}

/** The road's kolam, small. Its legend is its name; hover or tap shows it in words. */
function RoadMark({ traits, seed, legend }: Readonly<{ traits: RoadTraits; seed: string; legend: string }>) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span className="group relative inline-flex">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-legend`}
        onClick={() => {
          sfx.tap();
          setOpen((o) => !o);
        }}
        className="press grid size-11 place-items-center rounded-full shadow-[inset_0_0_0_1px_var(--line-2)] hover:shadow-[inset_0_0_0_1px_var(--line)]"
      >
        <Kolam traits={traits} seed={seed} size={36} draw detail={false} title={`This road’s kolam: ${legend}`} />
      </button>
      <span
        id={`${id}-legend`}
        role="note"
        className={`pointer-events-none absolute left-0 top-[calc(100%+6px)] z-30 w-max max-w-[min(300px,80vw)] rounded-[12px] bg-ink px-3 py-2 text-[13px] leading-snug text-bg shadow-[0_14px_30px_-14px_rgb(var(--shadow)/0.6)] transition-opacity duration-200 ${
          open ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
        }`}
      >
        {legend}
      </span>
    </span>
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
      className={CONTROL}
    >
      {copied ? <CheckIcon size={13} weight="bold" className="text-risk-0-ink" aria-hidden /> : <LinkSimpleIcon size={14} weight="bold" aria-hidden />}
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
      className={CONTROL}
    >
      {state === 'saved' ? <CheckIcon size={13} weight="bold" className="text-risk-0-ink" aria-hidden /> : <CloudArrowDownIcon size={14} weight="bold" aria-hidden />}
      <span aria-live="polite">{{ idle: 'Offline', saved: 'Saved', failed: 'Not saved' }[state]}</span>
    </button>
  );
}
