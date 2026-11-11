import { ArrowRightIcon, ArrowsDownUpIcon, ArrowsLeftRightIcon, ClockIcon, LightningIcon, PlusIcon, XIcon } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useState, type SubmitEvent } from 'react';
import type { Place } from '../../api/places';
import { MODE_ORDER, MODES, type ModeId } from '../../domain/modes';
import { distance, weight, type UnitSystem } from '../../lib/format';
import { MODE_ICON } from '../../lib/modeIcons';
import { SPRING } from '../../lib/motion';
import { canBeElectric, EV_RANGE, MAX_VIA, type TripRequest } from '../../lib/trip';
import { MagneticButton } from '../ui/motion';
import { PlaceField } from './PlaceField';
import { sfx } from '../../sound';

interface TripFormProps {
  initial: TripRequest | null;
  busy: boolean;
  units: UnitSystem;
  onSubmit: (t: TripRequest) => void;
  /** `wide`: the hero composer, ends side by side. `stacked`: inside the plan panel. */
  variant?: 'wide' | 'stacked';
}

/**
 * The journey composer. From and To are one object joined by the route line, like the trip itself;
 * how you travel sits under it, and the one action closes the row.
 */
export function TripForm({ initial, busy, units, onSubmit, variant = 'stacked' }: Readonly<TripFormProps>) {
  const reduce = useReducedMotion();
  const [from, setFrom] = useState<Place | null>(initial?.from ?? null);
  const [to, setTo] = useState<Place | null>(initial?.to ?? null);
  const [mode, setMode] = useState<ModeId>(initial?.mode ?? 'car');
  const [loadLbs, setLoadLbs] = useState(initial?.loadLbs || 38_000);
  const [via, setVia] = useState<(Place | null)[]>(initial?.via ?? []);
  const [arriveBy, setArriveBy] = useState<number | null>(initial?.arriveBy ?? null);
  const [evRange, setEvRange] = useState<number | null>(initial?.evRangeKm ?? null);
  const [touched, setTouched] = useState(false);
  const [swaps, setSwaps] = useState(0);
  const wide = variant === 'wide';

  const submit = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    setTouched(true);
    if (!from || !to) return;
    onSubmit({
      from,
      to,
      mode,
      loadLbs,
      via: via.filter((v): v is Place => v !== null),
      // A deadline that has already passed means nothing: plan as usual.
      arriveBy: arriveBy && arriveBy > Date.now() ? arriveBy : null,
      evRangeKm: canBeElectric(mode) ? evRange : null,
    });
  };
  const swap = () => {
    sfx.swap();
    setFrom(to);
    setTo(from);
    setSwaps((s) => s + 1);
  };

  const m = MODES[mode];
  const startDot = <span className="relative z-10 size-[11px] shrink-0 rounded-full border-[2.5px] border-ink bg-raised" aria-hidden />;
  const endDot = <span className="relative z-10 h-[13px] w-[10px] shrink-0 rounded-t-[5px] rounded-b-[1.5px] bg-[linear-gradient(var(--milestone)_0_45%,var(--raised)_45%)] shadow-[inset_0_0_0_1.5px_var(--ink)]" aria-hidden />;

  return (
    <form onSubmit={submit} className={wide ? 'space-y-3' : 'space-y-5'} noValidate>
      <div className={wide ? 'tile rounded-[20px] bg-raised p-1.5 shadow-[inset_0_0_0_1px_var(--line),0_24px_60px_-30px_rgb(var(--shadow)/0.55)]' : ''}>
        {/* The two ends. Wide: side by side with the swap between. Stacked: a column joined by the road. */}
        <div
          className={
            wide
              ? 'relative grid grid-cols-1 rounded-[14px] bg-sunken/60 md:grid-cols-[1fr_auto_1fr] md:items-center'
              : 'relative rounded-[16px] bg-raised shadow-[inset_0_0_0_1px_var(--line),0_10px_30px_-18px_rgb(var(--shadow)/0.35)]'
          }
        >
          <span
            className={`pointer-events-none absolute w-px border-l border-dashed border-ink-3/60 ${wide ? 'bottom-[26px] left-[19px] top-[26px] md:hidden' : 'bottom-[26px] left-[19px] top-[26px]'}`}
            aria-hidden
          />
          <motion.div key={`f${swaps}`} initial={reduce || !swaps ? false : { y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={SPRING.snap}>
            <PlaceField
              stacked
              label="From"
              placeholder="Starting from"
              value={from}
              onChange={setFrom}
              near={to ?? undefined}
              canLocate
              marker={startDot}
              inset={wide ? 'pr-14 md:pr-4' : undefined}
              error={touched && !from ? 'Choose a starting point.' : undefined}
            />
          </motion.div>
          {wide ? (
            <>
              <div className="ml-10 mr-12 h-px bg-line-2 md:hidden" />
              <button
                type="button"
                onClick={swap}
                aria-label="Swap start and destination"
                className="press absolute right-3 top-1/2 z-10 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-raised text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:text-ink active:scale-90 md:static md:translate-y-0"
              >
                <ArrowsDownUpIcon size={15} weight="bold" className="md:hidden" />
                <ArrowsLeftRightIcon size={15} weight="bold" className="hidden md:block" />
              </button>
            </>
          ) : (
            <>
              <div className="ml-10 mr-12 h-px bg-line-2" />
              <button
                type="button"
                onClick={swap}
                aria-label="Swap start and destination"
                className="press absolute right-3 top-1/2 z-10 grid size-8 -translate-y-1/2 place-items-center rounded-full bg-bg text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:text-ink active:scale-90"
              >
                <ArrowsDownUpIcon size={14} weight="bold" />
              </button>
            </>
          )}
          <motion.div key={`t${swaps}`} initial={reduce || !swaps ? false : { y: -16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={SPRING.snap}>
            <PlaceField
              stacked
              label="To"
              placeholder="Going to"
              value={to}
              onChange={setTo}
              near={from ?? undefined}
              marker={endDot}
              inset={wide ? 'pr-14 md:pr-4' : undefined}
              error={touched && !to ? 'Choose a destination.' : undefined}
            />
          </motion.div>
        </div>

        {/* How you travel, and the one action. */}
        <div className={wide ? 'mt-1.5 flex flex-col gap-1.5 sm:flex-row sm:items-stretch' : 'mt-5'}>
          <fieldset className={wide ? 'min-w-0 flex-1' : ''}>
            <legend className={wide ? 'sr-only' : 'mb-2 text-[13px] font-medium text-ink-2'}>How you’re travelling</legend>
            <div
              className={`grid grid-cols-5 gap-0.5 p-1 ${wide ? 'h-full rounded-[14px] bg-sunken/60' : 'rounded-2xl bg-bg/70 shadow-[inset_0_0_0_1px_var(--line-2)]'}`}
              role="radiogroup"
              aria-label="How you’re travelling"
            >
              {MODE_ORDER.map((id) => {
                const Icon = MODE_ICON[id];
                const selected = id === mode;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={MODES[id].label}
                    title={MODES[id].label}
                    onClick={() => {
                      if (id !== mode) sfx.tap();
                      setMode(id);
                    }}
                    className={`press relative flex min-h-11 flex-col items-center justify-center gap-1 rounded-[11px] py-2 text-[10.5px] font-medium ${
                      selected ? 'text-bg' : 'text-ink-2 hover:text-ink'
                    } ${wide ? 'sm:flex-row sm:gap-1.5 sm:text-[12px]' : ''}`}
                  >
                    {selected && (
                      <motion.span
                        layoutId={`mode-pill-${variant}`}
                        className="absolute inset-0 rounded-[11px] bg-ink shadow-[0_8px_20px_-8px_rgb(var(--shadow)/0.6)]"
                        transition={SPRING.snap}
                        aria-hidden
                      />
                    )}
                    <Icon size={18} weight={selected ? 'fill' : 'regular'} className="relative shrink-0" aria-hidden />
                    <span className={`relative ${wide ? 'sm:hidden xl:inline' : ''}`} aria-hidden>
                      {MODES[id].label}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {wide && (
            <MagneticButton
              type="submit"
              disabled={busy}
              icon={<ArrowRightIcon size={16} weight="bold" />}
              className="h-[56px] shrink-0 overflow-hidden bg-brand text-[15px] font-semibold text-brand-ink shadow-[0_16px_34px_-16px_var(--brand)] hover:shadow-[0_20px_40px_-14px_var(--brand)] disabled:opacity-70 sm:w-[218px]"
            >
              {busy ? 'Reading the road…' : 'Find my window'}
            </MagneticButton>
          )}
        </div>
      </div>

      <AnimatePresence mode="popLayout" initial={false}>
        <motion.p
          key={mode}
          initial={reduce ? false : { opacity: 0, y: 4, filter: 'blur(3px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          exit={{ opacity: 0, transition: { duration: 0.12 } }}
          transition={SPRING.settle}
          className={`text-xs leading-relaxed text-ink-3 ${wide ? 'px-2' : '-mt-3'}`}
        >
          {m.blurb}
        </motion.p>
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {m.usesLoad && (
          <motion.div
            initial={reduce ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={SPRING.settle}
            className={`overflow-hidden ${wide ? 'px-2' : ''}`}
          >
            <div className="mb-1.5 flex items-baseline justify-between">
              <label htmlFor={`load-${variant}`} className="text-[13px] font-medium text-ink-2">
                Load weight
              </label>
              <span className="font-mono text-sm tnum text-ink">{weight(loadLbs, units)}</span>
            </div>
            <input
              id={`load-${variant}`}
              type="range"
              min={5_000}
              max={80_000}
              step={500}
              value={loadLbs}
              onChange={(e) => setLoadLbs(Number(e.target.value))}
              className="w-full accent-[var(--brand)]"
            />
            <p className="mt-1 text-xs leading-relaxed text-ink-3">
              {units === 'imperial'
                ? 'Over 30,000 lb, 45 mph wind is no-go. Over 40,000 lb, 35 mph wind is severe.'
                : 'Over 13.6 t, 72 km/h wind is no-go. Over 18.1 t, 56 km/h wind is severe.'}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      <TripOptions
        wide={wide}
        variant={variant}
        mode={mode}
        units={units}
        from={from}
        to={to}
        via={via}
        setVia={setVia}
        arriveBy={arriveBy}
        setArriveBy={setArriveBy}
        evRange={evRange}
        setEvRange={setEvRange}
      />

      {!wide && (
        <MagneticButton
          type="submit"
          disabled={busy}
          icon={<ArrowRightIcon size={16} weight="bold" />}
          className="h-[56px] w-full overflow-hidden bg-brand text-[15px] font-semibold text-brand-ink shadow-[0_16px_34px_-16px_var(--brand)] hover:shadow-[0_20px_40px_-14px_var(--brand)] disabled:opacity-70"
        >
          {busy ? 'Reading the road…' : 'Find my window'}
        </MagneticButton>
      )}
    </form>
  );
}

/** "YYYY-MM-DDTHH:mm" in local time, as a datetime-local input wants it. */
function localInput(ms: number): string {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

const chip = (on: boolean) =>
  `press inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium ${
    on ? 'bg-ink text-bg' : 'text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:text-ink'
  }`;

interface TripOptionsProps {
  wide: boolean;
  variant: string;
  mode: ModeId;
  units: UnitSystem;
  from: Place | null;
  to: Place | null;
  via: (Place | null)[];
  setVia: (v: (Place | null)[]) => void;
  arriveBy: number | null;
  setArriveBy: (ms: number | null) => void;
  evRange: number | null;
  setEvRange: (km: number | null) => void;
}

/**
 * The trip's optional shape: places to pass through, a time you must arrive by, and an electric
 * vehicle's range. Each is a chip that opens its own control, so the composer stays one row until
 * you need more.
 */
function TripOptions({ wide, variant, mode, units, from, to, via, setVia, arriveBy, setArriveBy, evRange, setEvRange }: Readonly<TripOptionsProps>) {
  const reduce = useReducedMotion();
  const electric = canBeElectric(mode);
  const reveal = {
    initial: reduce ? false : { opacity: 0, height: 0 },
    animate: { opacity: 1, height: 'auto' },
    exit: { opacity: 0, height: 0 },
    transition: SPRING.settle,
  } as const;
  // The form's sense of "now", for the deadline's limits: fixed when it opens.
  const [now] = useState(() => Date.now());
  const dot = <span className="relative z-10 size-[9px] shrink-0 rounded-full bg-ink-3" aria-hidden />;

  return (
    <div className={`space-y-2.5 ${wide ? 'px-1' : ''}`}>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Trip options">
        <button
          type="button"
          className={chip(false)}
          disabled={via.length >= MAX_VIA}
          onClick={() => {
            sfx.tap();
            setVia([...via, null]);
          }}
        >
          <PlusIcon size={13} weight="bold" aria-hidden /> Stop on the way
        </button>
        <button
          type="button"
          aria-pressed={arriveBy !== null}
          className={chip(arriveBy !== null)}
          onClick={() => {
            sfx.tap();
            // Default: this evening, or tomorrow morning if it's already late.
            const d = new Date(now);
            d.setHours(d.getHours() < 15 ? 19 : 33, 0, 0, 0);
            setArriveBy(arriveBy === null ? d.getTime() : null);
          }}
        >
          <ClockIcon size={13} weight="bold" aria-hidden /> Arrive by
        </button>
        {electric && (
          <button
            type="button"
            aria-pressed={evRange !== null}
            className={chip(evRange !== null)}
            onClick={() => {
              sfx.tap();
              setEvRange(evRange === null ? EV_RANGE.initial : null);
            }}
          >
            <LightningIcon size={13} weight="bold" aria-hidden /> Electric
          </button>
        )}
      </div>

      <AnimatePresence initial={false}>
        {via.map((v, i) => (
          <motion.div key={`via-${i}`} {...reveal} className="overflow-hidden">
            <div className="relative flex items-center gap-1 rounded-[14px] bg-raised shadow-[inset_0_0_0_1px_var(--line)]">
              <div className="min-w-0 flex-1">
                <PlaceField
                  stacked
                  label={`Stop ${i + 1}`}
                  placeholder="Stop on the way"
                  value={v}
                  onChange={(p) => setVia(via.map((x, k) => (k === i ? p : x)))}
                  near={from ?? to ?? undefined}
                  marker={dot}
                />
              </div>
              <button
                type="button"
                aria-label={`Remove stop ${i + 1}`}
                onClick={() => {
                  sfx.tap();
                  setVia(via.filter((_, k) => k !== i));
                }}
                className="press mr-2 grid size-8 shrink-0 place-items-center rounded-full text-ink-3 hover:text-ink"
              >
                <XIcon size={14} weight="bold" />
              </button>
            </div>
          </motion.div>
        ))}

        {arriveBy !== null && (
          <motion.div key="by" {...reveal} className="overflow-hidden">
            <label htmlFor={`by-${variant}`} className="flex items-center justify-between gap-3 rounded-[14px] bg-raised px-3.5 py-2.5 shadow-[inset_0_0_0_1px_var(--line)]">
              <span className="text-[13px] font-medium text-ink-2">Arrive by</span>
              <input
                id={`by-${variant}`}
                type="datetime-local"
                value={localInput(arriveBy)}
                min={localInput(now)}
                max={localInput(now + 60 * 3_600_000)}
                onChange={(e) => {
                  const ms = new Date(e.target.value).getTime();
                  if (Number.isFinite(ms)) setArriveBy(ms);
                }}
                className="min-w-0 bg-transparent text-right font-mono text-[13px] tnum text-ink outline-none"
              />
            </label>
          </motion.div>
        )}

        {electric && evRange !== null && (
          <motion.div key="ev" {...reveal} className="overflow-hidden">
            <div className="rounded-[14px] bg-raised px-3.5 py-2.5 shadow-[inset_0_0_0_1px_var(--line)]">
              <div className="mb-1.5 flex items-baseline justify-between">
                <label htmlFor={`ev-${variant}`} className="text-[13px] font-medium text-ink-2">
                  Range on a full charge
                </label>
                <span className="font-mono text-sm tnum text-ink">{distance(evRange, units)}</span>
              </div>
              <input
                id={`ev-${variant}`}
                type="range"
                min={EV_RANGE.min}
                max={EV_RANGE.max}
                step={10}
                value={evRange}
                onChange={(e) => setEvRange(Number(e.target.value))}
                className="w-full accent-[var(--brand)]"
              />
              <p className="mt-1 text-xs leading-relaxed text-ink-3">Payanam checks the gaps between chargers against 80% of this, for heat, hills and a busy charger.</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
