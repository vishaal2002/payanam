import { CaretDownIcon, NavigationArrowIcon } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useId, useRef, useState } from 'react';
import type { Evaluation, Plan } from '../../domain/window';
import { appleMapsUrl, googleMapsUrl, midpoint, prefersAppleMaps, type NavTrip } from '../../lib/navigate';
import { EASE } from '../../lib/motion';
import type { TripRequest } from '../../lib/trip';
import { sfx } from '../../sound';
import { PRIMARY, QUIET } from './buttons';


function navTrip(plan: Plan, selected: Evaluation, trip: TripRequest): NavTrip {
  const journey = plan.journeys[selected.journeyIndex]!;
  return {
    from: trip.from,
    to: trip.to,
    via: trip.via,
    mode: trip.mode,
    // The router's first route is what the app picks anyway; steer only onto an alternative.
    steer: selected.journeyIndex === 0 ? null : midpoint(journey.path),
  };
}

/**
 * When it's time to go: open the trip in the navigation app, for turn-by-turn and live traffic.
 * Payanam decided when and which way; on an alternative route, a point halfway along it keeps the
 * app on the same road. On Apple devices it's a menu of Apple Maps and Google Maps; elsewhere one
 * link to Google Maps.
 */
export function NavigateMenu({ plan, selected, trip, quiet = false }: Readonly<{ plan: Plan; selected: Evaluation; trip: TripRequest; /** A secondary action, outlined. */ quiet?: boolean }>) {
  const look = quiet ? QUIET : PRIMARY;
  const id = useId();
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const nav = navTrip(plan, selected, trip);
  const summary = plan.journeys[selected.journeyIndex]!.summary;
  const road = summary ? `, by ${summary}` : '';
  const apple = prefersAppleMaps();

  useEffect(() => {
    if (!open) return;
    wrap.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        wrap.current?.querySelector<HTMLElement>('button')?.focus();
      } else if (wrap.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  if (!apple) {
    return (
      <a href={googleMapsUrl(nav)} target="_blank" rel="noopener noreferrer" className={look} title={`Open this trip in Google Maps${road}`}>
        <NavigationArrowIcon size={15} weight="bold" aria-hidden />
        Navigate in Google Maps
      </a>
    );
  }

  const items = [
    {
      label: 'Apple Maps',
      href: appleMapsUrl(nav),
      // Apple Maps routes between two points only.
      note: trip.via?.length ? 'Without your stops on the way' : nav.steer ? 'May choose its own way' : 'Start to destination',
    },
    { label: 'Google Maps', href: googleMapsUrl(nav), note: road ? `Follows the route${road}` : 'Follows this route' },
  ];

  return (
    <div ref={wrap} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={`${id}-menu`}
        onClick={() => {
          sfx.tap();
          setOpen((o) => !o);
        }}
        className={look}
      >
        <NavigationArrowIcon size={15} weight="bold" aria-hidden />
        Navigate
        <CaretDownIcon size={12} weight="bold" aria-hidden className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            id={`${id}-menu`}
            role="menu"
            aria-label="Open the trip in"
            initial={reduce ? false : { opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: EASE.glide }}
            className="absolute left-0 top-[calc(100%+6px)] z-30 w-64 origin-top-left rounded-[16px] bg-raised p-1.5 shadow-[inset_0_0_0_1px_var(--line),0_18px_40px_-18px_rgb(var(--shadow)/0.6)]"
          >
            {items.map((it) => (
              <a
                key={it.label}
                role="menuitem"
                href={it.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpen(false)}
                className="flex min-h-11 flex-col justify-center rounded-[11px] px-3 py-2 hover:bg-sunken focus-visible:bg-sunken"
              >
                <span className="text-[14px] font-medium text-ink">{it.label}</span>
                <span className="text-[13px] text-ink-3">{it.note}</span>
              </a>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
