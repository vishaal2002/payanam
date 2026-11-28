import {
  ArrowCounterClockwiseIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CloudRainIcon,
  CoffeeIcon,
  DropIcon,
  FlagCheckeredIcon,
  GasPumpIcon,
  MapPinIcon,
  MountainsIcon,
  NavigationArrowIcon,
  PauseIcon,
  PlayIcon,
  SignpostIcon,
  SunHorizonIcon,
  XIcon,
  type Icon,
} from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import type { StripRowKind } from '../../domain/strip';
import { usePreviewFrame, type Preview } from '../../hooks/usePreview';
import { clockHero, clockParts, distance, type UnitSystem } from '../../lib/format';
import { EASE, SPRING } from '../../lib/motion';

const KIND_ICON: Record<StripRowKind, Icon> = {
  start: NavigationArrowIcon,
  end: FlagCheckeredIcon,
  place: MapPinIcon,
  border: SignpostIcon,
  river: DropIcon,
  pass: MountainsIcon,
  summit: MountainsIcon,
  sunrise: SunHorizonIcon,
  sunset: SunHorizonIcon,
  weather: CloudRainIcon,
  fuel: GasPumpIcon,
  gap: GasPumpIcon,
  break: CoffeeIcon,
  milestone: SignpostIcon,
};

/** The clock rounds to a step that suits the pace, so the digits tick instead of blurring. */
function stepMinutes(seconds: number, tripMs: number): number {
  const minutesPerSecond = tripMs / 60_000 / Math.max(1, seconds);
  if (minutesPerSecond <= 8) return 1;
  if (minutesPerSecond <= 30) return 5;
  return 15;
}

interface PreviewHudProps {
  preview: Preview;
  /** When the trip leaves and arrives at the departure shown, for the clock's rounding and the scrubber. */
  departMs: number;
  arriveMs: number;
  nowMs: number;
  units: UnitSystem;
  style?: CSSProperties;
  className?: string;
}

/**
 * The drive preview's heads-up display: the real clock at the auto (rolling digits), how far along
 * it is, the chapter it has reached, and the controls (pause, scrub, stop). Under reduced motion it
 * steps from chapter to chapter instead of playing.
 */
export function PreviewHud({ preview, departMs, arriveMs, nowMs, units, style, className = '' }: Readonly<PreviewHudProps>) {
  const reduce = useReducedMotion();
  const id = useId();
  const frame = usePreviewFrame(preview);
  const step = stepMinutes(preview.seconds, arriveMs - departMs) * 60_000;
  const shownMs = Math.round(frame.ms / step) * step;
  // Digits roll up as the clock moves on, and down when the preview is scrubbed back.
  const [last, setLast] = useState({ ms: shownMs, dir: 1 as 1 | -1 });
  if (last.ms !== shownMs) setLast({ ms: shownMs, dir: shownMs > last.ms ? 1 : -1 });
  const { main, period } = clockHero(shownMs);
  const { day } = clockParts(shownMs, nowMs);
  const chapter = preview.chapters[preview.chapterIndex];
  const ChapterIcon = chapter ? KIND_ICON[chapter.kind] : NavigationArrowIcon;
  const done = preview.status === 'done';
  const playing = preview.status === 'playing';

  return (
    <motion.section
      role="region"
      aria-labelledby={`${id}-title`}
      style={style}
      className={`glass pointer-events-auto w-full max-w-[560px] rounded-[22px] p-3 pb-2.5 ${className}`}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, y: 14, transition: { duration: 0.2, ease: EASE.depart } }}
      transition={SPRING.settle}
    >
      <h2 id={`${id}-title`} className="sr-only">
        Preview of the drive
      </h2>
      <div className="flex items-center gap-3">
        {preview.stepped ? (
          <div className="flex shrink-0 gap-1">
            <HudButton label="Previous stop on the way" onClick={preview.prev} disabled={preview.chapterIndex === 0}>
              <CaretLeftIcon size={16} weight="bold" />
            </HudButton>
            <HudButton label={done ? 'Arrived' : 'Next stop on the way'} onClick={preview.next} disabled={done} primary>
              <CaretRightIcon size={16} weight="bold" />
            </HudButton>
          </div>
        ) : (
          <HudButton label={done ? 'Play it again' : playing ? 'Pause the preview' : 'Resume the preview'} onClick={preview.toggle} primary>
            {done ? (
              <ArrowCounterClockwiseIcon size={16} weight="bold" />
            ) : playing ? (
              <PauseIcon size={16} weight="fill" />
            ) : (
              <PlayIcon size={16} weight="fill" className="translate-x-px" />
            )}
          </HudButton>
        )}

        <div className="min-w-0 flex-1" aria-hidden>
          <div className="flex items-baseline gap-1.5">
            <RollingText text={main} dir={last.dir} className="font-mono text-[28px] font-semibold leading-none tracking-[-0.02em] text-ink tnum" />
            {period && <span className="font-mono text-[13px] font-medium text-ink-2">{period}</span>}
            {day !== 'Today' && <span className="ml-1 text-[13px] font-medium text-ink-2">{day}</span>}
          </div>
          <p className="mt-1 font-mono text-[13px] text-ink-3 tnum">
            {distance(frame.km, units, 0)} <span className="text-ink-3/80">of {distance(preview.totalKm, units, 0)}</span>
          </p>
        </div>

        <HudButton label="Stop the preview" onClick={preview.stop}>
          <XIcon size={16} weight="bold" />
        </HudButton>
      </div>

      {/* The chapter reached: a place, a border, a river, the sun going down, the weather turning. */}
      <div className="relative mt-2.5 min-h-[44px] overflow-hidden" aria-live="polite" aria-atomic="true">
        <AnimatePresence mode="popLayout" initial={false}>
          {chapter && (
            <motion.div
              key={chapter.id}
              className="flex items-start gap-2.5"
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8 }}
              transition={{ duration: 0.32, ease: EASE.glide }}
            >
              <span
                className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-raised text-ink-2 shadow-[inset_0_0_0_1px_var(--line-2)]"
                style={chapter.level != null ? { color: `var(--risk-${chapter.level}-ink)` } : undefined}
                aria-hidden
              >
                <ChapterIcon size={15} weight="bold" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-semibold leading-tight text-ink">{chapter.title}</span>
                {chapter.detail && <span className="mt-0.5 block truncate text-[13px] text-ink-2">{chapter.detail}</span>}
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <Scrubber preview={preview} p={frame.p} label={`${clockParts(shownMs, nowMs).time}, ${distance(frame.km, units, 0)} along`} />
    </motion.section>
  );
}

