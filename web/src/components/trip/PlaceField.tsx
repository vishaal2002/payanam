import { CrosshairSimpleIcon, MapPinIcon, MapPinSimpleIcon, SpinnerGapIcon, XIcon } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { formatPlace, type Place } from '../../api/places';
import { usePlaceSearch } from '../../hooks/usePlaceSearch';
import { sfx } from '../../sound';
import { SPRING } from '../../lib/motion';
import { MiniAuto } from '../brand/MiniAuto';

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
  /** Focus the input when it mounts (a stop that was just added). */
  autoFocus?: boolean;
  /** Shows a remove button in the row (a stop on the way), in place of clearing. */
  onRemove?: () => void;
}

/** The list is at most this tall, and opens upward when the keyboard leaves less room below. */
const LIST_MAX = 320;
const LIST_MIN = 132;

/**
 * The part of a suggestion that matches what was typed, set in ink, with a milestone-yellow stroke
 * swept under it as the row arrives. The rest stays quiet.
 */
function Highlight({ text, query, delay, still }: Readonly<{ text: string; query: string; delay: number; still: boolean }>) {
  const q = query.trim();
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <motion.mark
        className="bg-transparent bg-[linear-gradient(var(--milestone),var(--milestone))] bg-left-bottom bg-no-repeat pb-px font-semibold text-ink"
        initial={still ? false : { backgroundSize: '0% 2px' }}
        animate={{ backgroundSize: '100% 2px' }}
        transition={{ duration: 0.45, ease: [0.32, 0.72, 0, 1], delay: delay + 0.12 }}
      >
        {text.slice(i, i + q.length)}
      </motion.mark>
      {text.slice(i + q.length)}
    </>
  );
}

/** While places are looked up: the auto putters across the top of the list, on a dotted road. */
function Searching({ query }: Readonly<{ query: string }>) {
  const reduce = useReducedMotion();
  return (
    <div className="px-2.5 pb-1 pt-2">
      <span className="relative block h-9 overflow-hidden" aria-hidden>
        <span className="absolute inset-x-0 bottom-1 border-b-2 border-dotted border-line" />
        {/* As wide as the list, so a percentage of it is a percentage of the road. */}
        <motion.span
          className="absolute inset-x-0 bottom-1 flex"
          initial={{ x: reduce ? '40%' : '-14%' }}
          animate={reduce ? undefined : { x: ['-14%', '100%'] }}
          transition={{ duration: 2.6, ease: 'linear', repeat: Infinity }}
        >
          <MiniAuto width={42} moving={!reduce} className="align-bottom" />
        </motion.span>
      </span>
      <span className="mt-1 block truncate font-mono text-[13px] text-ink-3">Looking for places called “{query.trim()}”</span>
    </div>
  );
}

/**
 * Where the list fits: below the field, or above it when the on-screen keyboard (which shrinks the
 * visual viewport, not the layout one) leaves too little room below. Measured while it's open.
 */
function useListRoom(open: boolean, anchor: RefObject<HTMLElement | null>) {
  const [room, setRoom] = useState({ up: false, max: LIST_MAX });
  useLayoutEffect(() => {
    if (!open) return;
    const vv = window.visualViewport;
    const measure = () => {
      const el = anchor.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const top = vv ? vv.offsetTop : 0;
      const bottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
      const below = bottom - r.bottom - 12;
      const above = r.top - top - 12;
      const up = below < LIST_MIN + 60 && above > below;
      const max = Math.max(LIST_MIN, Math.min(LIST_MAX, up ? above : below));
      setRoom((prev) => (prev.up === up && prev.max === max ? prev : { up, max }));
    };
    measure();
    vv?.addEventListener('resize', measure);
    vv?.addEventListener('scroll', measure);
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    return () => {
      vv?.removeEventListener('resize', measure);
      vv?.removeEventListener('scroll', measure);
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
    };
  }, [open, anchor]);
  return room;
}

