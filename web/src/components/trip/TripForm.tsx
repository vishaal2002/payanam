import { ArrowRightIcon, ArrowsDownUpIcon, ArrowsLeftRightIcon, ClockIcon, LightningIcon, PlusIcon } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useRef, useState, type KeyboardEvent, type ReactNode, type SubmitEvent } from 'react';
import type { Place } from '../../api/places';
import { MODE_ORDER, MODES, type ModeId } from '../../domain/modes';
import { distance, weight, type UnitSystem } from '../../lib/format';
import { GESTURE_S, MODE_GESTURE, MODE_ICON, MODE_ORIGIN } from '../../lib/modeIcons';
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

/** A stop on the way, keyed so removing one doesn't hand its text to the next. */
interface Via {
  key: number;
  place: Place | null;
}

/**
 * The journey composer. From and To are one object joined by the route line, like the trip itself,
 * and stops on the way join that line between them. How you travel sits under it, and the one action
 * closes the row.
 *
 * The hero composer lays itself out by its own width (container queries), not the window's: the
 * ends sit side by side from 480 px, and the action joins the modes' row from 640 px.
 */
export function TripForm({ initial, busy, units, onSubmit, variant = 'stacked' }: Readonly<TripFormProps>) {
  const reduce = useReducedMotion();
  const [from, setFrom] = useState<Place | null>(initial?.from ?? null);
  const [to, setTo] = useState<Place | null>(initial?.to ?? null);
  const [mode, setMode] = useState<ModeId>(initial?.mode ?? 'car');
  const [loadLbs, setLoadLbs] = useState(initial?.loadLbs || 38_000);
  const [via, setVia] = useState<Via[]>(() => (initial?.via ?? []).map((place, key) => ({ key, place })));
  const [nextKey, setNextKey] = useState(() => initial?.via?.length ?? 0);
  const [fresh, setFresh] = useState<number | null>(null);
  const [arriveBy, setArriveBy] = useState<number | null>(initial?.arriveBy ?? null);
  const [evRange, setEvRange] = useState<number | null>(initial?.evRangeKm ?? null);
  const [touched, setTouched] = useState(false);
  const [swaps, setSwaps] = useState(0);
  const fromRef = useRef<HTMLDivElement>(null);
  const toRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const wide = variant === 'wide';

  const submit = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    setTouched(true);
    // One message at a time, and focus goes to the field it's about.
    if (!from || !to) {
      (!from ? fromRef : toRef).current?.querySelector('input')?.focus();
      return;
    }
    onSubmit({
      from,
      to,
      mode,
      loadLbs,
      via: via.map((v) => v.place).filter((v): v is Place => v !== null),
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
  const addStop = () => {
    sfx.tap();
    setVia([...via, { key: nextKey, place: null }]);
    setFresh(nextKey);
    setNextKey((k) => k + 1);
  };

  const m = MODES[mode];
  const startDot = <span className="relative z-10 size-[11px] shrink-0 rounded-full border-[2.5px] border-ink bg-raised" aria-hidden />;
  const endDot = <span className="relative z-10 h-[13px] w-[10px] shrink-0 rounded-t-[5px] rounded-b-[1.5px] bg-[linear-gradient(var(--milestone)_0_45%,var(--raised)_45%)] shadow-[inset_0_0_0_1.5px_var(--ink)]" aria-hidden />;
  const viaDot = <span className="relative z-10 ml-px size-[9px] shrink-0 rounded-full bg-ink-3" aria-hidden />;
  // The two ends side by side (wide composer, 480 px and up), or a column joined by the road.
  // Class names are written out whole so Tailwind can find them.
  const rowDivider = `ml-10 mr-14 h-px bg-line-2 ${wide ? '@min-[480px]:hidden' : ''}`;
  const inset = wide ? 'pr-14 @min-[480px]:pr-3' : 'pr-14';
  const fromError = touched && !from ? 'Choose a starting point.' : undefined;
  const toError = touched && from && !to ? 'Choose a destination.' : undefined;

  return (
    <form ref={formRef} onSubmit={submit} className={wide ? '@container space-y-3' : 'space-y-5'} noValidate>
      <div className={wide ? 'tile rounded-[20px] bg-raised p-1.5 shadow-[inset_0_0_0_1px_var(--line),0_24px_60px_-30px_rgb(var(--shadow)/0.55)]' : ''}>
        <div
          className={
            wide
              ? 'relative grid grid-cols-1 rounded-[14px] bg-sunken/60 @min-[480px]:grid-cols-[1fr_auto_1fr] @min-[480px]:items-center'
              : 'relative rounded-[16px] bg-raised shadow-[inset_0_0_0_1px_var(--line),0_10px_30px_-18px_rgb(var(--shadow)/0.35)]'
          }
        >
          {/* The road between the ends, through every stop. */}
          <span
            className={`pointer-events-none absolute bottom-[26px] left-[19px] top-[26px] w-px border-l border-dashed border-ink-3/60 ${wide ? '@min-[480px]:hidden' : ''}`}
            aria-hidden
          />
          <motion.div ref={fromRef} className="relative focus-within:z-20" key={`f${swaps}`} initial={reduce || !swaps ? false : { y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={SPRING.snap}>
            <PlaceField
              stacked
              label="From"
              placeholder="Starting from"
              value={from}
              onChange={setFrom}
              near={to ?? undefined}
              canLocate
              marker={startDot}
              inset={inset}
              error={fromError}
            />
          </motion.div>
          <div className={rowDivider} aria-hidden />
          {/*
            The swap sits on the line just under From: between the ends, or between From and the
            first stop. Its hit area is 44 px, wider than the ring you see.
          */}
          <button
            type="button"
            onClick={swap}
            aria-label="Swap start and destination"
            className={`press absolute right-3 top-[54px] z-10 grid size-9 -translate-y-1/2 place-items-center rounded-full text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] after:absolute after:-inset-1 after:rounded-full hover:text-ink active:scale-90 ${
              wide ? 'bg-raised @min-[480px]:static @min-[480px]:translate-y-0' : 'bg-bg'
            }`}
          >
            <ArrowsDownUpIcon size={15} weight="bold" className={wide ? '@min-[480px]:hidden' : ''} aria-hidden />
            {wide && <ArrowsLeftRightIcon size={15} weight="bold" className="hidden @min-[480px]:block" aria-hidden />}
          </button>

          {/* Stops: between the ends in a column; in a row of ends, on their own line under them. */}
          <div className={wide ? '@min-[480px]:order-last @min-[480px]:col-span-3' : ''}>
            <AnimatePresence initial={false}>
              {via.map((v, i) => (
                <Unfold key={v.key} className="relative focus-within:z-20">
                  {wide && <div className="ml-10 mr-3 hidden h-px bg-line-2 @min-[480px]:block" aria-hidden />}
                  <PlaceField
                    stacked
                    label={`Stop ${i + 1}`}
                    placeholder="Stop on the way"
                    value={v.place}
                    onChange={(p) => setVia(via.map((x) => (x.key === v.key ? { ...x, place: p } : x)))}
                    near={from ?? to ?? undefined}
                    marker={viaDot}
                    inset={inset}
                    autoFocus={fresh === v.key}
                    onRemove={() => {
                      sfx.tap();
                      setVia(via.filter((x) => x.key !== v.key));
                      // Focus would otherwise fall to the page: hand it to the stop chip.
                      // A frame later, once it's enabled again (it's disabled at the most stops).
                      requestAnimationFrame(() => formRef.current?.querySelector<HTMLButtonElement>('[data-add-stop]')?.focus());
                    }}
                  />
                  <div className={rowDivider} aria-hidden />
                </Unfold>
              ))}
            </AnimatePresence>
          </div>

          <motion.div ref={toRef} className="relative focus-within:z-20" key={`t${swaps}`} initial={reduce || !swaps ? false : { y: -16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={SPRING.snap}>
            <PlaceField stacked label="To" placeholder="Going to" value={to} onChange={setTo} near={from ?? undefined} marker={endDot} inset={inset} error={toError} />
          </motion.div>
        </div>

        {/* How you travel, and the one action. */}
        <div className={wide ? 'mt-1.5 flex flex-col gap-1.5 @min-[640px]:flex-row @min-[640px]:items-stretch' : 'mt-5'}>
          <ModePicker mode={mode} onChange={setMode} variant={variant} />
          {wide && (
            <MagneticButton
              type="submit"
              disabled={busy}
              icon={<ArrowRightIcon size={16} weight="bold" />}
              className="h-[54px] shrink-0 overflow-hidden bg-brand text-[15px] font-semibold text-brand-ink shadow-[0_16px_34px_-16px_var(--brand)] hover:shadow-[0_20px_40px_-14px_var(--brand)] disabled:opacity-70 @min-[640px]:h-auto @min-[640px]:min-h-[56px] @min-[640px]:w-[218px]"
            >
              {busy ? 'Reading the road…' : 'Find my window'}
            </MagneticButton>
          )}
        </div>
      </div>

      <AnimatePresence mode="popLayout" initial={false}>
        <motion.p
          key={mode}
          initial={reduce ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, transition: { duration: 0.12 } }}
          transition={SPRING.settle}
          className={`text-[13px] leading-relaxed text-ink-3 [text-wrap:pretty] ${wide ? 'px-2' : '-mt-3'}`}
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
              className="h-11 w-full accent-[var(--brand)]"
            />
            <p className="text-[13px] leading-relaxed text-ink-3">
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
        canAddStop={via.length < MAX_VIA}
        onAddStop={addStop}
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

/** Opens to its height and closes to nothing, clipped only while it moves (a stop's list must spill out). */
function Unfold({ children, className = '' }: Readonly<{ children: ReactNode; className?: string }>) {
  const reduce = useReducedMotion();
  const [still, setStill] = useState(Boolean(reduce));
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={SPRING.settle}
      onAnimationStart={() => setStill(false)}
      onAnimationComplete={() => setStill(true)}
      className={`${className} ${still ? '' : 'overflow-hidden'}`}
    >
      {children}
    </motion.div>
  );
}

/** Columns share the width by label length, so "Two-wheeler" fits on a 360 px phone without shrinking. */
const COLUMNS = MODE_ORDER.map((id) => `minmax(0, ${Math.max(1, MODES[id].label.length / 8).toFixed(2)}fr)`).join(' ');

/**
 * How you're travelling: one radio group, one tab stop (arrow keys, Home and End move the choice).
 * Every mode keeps its name on screen; the icon does a small move of its own when picked.
 */
function ModePicker({ mode, onChange, variant }: Readonly<{ mode: ModeId; onChange: (m: ModeId) => void; variant: 'wide' | 'stacked' }>) {
  const reduce = useReducedMotion();
  const wide = variant === 'wide';
  const labelId = `mode-label-${variant}`;
  const pick = (id: ModeId) => {
    if (id !== mode) sfx.tap();
    onChange(id);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = MODE_ORDER.indexOf(mode);
    const n = MODE_ORDER.length;
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % n;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + n) % n;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    if (next === null) return;
    e.preventDefault();
    pick(MODE_ORDER[next]!);
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <div className={wide ? 'min-w-0 flex-1' : ''}>
      <span id={labelId} className={wide ? 'sr-only' : 'mb-2 block text-[13px] font-medium text-ink-2'}>
        How you’re travelling
      </span>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        onKeyDown={onKeyDown}
        style={{ gridTemplateColumns: COLUMNS }}
        className={`@container/modes grid p-1 @min-[340px]/modes:gap-0.5 ${wide ? 'h-full rounded-[14px] bg-sunken/60' : 'rounded-2xl bg-bg/70 shadow-[inset_0_0_0_1px_var(--line-2)]'}`}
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
              tabIndex={selected ? 0 : -1}
              onClick={() => pick(id)}
              className={`press relative flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-[11px] px-0.5 py-1.5 text-[11px] font-medium leading-none tracking-[-0.01em] @min-[340px]/modes:text-[12px] @min-[340px]/modes:tracking-[-0.01em] @min-[580px]/modes:flex-row @min-[580px]/modes:gap-1.5 @min-[580px]/modes:text-[13px] ${
                selected ? 'text-bg' : 'text-ink-2 hover:text-ink'
              }`}
            >
              {selected && (
                <motion.span
                  layoutId={`mode-pill-${variant}`}
                  className="absolute inset-0 rounded-[11px] bg-ink shadow-[0_8px_20px_-8px_rgb(var(--shadow)/0.6)]"
                  transition={SPRING.snap}
                  aria-hidden
                />
              )}
              <motion.span
                className="relative inline-flex shrink-0"
                style={{ transformOrigin: MODE_ORIGIN[id] }}
                initial={false}
                animate={selected && !reduce ? MODE_GESTURE[id] : { x: 0, y: 0, rotate: 0, scaleY: 1 }}
                transition={{ duration: selected ? GESTURE_S : 0.18, ease: 'easeOut' }}
              >
                <Icon size={19} weight={selected ? 'fill' : 'regular'} aria-hidden />
              </motion.span>
              <span className="relative whitespace-nowrap">{MODES[id].label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** "YYYY-MM-DDTHH:mm" in local time, as a datetime-local input wants it. */
function localInput(ms: number): string {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

/**
 * Option chips are toggles, not a choice among modes: switched on, they take a Neel tint and edge,
 * so they never look like the solid ink of the picked mode.
 */
const chip = (on: boolean) =>
  `press inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium sm:min-h-10 disabled:opacity-50 ${
    on
      ? 'bg-[color-mix(in_srgb,var(--brand)_10%,transparent)] text-brand shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--brand)_60%,transparent)]'
      : 'text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:text-ink'
  }`;

interface TripOptionsProps {
  wide: boolean;
  variant: string;
  mode: ModeId;
  units: UnitSystem;
  canAddStop: boolean;
  onAddStop: () => void;
  arriveBy: number | null;
  setArriveBy: (ms: number | null) => void;
  evRange: number | null;
  setEvRange: (km: number | null) => void;
}

/**
 * The trip's optional shape: places to pass through (they open on the route, between the ends), a
 * time you must arrive by, and an electric vehicle's range. Each is a chip that opens its own
 * control, so the composer stays one row until you need more.
 */
function TripOptions({ wide, variant, mode, units, canAddStop, onAddStop, arriveBy, setArriveBy, evRange, setEvRange }: Readonly<TripOptionsProps>) {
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

  return (
    <div className={`space-y-2.5 ${wide ? 'px-1' : ''}`}>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Trip options">
        <button type="button" data-add-stop className={chip(false)} disabled={!canAddStop} onClick={onAddStop}>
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
        {arriveBy !== null && (
          <motion.div key="by" {...reveal} className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-[14px] bg-raised py-2 pl-3.5 pr-2 shadow-[inset_0_0_0_1px_var(--line)]">
              <label htmlFor={`by-${variant}`} className="text-[13px] font-medium text-ink-2">
                Arrive by
              </label>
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
                className="h-11 min-w-0 rounded-[10px] bg-sunken px-3 font-mono text-[16px] tnum text-ink shadow-[inset_0_0_0_1px_var(--line-2)] outline-none transition-shadow focus-visible:shadow-[inset_0_0_0_2px_var(--focus)] focus-visible:outline-none [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-55 hover:[&::-webkit-calendar-picker-indicator]:opacity-90 [&::-webkit-datetime-edit-fields-wrapper]:p-0"
              />
            </div>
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
                className="h-11 w-full accent-[var(--brand)]"
              />
              <p className="text-[13px] leading-relaxed text-ink-3">Payanam checks the gaps between chargers against 80% of this, for heat, hills and a busy charger.</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