function HudButton({ label, onClick, children, primary = false, disabled = false }: Readonly<{ label: string; onClick: () => void; children: ReactNode; primary?: boolean; disabled?: boolean }>) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      disabled={disabled}
      className={`press grid size-11 shrink-0 place-items-center rounded-full disabled:opacity-40 ${
        primary ? 'bg-ink text-bg shadow-[0_8px_18px_-8px_rgb(var(--shadow)/0.7)]' : 'text-ink-2 hover:bg-line-2/70 hover:text-ink'
      }`}
    >
      {children}
    </button>
  );
}

/** Progress along the drive, with a tick at each chapter. Dragging it scrubs the preview. */
function Scrubber({ preview, p, label }: Readonly<{ preview: Preview; p: number; label: string }>) {
  const total = Math.max(1, preview.totalKm);
  return (
    <div className="relative mt-2 h-6">
      <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-line-2" aria-hidden>
        <div className="h-full w-full origin-left rounded-full bg-ink" style={{ transform: `scaleX(${p})` }} />
      </div>
      {preview.chapters.map((c, i) => (
        <span
          key={c.id}
          aria-hidden
          className={`absolute top-1/2 block size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${i <= preview.chapterIndex ? 'bg-ink' : 'bg-line'}`}
          style={{ left: `${(c.km / total) * 100}%` }}
        />
      ))}
      <input
        type="range"
        min={0}
        max={1000}
        step={1}
        value={Math.round(p * 1000)}
        onChange={(e) => preview.seek(Number(e.target.value) / 1000)}
        aria-label="Position in the preview"
        aria-valuetext={label}
        className="absolute inset-x-0 -top-2.5 h-11 w-full cursor-ew-resize touch-none opacity-0"
      />
    </div>
  );
}

/**
 * Digits that roll as they change: up when the time gets later, down when it gets earlier. Each
 * character keeps its own slot, so only the digits that change move.
 */
function RollingText({ text, dir, className = '' }: Readonly<{ text: string; dir: 1 | -1; className?: string }>) {
  const chars = [...text];
  return (
    <span className={`inline-flex ${className}`}>
      {chars.map((ch, i) => (
        <RollingChar key={`${chars.length}-${i}`} ch={ch} dir={dir} />
      ))}
    </span>
  );
}

const roll = {
  enter: (dir: number) => ({ y: dir > 0 ? '100%' : '-100%' }),
  rest: { y: '0%' },
  leave: (dir: number) => ({ y: dir > 0 ? '-100%' : '100%' }),
};

function RollingChar({ ch, dir }: Readonly<{ ch: string; dir: 1 | -1 }>) {
  const reduce = useReducedMotion();
  if (!/\d/.test(ch) || reduce) return <span>{ch}</span>;
  return (
    <span className="relative inline-block h-[1em] overflow-hidden leading-none">
      <AnimatePresence mode="popLayout" initial={false} custom={dir}>
        <motion.span
          key={ch}
          className="inline-block"
          custom={dir}
          variants={roll}
          initial="enter"
          animate="rest"
          exit="leave"
          transition={{ duration: 0.18, ease: EASE.glide }}
        >
          {ch}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
