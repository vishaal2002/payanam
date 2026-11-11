import { GearSixIcon, PlayIcon, XIcon } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useThemePref } from '../../hooks/useColorScheme';
import type { UnitSystem } from '../../lib/format';
import { SPRING } from '../../lib/motion';
import { resolvedTheme, setThemePref, type ThemePref } from '../../lib/theme';
import { useSound } from '../../hooks/useSound';
import { clock } from '../../lib/format';
import { providerName, weather, weatherMonitor } from '../../weather';
import { openMeteoIsFreeTier } from '../../weather/providers/openMeteo';
import { setSoundEnabled, sfx } from '../../sound';

interface SettingsProps {
  units: UnitSystem;
  onUnits: (u: UnitSystem) => void;
  onReplayIntro: () => void;
}

/**
 * Settings live behind one button: units, appearance, the intro, and where the data comes from.
 * A popover, not a page: it opens from the button it belongs to and closes on Escape or outside.
 */
export function Settings({ units, onUnits, onReplayIntro }: Readonly<SettingsProps>) {
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const theme = useThemePref();
  const sound = useSound();
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    root.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label="Settings"
        onClick={() => {
          if (open) sfx.close();
          else sfx.open();
          setOpen((o) => !o);
        }}
        className={`press glass grid size-11 place-items-center rounded-full ${open ? 'text-ink' : 'text-ink-2 hover:text-ink'}`}
      >
        <motion.span animate={{ rotate: open ? 90 : 0 }} transition={SPRING.snap} className="grid place-items-center">
          {open ? <XIcon size={18} weight="bold" /> : <GearSixIcon size={19} weight="duotone" />}
        </motion.span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            id={id}
            role="dialog"
            aria-label="Settings"
            initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: -8, filter: 'blur(4px)' }}
            animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4, filter: 'blur(2px)', transition: { duration: 0.15 } }}
            transition={SPRING.snap}
            className="glass absolute right-0 top-[calc(100%+10px)] w-[300px] origin-top-right rounded-[22px] p-2"
          >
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
            <Group label="Appearance">
              <Segmented<ThemePref>
                name="Appearance"
                value={theme}
                onChange={(v) => {
                  setThemePref(v);
                  sfx.theme(resolvedTheme() === 'dark');
                }}
                options={[
                  ['auto', 'Auto'],
                  ['light', 'Day'],
                  ['dark', 'Night'],
                ]}
              />
            </Group>
            <Group label="Sound">
              <Segmented<'on' | 'off'>
                name="Sound"
                value={sound === 'off' ? 'off' : 'on'}
                onChange={(v) => {
                  setSoundEnabled(v === 'on');
                  if (v === 'on') sfx.hello();
                }}
                options={[
                  ['on', 'On'],
                  ['off', 'Off'],
                ]}
              />
            </Group>
            <Group label="Weather sources">
              <WeatherSources />
            </Group>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onReplayIntro();
              }}
              className="press mt-1 flex w-full items-center justify-between rounded-[14px] px-3 py-2.5 text-left text-[13px] font-medium text-ink hover:bg-line-2/70"
            >
              Replay the intro
              <PlayIcon size={14} weight="fill" className="text-ink-3" />
            </button>
            <div className="mt-1 border-t border-line-2 px-3 pb-1.5 pt-3 text-[11px] leading-relaxed text-ink-3">
              Forecasts from <Credit href="https://open-meteo.com">Open-Meteo</Credit>, or <Credit href="https://api.met.no/">MET Norway</Credit> when it can’t
              answer (both CC BY 4.0). Air quality from Open-Meteo (CAMS). Routes from{' '}
              <Credit href="https://project-osrm.org">OSRM</Credit>. Terrain from <Credit href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</Credit>.
              Places from <Credit href="https://www.wikipedia.org">Wikipedia</Credit>. Map data © <Credit href="https://www.openstreetmap.org/copyright">OpenStreetMap</Credit> contributors.
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The provider chain as it stands: which answers first, which is resting, and today's usage here. */
function WeatherSources() {
  const statuses = useSyncExternalStore(weatherMonitor.subscribe, weatherMonitor.getSnapshot);
  // Read when the popover opens (it mounts fresh each time), which is when someone looks.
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
      <div className="mb-1.5 px-2 text-[11.5px] font-medium text-ink-3">{label}</div>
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
      className="flex rounded-[14px] bg-sunken p-1 shadow-[inset_0_0_0_1px_var(--line-2)]"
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
            className={`press relative min-h-9 flex-1 rounded-[10px] px-2 text-[12.5px] font-medium ${on ? 'text-bg' : 'text-ink-2 hover:text-ink'}`}
          >
            {on && <motion.span layoutId={`seg-${name}`} className="absolute inset-0 rounded-[10px] bg-ink" transition={SPRING.snap} aria-hidden />}
            <span className="relative">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
