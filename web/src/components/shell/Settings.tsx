import { GearSixIcon, PlayIcon, XIcon } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useThemePref } from '../../hooks/useColorScheme';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useSoundSettings } from '../../hooks/useSound';
import { clock, type UnitSystem } from '../../lib/format';
import { SPRING } from '../../lib/motion';
import { resolvedTheme, setThemePref, type ThemePref } from '../../lib/theme';
import { setAmbienceEnabled, setSoundEnabled, setSoundVolume, sfx } from '../../sound';
import { providerName, weather, weatherMonitor } from '../../weather';
import { openMeteoIsFreeTier } from '../../weather/providers/openMeteo';

interface SettingsProps {
  units: UnitSystem;
  onUnits: (u: UnitSystem) => void;
  onReplayIntro: () => void;
}

/** Elements Tab can land on inside a container, in order. */
function tabbable(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  return [...root.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]')].filter(
    (el) => el.tabIndex >= 0 && !el.hasAttribute('disabled') && el.getClientRects().length > 0,
  );
}

/**
 * Settings live behind one button: sound, appearance, units, the intro, and where the data comes
 * from. On a wide screen it's a popover that belongs to its button and closes on Escape, a click
 * outside, or focus moving away. On a phone it's a sheet from the bottom over a scrim, holding focus
 * until it's closed.
 */
export function Settings({ units, onUnits, onReplayIntro }: Readonly<SettingsProps>) {
  const reduce = useReducedMotion();
  const phone = useMediaQuery('(max-width: 767px)');
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  const close = useCallback((restoreFocus: boolean) => {
    sfx.close();
    setOpen(false);
    if (restoreFocus) button.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(true);
        return;
      }
      // The phone sheet is modal: Tab cycles inside it.
      if (e.key !== 'Tab' || !phone) return;
      const els = tabbable(panel.current);
      if (els.length === 0) return;
      const first = els[0]!;
      const last = els[els.length - 1]!;
      const inside = panel.current?.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    // Popover only (the sheet has its own scrim): a press outside, or focus arriving anywhere else
    // on the page, closes it, as a disclosure should.
    const outside = (e: Event) => {
      if (!phone && !root.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    panel.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open, phone, close]);

  const body = (
    <SettingsBody
      units={units}
      onUnits={onUnits}
      onReplayIntro={() => {
        setOpen(false);
        onReplayIntro();
      }}
    />
  );

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-haspopup="dialog"
        aria-label="Settings"
        onClick={() => {
          if (open) close(false);
          else {
            sfx.open();
            setOpen(true);
          }
        }}
        className={`press glass grid size-11 place-items-center rounded-full ${open ? 'text-ink' : 'text-ink-2 hover:text-ink'}`}
      >
        <motion.span animate={{ rotate: open ? 90 : 0 }} transition={SPRING.snap} className="grid place-items-center">
          {open ? <XIcon size={18} weight="bold" /> : <GearSixIcon size={19} weight="duotone" />}
        </motion.span>
      </button>

      {phone ? (
        createPortal(
          <AnimatePresence>
            {open && (
              <div key="sheet" className="fixed inset-0 z-[1400]">
                <motion.div
                  aria-hidden
                  className="absolute inset-0 touch-none bg-[rgb(var(--shadow)/0.45)]"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.25 }}
                  onClick={() => close(true)}
                />
                <motion.div
                  ref={panel}
                  id={id}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby={`${id}-title`}
                  initial={reduce ? { opacity: 0 } : { y: '100%' }}
                  animate={reduce ? { opacity: 1 } : { y: 0 }}
                  exit={reduce ? { opacity: 0 } : { y: '100%', transition: { duration: 0.28, ease: [0.55, 0, 0.75, 0.2] } }}
                  transition={SPRING.travel}
                  className="absolute inset-x-0 bottom-0 flex max-h-[88dvh] flex-col rounded-t-[28px] bg-panel shadow-[0_-24px_50px_-28px_rgb(var(--shadow)/0.6)]"
                >
                  <div className="flex items-center justify-between px-5 pb-1 pt-3">
                    <h2 id={`${id}-title`} className="title text-ink">
                      Settings
                    </h2>
                    <button
                      type="button"
                      onClick={() => close(true)}
                      aria-label="Close settings"
                      className="press -mr-2 grid size-11 place-items-center rounded-full text-ink-2 hover:bg-line-2/70 hover:text-ink"
                    >
                      <XIcon size={18} weight="bold" />
                    </button>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-[max(16px,env(safe-area-inset-bottom))]">{body}</div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body,
        )
      ) : (
        <AnimatePresence>
          {open && (
            <motion.div
              ref={panel}
              id={id}
              role="dialog"
              aria-label="Settings"
              initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: -8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: -4, transition: { duration: 0.15 } }}
              transition={SPRING.snap}
              className="glass absolute right-0 top-[calc(100%+10px)] max-h-[calc(100dvh-96px)] w-[320px] origin-top-right overflow-y-auto overscroll-contain rounded-[22px] p-2"
            >
              {body}
            </motion.div>
          )}
        </AnimatePresence>
      )}
    </div>
  );
}

