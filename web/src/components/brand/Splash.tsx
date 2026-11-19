import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react';
import { MoonStarsIcon, SpeakerHighIcon, SpeakerSlashIcon, SteeringWheelIcon, SunHorizonIcon } from '@phosphor-icons/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { config } from '../../config/env';
import { useSound } from '../../hooks/useSound';
import { BRAND_IDS } from '../../lib/brand';
import { EASE, SPRING } from '../../lib/motion';
import {
  BANNER_DROP,
  BREAKER,
  CLOCK_FROM_MIN,
  CLOCK_TO_MIN,
  DAWN_AT,
  DAWN_S,
  DRIVE_DELAY,
  DRIVE_S,
  HOLD_MS,
  HORN_AT,
  IRIS_DELAY,
  IRIS_S,
  MARK_AT,
  REDUCED_HOLD_MS,
  TAGLINE_AT,
  TAMIL_AT,
  hopAt,
  letterAt,
} from '../../lib/splash';
import { justUnlocked, setSoundEnabled, soundState, splashScore, subscribeSound, type SoundState, type SplashScore } from '../../sound';
import { DRIVE_OFF_S } from '../../sound/splash';
import { BrandMark } from '../ui/Wordmark';
import { AutoRickshaw } from './AutoRickshaw';

/**
 * The brand reveal: "an auto brings the name, and the morning with it".
 *
 *   0.0s  Before dawn. The pulli (a kolam's dot lattice) glimmers under a night sky and a clock in
 *         the corner reads 5:41. Crickets; off-screen, the meter flag goes down and the starter
 *         lever is pulled: you hear the auto before you see it.
 *   0.5   An auto rickshaw putters in from the left, headlamp on, towing a cloth banner that reads
 *         "Payanam". Its back wheel lays a kolam line through the pulli on the road, one unbroken
 *         line, the way a kolam is drawn. Two passengers wave. It hops a speed breaker.
 *   1.9   As it pulls up, the sky turns: the night lifts, a warm flare rises behind the name, the
 *         headlamp is no longer needed and the clock stops at first light.
 *   2.1   The milestone rises out of the road. Pom-pom on the horn.
 *   2.3   The ropes let go, the banner drops away, and the name it carried settles as the wordmark.
 *   2.7   பயணம் is written under it.
 *   3.5   Hand-off: the auto drives off to the right, the mark and name fly into the planner, and
 *         the scene irises open from the milestone onto the live map underneath.
 *
 * Every beat has a sound placed on its frame (sound/splash), from the same timeline (lib/splash).
 * Click or any key skips. Reduced motion gets the finished picture, held briefly, then a fade.
 */

/** Width of the auto's drawing in its own units (see AutoRickshaw). */
const AUTO_W = 220;
const WHEEL_R = 16.5;
/** The banner's cloth, two shapes it flaps between. */
const CLOTH = [
  'M0 3 Q 25 0 50 3 T 100 3 L 100 37 Q 75 40 50 37 T 0 37 Z',
  'M0 3 Q 25 6 50 3 T 100 3 L 100 37 Q 75 34 50 37 T 0 37 Z',
];

/**
 * The kolam the auto lays on the road: pulli in a row, and one line weaving over one dot and under
 * the next. Two masks over plain fills, so both take the theme's colours.
 */
const tile = (shapes: string) => {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 11'>${shapes}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
};
const KOLAM_MASK = { maskRepeat: 'repeat-x', WebkitMaskRepeat: 'repeat-x', maskSize: '0.5em 100%', WebkitMaskSize: '0.5em 100%' } as const;
const KOLAM_DOTS = {
  ...KOLAM_MASK,
  maskImage: tile("<circle cx='6' cy='5.5' r='1.5'/><circle cx='18' cy='5.5' r='1.5'/>"),
  WebkitMaskImage: tile("<circle cx='6' cy='5.5' r='1.5'/><circle cx='18' cy='5.5' r='1.5'/>"),
};
const WEAVE = "<path d='M0 5.5 C3 5.5 3 1.2 6 1.2 S9 5.5 12 5.5 S15 9.8 18 9.8 S21 5.5 24 5.5' fill='none' stroke='black' stroke-width='1.5'/>";
const KOLAM_LINE = { ...KOLAM_MASK, maskImage: tile(WEAVE), WebkitMaskImage: tile(WEAVE) };

