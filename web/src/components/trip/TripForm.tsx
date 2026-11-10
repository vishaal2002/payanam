import { ArrowRightIcon, ArrowsDownUpIcon } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import { useState, type FormEvent } from 'react';
import type { Place } from '../../api/places';
import { MODE_ORDER, MODES, type ModeId } from '../../domain/modes';
import { weight, type UnitSystem } from '../../lib/format';
import { MODE_ICON } from '../../lib/modeIcons';
import type { TripRequest } from '../../lib/trip';
import { MagneticButton } from '../ui/motion';
import { PlaceField } from './PlaceField';

interface TripFormProps {
  initial: TripRequest | null;
  busy: boolean;
  units: UnitSystem;
  onSubmit: (t: TripRequest) => void;
}

export function TripForm({ initial, busy, units, onSubmit }: Readonly<TripFormProps>) {
  const [from, setFrom] = useState<Place | null>(initial?.from ?? null);
  const [to, setTo] = useState<Place | null>(initial?.to ?? null);
  const [mode, setMode] = useState<ModeId>(initial?.mode ?? 'car');
  const [loadLbs, setLoadLbs] = useState(initial?.loadLbs || 38_000);
  const [touched, setTouched] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (from && to) onSubmit({ from, to, mode, loadLbs });
  };

  const m = MODES[mode];

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      {/* From and To as one object, joined by the route line, like the trip itself. */}
      <div className="relative rounded-[20px] bg-raised shadow-[inset_0_0_0_1px_var(--line),0_10px_30px_-18px_rgb(var(--shadow)/0.35)]">
        <span className="pointer-events-none absolute bottom-[26px] left-[19px] top-[26px] w-px border-l border-dashed border-ink-3/60" aria-hidden />
        <PlaceField
          stacked
          label="From"
          placeholder="Starting from"
          value={from}
          onChange={setFrom}
          near={to ?? undefined}
          canLocate
          marker={<span className="relative z-10 size-[11px] shrink-0 rounded-full border-[2.5px] border-ink bg-raised" aria-hidden />}
          error={touched && !from ? 'Choose a starting point.' : undefined}
        />
        <div className="ml-10 mr-12 h-px bg-line-2" />
        <PlaceField
          stacked
          label="To"
          placeholder="Going to"
          value={to}
          onChange={setTo}
          near={from ?? undefined}
          marker={<span className="relative z-10 size-[11px] shrink-0 rounded-[3px] bg-brand" aria-hidden />}
          error={touched && !to ? 'Choose a destination.' : undefined}
        />
        <button
          type="button"
          onClick={() => {
            setFrom(to);
            setTo(from);
          }}
          aria-label="Swap start and destination"
          className="press absolute right-3 top-1/2 z-10 grid size-8 -translate-y-1/2 place-items-center rounded-full bg-bg text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:text-ink active:scale-90"
        >
          <ArrowsDownUpIcon size={14} weight="bold" />
        </button>
      </div>

      <fieldset>
        <legend className="mb-2 text-[13px] font-medium text-ink-2">How you’re travelling</legend>
        <div className="grid grid-cols-5 gap-1 rounded-2xl bg-bg/70 p-1 shadow-[inset_0_0_0_1px_var(--line-2)]" role="radiogroup">
          {MODE_ORDER.map((id) => {
            const Icon = MODE_ICON[id];
            const selected = id === mode;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setMode(id)}
                className={`press relative flex flex-col items-center gap-1 rounded-xl py-2.5 text-[11px] font-medium ${
                  selected ? 'text-bg' : 'text-ink-2 hover:text-ink'
                }`}
              >
                {selected && (
                  <motion.span
                    layoutId="mode-pill"
                    className="absolute inset-0 rounded-xl bg-ink shadow-[0_8px_20px_-8px_rgb(var(--shadow)/0.6)]"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    aria-hidden
                  />
                )}
                <Icon size={19} weight={selected ? 'fill' : 'regular'} className="relative" aria-hidden />
                <span className="relative">{MODES[id].label}</span>
              </button>
            );
          })}
        </div>
        <motion.p key={mode} initial={{ opacity: 0, y: 3 }} animate={{ opacity: 1, y: 0 }} className="mt-2 text-xs leading-relaxed text-ink-3">
          {m.blurb}
        </motion.p>
      </fieldset>

      {m.usesLoad && (
        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="overflow-hidden">
          <div className="mb-1.5 flex items-baseline justify-between">
            <label htmlFor="load" className="text-[13px] font-medium text-ink-2">
              Load weight
            </label>
            <span className="font-mono text-sm tnum text-ink">{weight(loadLbs, units)}</span>
          </div>
          <input
            id="load"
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

      <MagneticButton
        type="submit"
        disabled={busy}
        icon={<ArrowRightIcon size={16} weight="bold" />}
        className="h-[58px] w-full overflow-hidden bg-brand text-[15px] font-semibold text-brand-ink shadow-[0_16px_34px_-14px_var(--brand)] hover:shadow-[0_20px_40px_-14px_var(--brand)] disabled:opacity-70"
      >
        {busy && <span className="shimmer absolute inset-0 -left-6 -right-40 opacity-25" aria-hidden />}
        <span className="relative">{busy ? 'Reading the road ahead…' : 'Find my window'}</span>
      </MagneticButton>
    </form>
  );
}