function SettingsBody({ units, onUnits, onReplayIntro }: Readonly<SettingsProps>) {
  const theme = useThemePref();
  const sound = useSoundSettings();
  const on = sound.pref === 'on';
  const volumeId = useId();
  const pct = Math.round(sound.volume * 100);

  return (
    <>
      <Group label="Sound">
        <Segmented<'on' | 'off'>
          name="Sound"
          value={on ? 'on' : 'off'}
          onChange={(v) => {
            setSoundEnabled(v === 'on');
            if (v === 'on') sfx.hello();
          }}
          options={[
            ['on', 'On'],
            ['off', 'Off'],
          ]}
        />
        <div className={`mt-2 px-2 transition-opacity ${on ? '' : 'opacity-60'}`}>
          <div className="flex items-baseline justify-between">
            <label htmlFor={volumeId} className="text-[13px] font-medium text-ink">
              Volume
            </label>
            <output htmlFor={volumeId} className="font-mono text-[13px] tnum text-ink-2">
              {pct}%
            </output>
          </div>
          <input
            id={volumeId}
            type="range"
            min={0}
            max={100}
            step={5}
            value={pct}
            disabled={!on}
            aria-valuetext={`${pct} percent`}
            onChange={(e) => setSoundVolume(Number(e.target.value) / 100)}
            // A tick at the new level, once the hand or key lets go, so you hear how loud it is.
            onPointerUp={() => sfx.tap()}
            onKeyUp={() => sfx.tap()}
            className="h-11 w-full cursor-pointer accent-brand disabled:cursor-not-allowed"
          />
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on && sound.ambience}
          disabled={!on}
          onClick={() => {
            sfx.tap();
            setAmbienceEnabled(!sound.ambience);
          }}
          className="press flex min-h-11 w-full items-center justify-between gap-3 rounded-[14px] px-2 py-2 text-left enabled:hover:bg-line-2/70 disabled:opacity-60"
        >
          <span className="min-w-0">
            <span className="block text-[13px] font-medium text-ink">Road ambience during previews</span>
            <span className="block text-[12px] leading-snug text-ink-3">Road hum, rain and wind from the forecast. Mood, not a recording.</span>
          </span>
          <span aria-hidden className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${on && sound.ambience ? 'bg-brand' : 'bg-sunken shadow-[inset_0_0_0_1px_var(--line)]'}`}>
            <motion.span
              className="absolute top-0.5 size-5 rounded-full bg-raised shadow-[0_1px_3px_rgb(var(--shadow)/0.35)]"
              animate={{ x: on && sound.ambience ? 18 : 2 }}
              transition={SPRING.snap}
            />
          </span>
        </button>
        {!on && <p className="px-2 pt-1 text-[12px] text-ink-3">Off until you turn it on. Nothing plays without your say.</p>}
      </Group>
      <Group label="Appearance">
        <Segmented<ThemePref>
          name="Appearance"
          value={theme}
          onChange={(v) => {
            setThemePref(v);
            sfx.theme(resolvedTheme() === 'dark');
          }}
          options={[
            ['light', 'Day'],
            ['dark', 'Night'],
            ['auto', 'System'],
          ]}
        />
      </Group>
      <Group label="Distances">
        <Segmented
          name="Distances"
          value={units}
          onChange={onUnits}
          options={[
            ['metric', 'Kilometres'],
            ['imperial', 'Miles'],
          ]}
        />
      </Group>
      <button
        type="button"
        onClick={onReplayIntro}
        className="press mt-1 flex min-h-11 w-full items-center justify-between rounded-[14px] px-3 text-left text-[13px] font-medium text-ink hover:bg-line-2/70"
      >
        Replay the intro
        <PlayIcon size={14} weight="fill" className="text-ink-3" aria-hidden />
      </button>
      <Group label="Weather sources">
        <WeatherSources />
      </Group>
      <div className="mt-1 border-t border-line-2 px-3 pb-1.5 pt-3 text-[12px] leading-relaxed text-ink-3">
        Forecasts from <Credit href="https://open-meteo.com">Open-Meteo</Credit>, or <Credit href="https://api.met.no/">MET Norway</Credit> when it can’t answer
        (both CC BY 4.0). Air quality from Open-Meteo (CAMS). Routes from <Credit href="https://project-osrm.org">OSRM</Credit>. Terrain from{' '}
        <Credit href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</Credit>. Places from <Credit href="https://www.wikipedia.org">Wikipedia</Credit>.
        Map data © <Credit href="https://www.openstreetmap.org/copyright">OpenStreetMap</Credit> contributors.
      </div>
    </>
  );
}

/** The provider chain as it stands: which answers first, which is resting, and today's usage here. */
function WeatherSources() {
  const statuses = useSyncExternalStore(weatherMonitor.subscribe, weatherMonitor.getSnapshot);
  // Read when the panel opens (it mounts fresh each time), which is when someone looks.
  const [now] = useState(Date.now);
  return (
    <ol className="space-y-1">
      {weather.order().map((id, i) => {
        const s = statuses.find((x) => x.id === id);
        const resting = s && s.restingUntil > now;
        const free = id === 'open-meteo' && openMeteoIsFreeTier();
        return (
          <li key={id} className="flex items-start gap-2.5 rounded-[12px] px-2 py-1.5">
            <span
              className={`mt-[5px] size-2 shrink-0 rounded-full ${resting ? 'bg-risk-1' : s?.lastError ? 'bg-risk-2' : 'bg-risk-0'}`}
              aria-hidden
            />
            <span className="min-w-0 flex-1 text-[12px] leading-snug">
              <span className="font-medium text-ink">{providerName(id)}</span>
              <span className="text-ink-3"> · {i === 0 ? 'first choice' : 'fallback'}</span>
              <span className="block text-ink-3">
                {resting ? `Resting until ${clock(s.restingUntil, now)} after an error` : s?.lastOkMs ? 'Answering' : 'Ready'}
                {' · '}
                {s?.today ?? 0} requests today{free ? ' of 10,000 (free, non-commercial)' : ''}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Credit({ href, children }: Readonly<{ href: string; children: ReactNode }>) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-ink-2 underline decoration-line underline-offset-2 hover:text-ink">
      {children}
    </a>
  );
}

function Group({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <div className="px-1 pb-2 pt-1.5">
      <div className="mb-1.5 px-2 text-[12px] font-medium text-ink-3">{label}</div>
      {children}
    </div>
  );
}

/** A segmented radio group: one ink pill that slides to the choice. */
export function Segmented<T extends string>({
  name,
  value,
  onChange,
  options,
}: Readonly<{ name: string; value: T; onChange: (v: T) => void; options: [T, string][] }>) {
  const move = (group: HTMLElement, dir: number) => {
    const i = options.findIndex(([v]) => v === value);
    const n = (i + dir + options.length) % options.length;
    onChange(options[n]![0]);
    group.querySelectorAll<HTMLButtonElement>('[role="radio"]')[n]?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label={name}
      className="flex rounded-[16px] bg-sunken p-1 shadow-[inset_0_0_0_1px_var(--line-2)]"
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          e.preventDefault();
          move(e.currentTarget, 1);
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault();
          move(e.currentTarget, -1);
        }
      }}
    >
      {options.map(([v, label]) => {
        const on = v === value;
        return (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => {
              if (v !== value) sfx.tap();
              onChange(v);
            }}
            className={`press relative min-h-11 flex-1 rounded-[12px] px-2 text-[13px] font-medium ${on ? 'text-bg' : 'text-ink-2 hover:text-ink'}`}
          >
            {on && <motion.span layoutId={`seg-${name}`} className="absolute inset-0 rounded-[12px] bg-ink" transition={SPRING.snap} aria-hidden />}
            <span className="relative">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