/** A little four-point sparkle of joy, popping above the passengers. */
function Sparkle({ x, y, delay, size = 1 }: Readonly<{ x: number; y: number; delay: number; size?: number }>) {
  const s = 5 * size;
  return (
    <motion.path
      d={`M${x} ${y - s} Q${x + s * 0.18} ${y - s * 0.18} ${x + s} ${y} Q${x + s * 0.18} ${y + s * 0.18} ${x} ${y + s} Q${x - s * 0.18} ${y + s * 0.18} ${x - s} ${y} Q${x - s * 0.18} ${y - s * 0.18} ${x} ${y - s} Z`}
      fill="var(--milestone)"
      style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
      initial={{ scale: 0, opacity: 0 }}
      animate={{ scale: [0, 1.15, 0.9, 0], opacity: [0, 1, 1, 0], y: [0, -6, -10, -14] }}
      transition={{ duration: 0.8, delay, ease: 'easeOut', times: [0, 0.3, 0.7, 1] }}
    />
  );
}

function Reveal({ onDone }: Readonly<{ onDone: () => void }>) {
  const reduce = useReducedMotion();
  const still = Boolean(reduce);
  const root = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLSpanElement>(null);
  const autoRef = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  const score = useRef<SplashScore | null>(null);
  const sound = useSound();
  const letters = [...config.appName];

  // The convoy (banner, ropes, auto) drives `offset` px in from the left to its spot.
  const progress = useMotionValue(still ? 1 : 0);
  const offset = useMotionValue(typeof window === 'undefined' ? 1600 : window.innerWidth);
  const unit = useMotionValue(1);
  const away = useMotionValue(0);
  const honk = useMotionValue(0);
  const driveX = useTransform(() => -(1 - progress.get()) * offset.get());
  const autoX = useTransform(() => driveX.get() + away.get());
  const wheel = useTransform(() => (autoX.get() / (WHEEL_R * unit.get())) * (180 / Math.PI));
  const lift = useTransform(progress, (p) => (still ? 0 : hopAt(p) * 7));
  // The passengers hop a beat behind the auto, and come down a beat after it.
  const lagged = useSpring(lift, { stiffness: 380, damping: 9, mass: 0.7 });
  const bounce = useTransform(() => (lagged.get() - lift.get()) * 1.5);
  const breakerX = useTransform(() => -offset.get() * (1 - BREAKER));
  // The trail stays put on the road while the auto that lays it moves on: it cancels the auto's travel.
  const trailX = useTransform(autoX, (v) => -v);
  const night = useMotionValue(still ? 0 : 0.93);
  const beam = useMotionValue(still ? 0 : 1);
  const minutes = useMotionValue(still ? CLOCK_TO_MIN : CLOCK_FROM_MIN);
  const clock = useTransform(minutes, (m) => `${Math.floor(m / 60)}:${String(Math.floor(m % 60)).padStart(2, '0')}`);
  const [day, setDay] = useState(still);
  useMotionValueEvent(night, 'change', (v) => {
    if (v < 0.45 && !day) setDay(true);
  });

  const finish = useCallback(() => {
    if (done.current) return;
    done.current = true;
    // The iris opens from wherever the milestone sits on this screen.
    const m = markRef.current?.getBoundingClientRect();
    if (m && root.current) {
      root.current.style.setProperty('--ox', `${m.left + m.width / 2}px`);
      root.current.style.setProperty('--oy', `${m.top + m.height / 2}px`);
    }
    if (!still) {
      // A goodbye pom, and off it goes to the right.
      animate(honk, [0, 1, 0], { duration: 0.2 });
      animate(away, window.innerWidth, { duration: DRIVE_OFF_S, ease: EASE.depart });
    }
    score.current?.handoff();
    onDone();
  }, [onDone, still, honk, away]);

  useLayoutEffect(() => {
    const r = autoRef.current?.getBoundingClientRect();
    if (!r) return;
    // The auto is already drawn at its start (shifted by autoX): measure where it parks without that shift.
    offset.set(r.right - autoX.get() + 24);
    unit.set(r.width / AUTO_W);
  }, [offset, unit, autoX]);

  useEffect(() => {
    // The score and the drive start on the same instant, so every cue lands on its frame.
    const s = splashScore(performance.now(), still);
    score.current = s;
    const controls = still
      ? []
      : [
          animate(progress, 1, { duration: DRIVE_S, delay: DRIVE_DELAY, ease: EASE.route }),
          animate(honk, [0, 1, 0, 0, 1, 0], {
            duration: HORN_AT[1] - HORN_AT[0] + 0.2,
            delay: HORN_AT[0],
            times: [0, 0.12, 0.42, 0.5, 0.62, 1],
          }),
          animate(night, 0, { duration: DAWN_S, delay: DAWN_AT, ease: EASE.glide }),
          animate(beam, 0, { duration: DAWN_S * 0.8, delay: DAWN_AT + 0.1, ease: 'easeOut' }),
          animate(minutes, CLOCK_TO_MIN, { duration: DAWN_AT + DAWN_S, ease: [0.3, 0, 0.6, 1] }),
        ];
    const timer = window.setTimeout(finish, still ? REDUCED_HOLD_MS : HOLD_MS);
    const skip = () => finish();
    window.addEventListener('keydown', skip);
    return () => {
      for (const c of controls) c.stop();
      window.clearTimeout(timer);
      window.removeEventListener('keydown', skip);
      s.dispose();
    };
  }, [finish, progress, honk, night, beam, minutes, still]);

  const diag = typeof window === 'undefined' ? 2400 : Math.hypot(window.innerWidth, window.innerHeight) + 40;
  const late = (s: number) => (still ? 0 : s);

  return (
    <motion.div
      ref={root}
      role="presentation"
      onClick={finish}
      className="fixed inset-0 z-[1500] cursor-pointer overflow-hidden bg-bg"
      style={{
        // An iris: a hole that grows from the milestone, revealing the app underneath.
        ['--r' as string]: '0px',
        maskImage: 'radial-gradient(circle at var(--ox, 50%) var(--oy, 50%), transparent var(--r), #000 calc(var(--r) + 1.5px))',
        WebkitMaskImage: 'radial-gradient(circle at var(--ox, 50%) var(--oy, 50%), transparent var(--r), #000 calc(var(--r) + 1.5px))',
      }}
      exit={still ? { opacity: 0, transition: { duration: 0.3 } } : { '--r': `${diag}px`, transition: { duration: IRIS_S, ease: EASE.glide, delay: IRIS_DELAY } }}
    >
      {/* Pulli: the kolam's dot lattice ripples out from the centre, the ground the road runs on. */}
      <motion.div
        aria-hidden
        className="pulli absolute inset-0 opacity-80"
        style={{
          ['--reveal' as string]: still ? '2400px' : '0px',
          maskImage: 'radial-gradient(circle at 50% 52%, #000 calc(var(--reveal) * 0.35), rgb(0 0 0 / 0.35) calc(var(--reveal) * 0.7), transparent var(--reveal))',
          WebkitMaskImage: 'radial-gradient(circle at 50% 52%, #000 calc(var(--reveal) * 0.35), rgb(0 0 0 / 0.35) calc(var(--reveal) * 0.7), transparent var(--reveal))',
        }}
        animate={{ ['--reveal' as string]: '2400px' }}
        exit={{ opacity: 0, transition: { duration: 0.3 } }}
        transition={{ duration: 2.6, ease: EASE.glide }}
      />
      {/* A soft pool of light where the name will land. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_45%_at_50%_52%,var(--bg)_30%,transparent_75%)]" />

      {/* The night it starts in, lifting as the auto pulls up; then the first warm light, low behind the name. */}
      {!still && (
        <>
          <motion.div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,#060a1a_0%,#0c1430_52%,#1d2345_100%)]"
            style={{ opacity: night }}
            exit={{ opacity: 0, transition: { duration: 0.2 } }}
          />
          <motion.div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_42%_at_50%_64%,rgb(242_183_5/0.42),rgb(240_128_28/0.12)_45%,transparent_72%)]"
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 1, 0] }}
            exit={{ opacity: 0, transition: { duration: 0.2 } }}
            transition={{ duration: 1.7, delay: DAWN_AT, times: [0, 0.3, 1], ease: 'easeOut' }}
          />
        </>
      )}

      {/* The hour, running to first light. Difference blending keeps it legible on night and on day. */}
      <motion.p
        aria-hidden
        className="absolute left-5 top-5 inline-flex items-center gap-2 font-mono text-[12px] tnum text-white mix-blend-difference sm:left-7 sm:top-6"
        initial={{ opacity: 0 }}
        animate={{ opacity: still ? 0 : [0, 0.85, 0.85, 0] }}
        exit={{ opacity: 0, transition: { duration: 0.15 } }}
        transition={{ duration: HOLD_MS / 1000 - 0.2, times: [0, 0.08, 0.82, 1] }}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={day ? 'sun' : 'moon'}
            className="inline-flex"
            initial={{ opacity: 0, y: 6, rotate: -30 }}
            animate={{ opacity: 1, y: 0, rotate: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={SPRING.snap}
          >
            {day ? <SunHorizonIcon size={15} weight="duotone" /> : <MoonStarsIcon size={15} weight="duotone" />}
          </motion.span>
        </AnimatePresence>
        <motion.span>{clock}</motion.span>
      </motion.p>

      <div className="absolute inset-0 grid place-items-center px-4">
        <div className="relative flex flex-col items-start">
          {/* The lockup, the same shape as the header's so the hand-off scales cleanly, with the auto parked beside it. */}
          <div className="relative flex items-end gap-[0.32em] text-[34px] text-ink sm:text-[54px] lg:text-[76px]">
            {/* The road, right across the screen. */}
            <motion.span
              aria-hidden
              className="pointer-events-none absolute -bottom-[0.04em] left-[-100vw] right-[-100vw] h-[0.035em] min-h-px rounded-full bg-line"
              initial={still ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.2 } }}
              transition={{ duration: 0.5, delay: 0.1 }}
            />

            <span ref={markRef} className="relative inline-flex">
              <motion.span layoutId={BRAND_IDS.mark} layoutCrossfade={false} className="relative inline-flex origin-bottom">
                <motion.span
                  className="inline-flex origin-bottom"
                  initial={still ? false : { scaleY: 0.1, scaleX: 0.5, opacity: 0 }}
                  animate={{ scaleY: 1, scaleX: 1, opacity: 1 }}
                  transition={{ ...SPRING.settle, delay: late(MARK_AT) }}
                >
                  <BrandMark size={0.78 * 76} className="h-[1.1em] w-auto" />
                </motion.span>
              </motion.span>
            </span>

            <motion.span layoutId={BRAND_IDS.name} layoutCrossfade={false} className="display relative leading-none [text-wrap:nowrap]" aria-label={config.appName}>
              {/* The banner the auto tows in: cloth, flapping, with a stitched hem. It drops away on arrival. */}
              {!still && (
                <motion.span aria-hidden className="pointer-events-none absolute -inset-x-[0.2em] -bottom-[0.1em] -top-[0.14em] block" style={{ x: driveX }}>
                  <motion.span
                    className="absolute inset-0 block origin-bottom drop-shadow-[0_6px_10px_rgb(var(--shadow)/0.18)]"
                    initial={{ opacity: 1 }}
                    animate={{ opacity: 0, y: '0.7em', rotate: -4, scaleY: 0.3 }}
                    transition={{ duration: 0.45, ease: EASE.depart, delay: BANNER_DROP }}
                  >
                    <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
                      <motion.path
                        d={CLOTH[0]}
                        fill="var(--raised)"
                        stroke="var(--line)"
                        strokeWidth={1}
                        vectorEffect="non-scaling-stroke"
                        animate={{ d: CLOTH }}
                        transition={{ duration: 0.22, repeat: Infinity, repeatType: 'mirror', ease: 'easeInOut' }}
                      />
                      <rect x={2.2} y={7} width={95.6} height={26} fill="none" stroke="var(--brand)" strokeWidth={1.2} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" opacity={0.7} />
                    </svg>
                    {/* Marigold tabs at the hem's corners. */}
                    <span className="absolute -left-[0.06em] top-1/2 size-[0.16em] -translate-y-1/2 rounded-full bg-[#f0801c]" />
                    <span className="absolute -right-[0.06em] top-1/2 size-[0.16em] -translate-y-1/2 rounded-full bg-[#f0801c]" />
                  </motion.span>
                </motion.span>
              )}
              <motion.span className="relative inline-block" style={{ x: driveX }}>
                {letters.map((ch, i) => (
                  <motion.span
                    key={i}
                    aria-hidden
                    className="inline-block"
                    animate={still ? undefined : { y: ['0em', '-0.16em', '0em'], scale: [1, 1.07, 1] }}
                    transition={{ duration: 0.5, ease: 'easeOut', delay: letterAt(i), times: [0, 0.4, 1] }}
                  >
                    {ch}
                  </motion.span>
                ))}
              </motion.span>
            </motion.span>

            {/* The auto, with the ropes that tow the banner, parked beside the name. */}
            <motion.div ref={autoRef} className="relative ml-[0.3em] w-[2.3em] shrink-0 sm:w-[2.7em] lg:w-[3em]" style={{ x: autoX }} exit={{ opacity: 1 }}>
              {/* The line the auto draws: a kolam weave through pulli on the road, laid by the back wheel. */}
              <span aria-hidden className="pointer-events-none absolute bottom-[-0.13em] right-[74%] h-[0.22em] w-[200vw] overflow-hidden">
                <motion.span className="absolute inset-0 block" style={{ x: trailX }}>
                  <span className="absolute inset-0 block bg-ink-3" style={KOLAM_DOTS} />
                  <span className="absolute inset-0 block bg-[var(--milestone)]" style={KOLAM_LINE} />
                </motion.span>
              </span>
              {!still && (
                <motion.span
                  aria-hidden
                  className="absolute bottom-0 left-1/2 block h-[0.1em] w-[0.7em] rounded-t-full bg-[repeating-linear-gradient(90deg,var(--milestone)_0_0.12em,var(--ink)_0.12em_0.24em)]"
                  style={{ x: breakerX, translateX: '-50%' }}
                  animate={{ opacity: [1, 1, 0] }}
                  transition={{ duration: 0.3, delay: BANNER_DROP, times: [0, 0.1, 1] }}
                />
              )}
              <AutoRickshaw wheel={wheel} lift={lift} bounce={bounce} honk={honk} beam={still ? undefined : beam} running still={still} className="block h-auto w-full">
                {!still && (
                  <>
                    <motion.g animate={{ opacity: 0 }} transition={{ duration: 0.18, delay: BANNER_DROP }}>
                      <path d="M-40 74 Q -12 66 18 36" fill="none" stroke="var(--ink-2)" strokeWidth={1.3} strokeLinecap="round" />
                      <path d="M-40 134 Q -14 126 15 106" fill="none" stroke="var(--ink-2)" strokeWidth={1.3} strokeLinecap="round" />
                      {/* Bunting on the top rope. */}
                      {[
                        [-30, 70, '#f0801c'],
                        [-17, 64, 'var(--brand)'],
                        [-4, 55, '#2f8a3e'],
                      ].map(([x, y, c]) => (
                        <path key={String(x)} d={`M${x} ${y} l7 -2.5 l-1.5 9 z`} fill={String(c)} />
                      ))}
                    </motion.g>
                    <Sparkle x={42} y={2} delay={HORN_AT[0]} />
                    <Sparkle x={112} y={-4} delay={HORN_AT[0] + 0.08} size={1.3} />
                    <Sparkle x={78} y={-12} delay={HORN_AT[1]} size={0.8} />
                  </>
                )}
              </AutoRickshaw>
            </motion.div>
          </div>

          {/* Under the line the auto drew, the name is written in Tamil. */}
          <motion.div className="relative mt-3 w-full pl-[1.24em] text-[34px] sm:mt-4 sm:text-[54px] lg:text-[76px]" exit={{ opacity: 0, transition: { duration: 0.2 } }}>
            <div className="mt-5 flex items-baseline justify-between gap-6">
              <motion.span
                lang="ta"
                className="font-tamil text-[20px] font-medium text-ink-2 sm:text-[26px]"
                initial={still ? false : { clipPath: 'inset(0 100% 0 0)' }}
                animate={{ clipPath: 'inset(0 0% 0 0)' }}
                transition={{ duration: 0.9, ease: EASE.glide, delay: late(TAMIL_AT) }}
              >
                பயணம்
              </motion.span>
              <motion.span
                className="hidden font-mono text-[10.5px] uppercase tracking-[0.22em] text-ink-3 sm:inline"
                initial={still ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...SPRING.settle, delay: late(TAGLINE_AT) }}
              >
                Every road, at the hour you reach it
              </motion.span>
            </div>
          </motion.div>
        </div>
      </div>

      <motion.p
        className="absolute bottom-7 left-5 font-mono sm:inset-x-0 sm:bottom-6 sm:left-0 sm:text-center text-[10px] uppercase tracking-[0.24em] text-ink-3"
        initial={{ opacity: 0 }}
        animate={{ opacity: 0.8 }}
        exit={{ opacity: 0, transition: { duration: 0.15 } }}
        transition={{ delay: late(1.2), duration: 0.6 }}
      >
        Tap to skip
      </motion.p>

      {/* Sound: the browser keeps a fresh page silent until you interact, so this is also the way in. */}
      <motion.button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          // The press itself may have been what unlocked sound: then it's on, as asked.
          if (justUnlocked()) setSoundEnabled(true);
          else setSoundEnabled(sound !== 'on');
        }}
        onKeyDown={(e) => e.stopPropagation()}
        aria-pressed={sound === 'on'}
        className="press glass absolute bottom-4 right-4 inline-flex min-h-10 items-center gap-2 rounded-full px-3.5 text-[12px] font-medium text-ink-2 hover:text-ink"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, transition: { duration: 0.15 } }}
        transition={{ delay: late(0.5), duration: 0.4 }}
      >
        {sound === 'on' ? <SpeakerHighIcon size={16} weight="duotone" aria-hidden /> : <SpeakerSlashIcon size={16} weight="duotone" aria-hidden />}
        {soundLabel(sound)}
      </motion.button>
    </motion.div>
  );
}