export function PlaceField({ label, placeholder, value, onChange, near, canLocate, error, stacked, marker, inset = 'pr-14', autoFocus, onRemove }: Readonly<PlaceFieldProps>) {
  const id = useId();
  const reduce = useReducedMotion();
  const listId = `${id}-list`;
  const msgId = `${id}-msg`;
  const statusId = `${id}-status`;
  const inputRef = useRef<HTMLInputElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const [active, setActive] = useState(0);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);

  const shown = editing ? text : value ? formatPlace(value) : '';
  const { results, status } = usePlaceSearch(text, editing, near);
  const query = text.trim();
  const open = editing && query.length >= 2;
  // The list holds only places. Searching and "no match" sit in the same popover, outside the
  // listbox; an unavailable search is a row in the flow, so it never covers the controls below.
  const failed = open && status === 'error';
  const popover = open && !failed && (results.length > 0 || status === 'loading' || status === 'done');
  const expanded = popover && results.length > 0;
  const room = useListRoom(popover, rowRef);

  // A stop that was just added takes focus: the person asked for it, and is about to type.
  const focusOnMount = useRef(autoFocus);
  useEffect(() => {
    if (focusOnMount.current) inputRef.current?.focus();
  }, []);

  const choose = (p: Place) => {
    sfx.select();
    onChange(p);
    setEditing(false);
    setText('');
    setLocateError(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && editing) {
      // Close the list first; the field keeps focus.
      e.stopPropagation();
      setEditing(false);
      setText('');
      return;
    }
    if (!expanded) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && results[active]) {
      e.preventDefault();
      choose(results[active]);
    }
  };

  const locate = () => {
    if (!('geolocation' in navigator)) {
      setLocateError('Location is unavailable. Search for a place instead.');
      return;
    }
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

  // Once you start typing, the field is being fixed: the "choose a place" message steps aside.
  const message = editing && query ? null : (error ?? locateError);

  // What a screen reader hears as the search settles (the list itself is announced by focus).
  let announce = '';
  if (open && status === 'done') {
    announce = results.length
      ? `${results.length} ${results.length === 1 ? 'place' : 'places'} found. Use the arrow keys to choose.`
      : `No places match ${query}.`;
  }

  const iconButton = 'press -my-1 grid size-11 shrink-0 place-items-center rounded-full text-ink-3';

  return (
    <div className="relative">
      <label htmlFor={id} className={stacked ? 'sr-only' : 'mb-1 block text-[13px] font-medium text-ink-2'}>
        {label}
      </label>
      <div
        ref={rowRef}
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
          aria-expanded={expanded}
          aria-controls={expanded ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={expanded && results[active] ? `${listId}-${active}` : undefined}
          aria-invalid={Boolean(message)}
          aria-describedby={[message ? msgId : '', failed ? statusId : ''].filter(Boolean).join(' ') || undefined}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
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
          // 16 px at least: iOS zooms the page into any smaller input.
          className={`${stacked ? 'h-[54px] focus-visible:outline-none' : 'h-11'} min-w-0 flex-1 bg-transparent text-[16px] font-medium tracking-[-0.01em] text-ink outline-none placeholder:font-normal placeholder:text-ink-3`}
        />
        {status === 'loading' && open && <SpinnerGapIcon size={16} className="shrink-0 animate-spin text-ink-3" aria-hidden />}
        {onRemove ? (
          <button type="button" aria-label={`Remove ${label.toLowerCase()}`} onClick={onRemove} className={`${iconButton} hover:text-ink`}>
            <XIcon size={15} weight="bold" aria-hidden />
          </button>
        ) : (
          value &&
          !editing && (
            <button
              type="button"
              aria-label={`Clear ${label.toLowerCase()}`}
              onClick={() => {
                onChange(null);
                inputRef.current?.focus();
              }}
              className={`${iconButton} hover:text-ink`}
            >
              <XIcon size={15} aria-hidden />
            </button>
          )
        )}
        {canLocate && !value && !(editing && query) && (
          <button
            type="button"
            aria-label="Use my location"
            title="Use my location"
            onClick={locate}
            disabled={locating}
            className={`${iconButton} hover:text-brand disabled:opacity-50`}
          >
            {locating ? <SpinnerGapIcon size={17} className="animate-spin" aria-hidden /> : <CrosshairSimpleIcon size={17} aria-hidden />}
          </button>
        )}
      </div>

      {message && (
        <p id={msgId} role="alert" className={`text-[13px] text-risk-3 ${stacked ? 'pb-2.5 pl-[42px] pr-14' : 'mt-1'}`}>
          {message}
        </p>
      )}
      {failed && (
        <p id={statusId} role="status" className={`text-[13px] text-ink-2 ${stacked ? 'pb-2.5 pl-[42px] pr-14' : 'mt-1'}`}>
          Place search is unavailable right now. Try again in a moment.
        </p>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {announce}
      </span>

      {popover && (
        <motion.div
          initial={reduce ? false : { opacity: 0, y: room.up ? 6 : -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 500, damping: 36 }}
          style={{ maxHeight: room.max }}
          className={`absolute left-0 z-30 w-full min-w-[min(300px,calc(100vw-32px))] overflow-auto overscroll-contain rounded-[18px] bg-raised p-1.5 shadow-[inset_0_0_0_1px_var(--line),0_28px_60px_-24px_rgb(var(--shadow)/0.55)] ${
            room.up ? 'bottom-full mb-2 origin-bottom' : 'top-full mt-2 origin-top'
          }`}
        >
          {results.length > 0 && (
            <ul id={listId} role="listbox" aria-label={`${label} suggestions`}>
              <AnimatePresence initial={false}>
                {results.map((p, i) => (
                  <motion.li
                    key={p.id}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      choose(p);
                    }}
                    onMouseEnter={() => setActive(i)}
                    layout={reduce ? false : 'position'}
                    initial={reduce ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0, transition: { ...SPRING.settle, delay: reduce ? 0 : i * 0.04 } }}
                    exit={{ opacity: 0, transition: { duration: 0.12 } }}
                    className="relative flex min-h-12 cursor-pointer items-center gap-3 rounded-[12px] px-2.5 py-2"
                  >
                    {/* One highlight that glides from row to row, rather than rows lighting up in turn. */}
                    {i === active && (
                      <motion.span layoutId={`${listId}-active`} className="absolute inset-0 rounded-[12px] bg-sunken" transition={reduce ? { duration: 0 } : SPRING.snap} aria-hidden />
                    )}
                    <span className={`relative grid size-8 shrink-0 place-items-center rounded-[10px] transition-colors duration-200 ${i === active ? 'bg-ink text-bg' : 'bg-sunken text-ink-2'}`}>
                      <motion.span className="inline-flex" animate={i === active && !reduce ? { y: [0, -3, 0] } : { y: 0 }} transition={{ duration: 0.32, ease: 'easeOut' }}>
                        <MapPinSimpleIcon size={15} weight={i === active ? 'fill' : 'regular'} aria-hidden />
                      </motion.span>
                    </span>
                    <span className="relative min-w-0">
                      <span className="block truncate text-[15px] text-ink-2">
                        <Highlight text={p.name} query={text} delay={i * 0.04} still={Boolean(reduce)} />
                      </span>
                      {p.detail && <span className="block truncate text-[13px] text-ink-3">{p.detail}</span>}
                    </span>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
          {status === 'done' && results.length === 0 && (
            <div className="flex items-center gap-3 px-3 py-3 text-[14px] text-ink-2">
              <MiniAuto width={40} className="shrink-0" />
              <span>No places match “{query}”. Try a town or city name.</span>
            </div>
          )}
          {status === 'loading' && results.length === 0 && <Searching query={text} />}
        </motion.div>
      )}
    </div>
  );
}
