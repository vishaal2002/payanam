import { CrosshairSimpleIcon, MapPinIcon, MapPinSimpleIcon, SpinnerGapIcon, XIcon } from '@phosphor-icons/react';
import { motion, useReducedMotion } from 'motion/react';
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { formatPlace, type Place } from '../../api/places';
import { usePlaceSearch } from '../../hooks/usePlaceSearch';
import { sfx } from '../../sound';

interface PlaceFieldProps {
  label: string;
  placeholder: string;
  value: Place | null;
  onChange: (p: Place | null) => void;
  /** Bias suggestions toward this point (usually the other end of the trip). */
  near?: { lat: number; lng: number };
  canLocate?: boolean;
  error?: string;
  /** Borderless row for a stacked group; the label is kept for screen readers only. */
  stacked?: boolean;
  /** Replaces the pin icon (e.g. the route dots in a stacked group). */
  marker?: ReactNode;
  /** Right padding of a stacked row (room for a control floating over it). */
  inset?: string;
}

/** The part of a suggestion that matches what was typed, set in ink; the rest stays quiet. */
function Highlight({ text, query }: Readonly<{ text: string; query: string }>) {
  const q = query.trim();
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="bg-transparent font-semibold text-ink">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

export function PlaceField({ label, placeholder, value, onChange, near, canLocate, error, stacked, marker, inset = 'pr-14' }: Readonly<PlaceFieldProps>) {
  const id = useId();
  const reduce = useReducedMotion();
  const listId = `${id}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const [active, setActive] = useState(0);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);

  const shown = editing ? text : value ? formatPlace(value) : '';
  const { results, status } = usePlaceSearch(text, editing, near);
  const open = editing && text.trim().length >= 2;

  const choose = (p: Place) => {
    sfx.select();
    onChange(p);
    setEditing(false);
    setText('');
    setLocateError(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!open) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && results[active]) {
      e.preventDefault();
      choose(results[active]);
    } else if (e.key === 'Escape') {
      setEditing(false);
      setText('');
    }
  };

  const locate = () => {
    if (!('geolocation' in navigator)) return;
    setLocating(true);
    setLocateError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        choose({
          id: 'here',
          name: 'Current location',
          detail: `${pos.coords.latitude.toFixed(3)}, ${pos.coords.longitude.toFixed(3)}`,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      () => {
        setLocating(false);
        setLocateError('Location is unavailable. Search for a place instead.');
      },
      { timeout: 10_000, maximumAge: 300_000 },
    );
  };

  const message = error ?? locateError;

  return (
    <div className="relative">
      <label htmlFor={id} className={stacked ? 'sr-only' : 'mb-1 block text-[13px] font-medium text-ink-2'}>
        {label}
      </label>
      <div
        className={
          stacked
            ? `flex items-center gap-3 rounded-[14px] pl-3.5 transition-shadow focus-within:shadow-[inset_0_0_0_2px_var(--focus)] ${inset}`
            : `flex items-center gap-2 rounded-xl border bg-raised px-3 transition-colors focus-within:border-brand ${
                message ? 'border-risk-3' : 'border-line'
              }`
        }
      >
        {marker ?? <MapPinIcon size={16} weight="duotone" className="shrink-0 text-ink-3" aria-hidden />}
        <input
          ref={inputRef}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
          aria-invalid={Boolean(message)}
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          value={shown}
          onChange={(e) => {
            setEditing(true);
            setText(e.target.value);
            setActive(0);
          }}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={() => setTimeout(() => setEditing(false), 120)}
          onKeyDown={onKeyDown}
          className={`${stacked ? 'h-[54px] focus-visible:outline-none' : 'h-11'} min-w-0 flex-1 bg-transparent text-[15.5px] font-medium tracking-[-0.01em] text-ink outline-none placeholder:font-normal placeholder:text-ink-3`}
        />
        {status === 'loading' && open && <SpinnerGapIcon size={16} className="animate-spin text-ink-3" aria-hidden />}
        {value && !editing && (
          <button
            type="button"
            aria-label={`Clear ${label.toLowerCase()}`}
            onClick={() => {
              onChange(null);
              inputRef.current?.focus();
            }}
            className="rounded-md p-1 text-ink-3 hover:text-ink"
          >
            <XIcon size={14} />
          </button>
        )}
        {canLocate && !value && (
          <button
            type="button"
            aria-label="Use my location"
            title="Use my location"
            onClick={locate}
            disabled={locating}
            className="rounded-md p-1 text-ink-3 hover:text-brand disabled:opacity-50"
          >
            {locating ? <SpinnerGapIcon size={16} className="animate-spin" /> : <CrosshairSimpleIcon size={16} />}
          </button>
        )}
      </div>
      {message && <p className={`text-xs text-risk-3 ${stacked ? 'px-3.5 pb-2 pl-9' : 'mt-1'}`}>{message}</p>}

      {open && (
        <motion.ul
          id={listId}
          role="listbox"
          aria-label={`${label} suggestions`}
          initial={reduce ? false : { opacity: 0, y: -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 500, damping: 36 }}
          className="absolute left-0 top-full z-30 mt-2 max-h-80 w-full min-w-[300px] origin-top overflow-auto rounded-[18px] bg-raised p-1.5 shadow-[inset_0_0_0_1px_var(--line),0_28px_60px_-24px_rgb(var(--shadow)/0.55)]"
        >
          {results.map((p, i) => (
            <li
              key={p.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(p);
              }}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer items-center gap-3 rounded-[12px] px-2.5 py-2 transition-colors ${i === active ? 'bg-sunken' : ''}`}
            >
              <span className={`grid size-8 shrink-0 place-items-center rounded-[10px] ${i === active ? 'bg-ink text-bg' : 'bg-sunken text-ink-2'}`}>
                <MapPinSimpleIcon size={15} weight={i === active ? 'fill' : 'regular'} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm text-ink-2">
                  <Highlight text={p.name} query={text} />
                </span>
                {p.detail && <span className="block truncate text-xs text-ink-3">{p.detail}</span>}
              </span>
            </li>
          ))}
          {status === 'done' && results.length === 0 && (
            <li className="px-3 py-3 text-sm text-ink-3">No places match “{text.trim()}”. Try a town or city name.</li>
          )}
          {status === 'error' && (
            <li className="px-3 py-3 text-sm text-risk-3">Place search is unavailable right now. Try again in a moment.</li>
          )}
          {status === 'loading' && results.length === 0 && (
            <li className="space-y-2 px-2.5 py-2" aria-label="Searching">
              {[0, 1, 2].map((k) => (
                <span key={k} className="flex items-center gap-3">
                  <span className="shimmer size-8 rounded-[10px]" />
                  <span className="shimmer h-3 rounded" style={{ width: `${62 - k * 14}%` }} />
                </span>
              ))}
            </li>
          )}
        </motion.ul>
      )}
    </div>
  );
}