const soundLabel = (s: SoundState) => {
  if (s === 'on') return 'Sound on';
  return s === 'locked' ? 'Tap for sound' : 'Sound off';
};

/** How long to wait for the browser to say whether sound may start on its own. */
const PROBE_MS = 220;

type Phase = 'probe' | 'gate' | 'run';

/**
 * Sound is part of the reveal, so it starts on: where the browser lets a page play sound straight
 * away, the reveal runs at once with its score. Where it doesn't (most fresh loads), the reveal
 * waits on one press, the ignition, which is the gesture browsers require, and then runs with sound
 * from its first frame. With sound switched off, it runs at once in silence.
 */
export function Splash({ onDone }: Readonly<{ onDone: () => void }>) {
  const [phase, setPhase] = useState<Phase>(() => (soundState() === 'locked' ? 'probe' : 'run'));

  useEffect(() => {
    if (phase !== 'probe') return;
    const settle = () => {
      if (soundState() !== 'locked') setPhase('run');
    };
    const unsubscribe = subscribeSound(settle);
    const t = window.setTimeout(() => setPhase(soundState() === 'locked' ? 'gate' : 'run'), PROBE_MS);
    return () => {
      unsubscribe();
      window.clearTimeout(t);
    };
  }, [phase]);

  if (phase === 'run') return <Reveal onDone={onDone} />;
  return <Ignition ready={phase === 'gate'} onStart={() => setPhase('run')} />;
}

/** The start gate: one press to set off, which is also what lets the browser play the journey's sound. */
function Ignition({ ready, onStart }: Readonly<{ ready: boolean; onStart: () => void }>) {
  const reduce = useReducedMotion();
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!ready) return;
    button.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab' || e.key === 'Shift') return;
      e.preventDefault();
      onStart();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ready, onStart]);

  return (
    <motion.div
      role="dialog"
      aria-label="Start Payanam"
      onClick={ready ? onStart : undefined}
      className={`fixed inset-0 z-[1500] overflow-hidden bg-bg ${ready ? 'cursor-pointer' : ''}`}
      exit={{ opacity: 0, transition: { duration: 0.3 } }}
    >
      <div aria-hidden className="pulli absolute inset-0 opacity-50" />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_50%_40%_at_50%_50%,var(--bg)_35%,transparent_80%)]" />
      {ready && (
        <div className="absolute inset-0 grid place-items-center px-6">
          <motion.div
            className="flex flex-col items-center text-center"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 10, filter: 'blur(6px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            transition={SPRING.settle}
          >
            <span className="relative grid size-[92px] place-items-center">
              {!reduce && (
                <motion.span
                  aria-hidden
                  className="absolute inset-0 rounded-full border border-brand/50"
                  animate={{ scale: [1, 1.35], opacity: [0.7, 0] }}
                  transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
                />
              )}
              <button
                ref={button}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onStart();
                }}
                className="press relative grid size-[92px] place-items-center rounded-full bg-ink text-bg shadow-[0_18px_40px_-16px_var(--brand)] outline-offset-4"
                aria-describedby="ignition-hint"
              >
                <SteeringWheelIcon size={38} weight="duotone" aria-hidden />
                <span className="sr-only">Start the journey, with sound</span>
              </button>
            </span>
            <p className="title mt-6 text-[22px] text-ink sm:text-[26px]">Start the journey</p>
            <p id="ignition-hint" className="mt-1.5 text-[13px] text-ink-3">
              With sound. Tap anywhere or press any key.
            </p>
          </motion.div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSoundEnabled(false);
              onStart();
            }}
            className="press glass absolute bottom-4 right-4 inline-flex min-h-10 items-center gap-2 rounded-full px-3.5 text-[12px] font-medium text-ink-2 hover:text-ink"
          >
            <SpeakerSlashIcon size={16} weight="duotone" aria-hidden /> Start muted
          </button>
        </div>
      )}
    </motion.div>
  );
}
