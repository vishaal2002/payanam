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
import { MoonStarsIcon, SpeakerHighIcon, SunHorizonIcon } from '@phosphor-icons/react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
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
  TAMIL_S,
  hopAt,
  letterAt,
} from '../../lib/splash';
import { setSoundEnabled, splashScore, type SplashScore } from '../../sound';
import { DRIVE_OFF_S } from '../../sound/splash';
import { BrandMark } from '../ui/Wordmark';
import { AutoRickshaw } from './AutoRickshaw';

/**
 * The brand reveal: "an auto brings the name, and the morning with it".
 *
 *   0.0s  Before dawn. The pulli (a kolam's dot lattice) glimmers under a night sky and a clock in
 *         the corner reads 5:41. Crickets; off-screen, the meter flag goes down and the starter
 *         lever is pulled: you hear the auto before you see it.
 *   0.5   An auto rickshaw putters in from the left, headlamp on, towing a cloth banner, stretched
 *         between two battens and hemmed in marigold, that reads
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
 * It plays silently unless sound is on; "Turn the key" opts in and the score joins mid-reveal.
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
/** The marigold hems along the top and bottom edges, and the running stitch just inside them. */
const HEM_TOP = ['M0 4.6 Q 25 1.6 50 4.6 T 100 4.6', 'M0 4.6 Q 25 7.6 50 4.6 T 100 4.6'];
const HEM_BOTTOM = ['M0 35.4 Q 25 32.4 50 35.4 T 100 35.4', 'M0 35.4 Q 25 38.4 50 35.4 T 100 35.4'];
const STITCH_TOP = ['M1 8 Q 25 5 50 8 T 99 8', 'M1 8 Q 25 11 50 8 T 99 8'];
const STITCH_BOTTOM = ['M1 32 Q 25 29 50 32 T 99 32', 'M1 32 Q 25 35 50 32 T 99 32'];
/** It flaps while it's towed, then stops once it has dropped away. */
const FLAP = { duration: 0.22, repeat: Math.ceil((BANNER_DROP + 0.5) / 0.22), repeatType: 'mirror', ease: 'easeInOut' } as const;
const WOOD = '#8a6534';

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
  const chip = useRef<HTMLButtonElement>(null);
  const folds = `folds-${useId().replace(/[^\w-]/g, '')}`;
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
    const skip = (e: KeyboardEvent) => {
      // Tab reaches the splash's own buttons instead of skipping past them; modifiers alone do nothing.
      if (e.key === 'Tab') {
        if (!root.current?.contains(document.activeElement)) {
          e.preventDefault();
          chip.current?.focus();
        }
        return;
      }
      if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
      finish();
    };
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
          {/*
            The lockup, the same shape as the header's so the hand-off scales cleanly. The auto parks
            beside it without taking up room, so once it drives off the name sits in the centre.
          */}
          <div className="relative flex items-end gap-[0.32em] text-[30px] text-ink sm:text-[54px] lg:text-[76px]">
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

            <motion.span layoutId={BRAND_IDS.name} layoutCrossfade={false} className="display relative leading-none [text-wrap:nowrap]">
              <span className="sr-only">{config.appName}</span>
              {/* The banner the auto tows in: cloth between two battens, hemmed and stitched, flapping. It drops away on arrival. */}
              {!still && (
                <motion.span aria-hidden className="pointer-events-none absolute -inset-x-[0.2em] -bottom-[0.1em] -top-[0.14em] block" style={{ x: driveX }}>
                  <motion.span
                    className="absolute inset-0 block origin-bottom drop-shadow-[0_6px_10px_rgb(var(--shadow)/0.18)]"
                    initial={{ opacity: 1 }}
                    animate={{ opacity: 0, y: '0.7em', rotate: -4, scaleY: 0.3 }}
                    transition={{ duration: 0.45, ease: EASE.depart, delay: BANNER_DROP }}
                  >
                    <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
                      <defs>
                        {/* Soft folds across the cloth, darker where it sags between the ropes' pull. */}
                        <linearGradient id={folds} x1="0" x2="1" y1="0" y2="0">
                          <stop offset="0" stopColor="rgb(var(--shadow))" stopOpacity={0.1} />
                          <stop offset="0.16" stopColor="rgb(var(--shadow))" stopOpacity={0} />
                          <stop offset="0.36" stopColor="rgb(var(--shadow))" stopOpacity={0.07} />
                          <stop offset="0.55" stopColor="rgb(var(--shadow))" stopOpacity={0} />
                          <stop offset="0.76" stopColor="rgb(var(--shadow))" stopOpacity={0.08} />
                          <stop offset="1" stopColor="rgb(var(--shadow))" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <motion.path d={CLOTH[0]} fill="var(--raised)" animate={{ d: CLOTH }} transition={FLAP} />
                      <motion.path d={CLOTH[0]} fill={`url(#${folds})`} animate={{ d: CLOTH }} transition={FLAP} />
                      {[HEM_TOP, HEM_BOTTOM].map((hem) => (
                        <motion.path key={hem[0]} d={hem[0]} fill="none" stroke="#f0801c" strokeWidth={3} vectorEffect="non-scaling-stroke" animate={{ d: hem }} transition={FLAP} />
                      ))}
                      {[STITCH_TOP, STITCH_BOTTOM].map((stitch) => (
                        <motion.path
                          key={stitch[0]}
                          d={stitch[0]}
                          fill="none"
                          stroke="var(--ink-3)"
                          strokeWidth={1}
                          strokeDasharray="3 3"
                          vectorEffect="non-scaling-stroke"
                          opacity={0.55}
                          animate={{ d: stitch }}
                          transition={FLAP}
                        />
                      ))}
                    </svg>
                    {/* The battens the cloth is tied to; the ropes take the one at the front. */}
                    <span className="absolute -left-[0.03em] -top-[0.06em] -bottom-[0.06em] w-[0.06em] rounded-full" style={{ background: WOOD }} />
                    <span className="absolute -right-[0.03em] -top-[0.06em] -bottom-[0.06em] w-[0.06em] rounded-full" style={{ background: WOOD }} />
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
            <motion.div ref={autoRef} className="absolute bottom-0 left-full ml-[0.62em] w-[2.3em] sm:w-[2.7em] lg:w-[3em]" style={{ x: autoX }} exit={{ opacity: 1 }}>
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
          <motion.div className="relative mt-3 w-full pl-[1.24em] text-[30px] sm:mt-4 sm:text-[54px] lg:text-[76px]" exit={{ opacity: 0, transition: { duration: 0.2 } }}>
            <div className="mt-5 flex flex-col items-start gap-2">
              <motion.span
                lang="ta"
                className="font-tamil text-[20px] font-medium text-ink-2 sm:text-[26px]"
                initial={still ? false : { clipPath: 'inset(0 100% 0 0)' }}
                animate={{ clipPath: 'inset(0 -10% 0 0)' }}
                transition={{ duration: TAMIL_S, ease: EASE.glide, delay: late(TAMIL_AT) }}
              >
                பயணம்
              </motion.span>
              <motion.span
                className="hidden font-mono text-[11px] uppercase tracking-[0.2em] text-ink-2 sm:inline"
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

      <div className="absolute inset-x-4 bottom-[max(16px,env(safe-area-inset-bottom))] flex items-end justify-between gap-3">
        <motion.button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            finish();
          }}
          onKeyDown={(e) => {
            // Enter and Space press the button; any other key still skips.
            if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
          }}
          className="press inline-flex min-h-11 items-center rounded-full bg-raised/90 px-4 text-[13px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:text-ink"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.15 } }}
          transition={{ delay: late(0.9), duration: 0.5 }}
        >
          Skip intro
        </motion.button>

        {/* Sound is an invitation: the reveal plays silently until someone turns the key. */}
        <motion.button
          ref={chip}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setSoundEnabled(sound !== 'on');
          }}
          onKeyDown={(e) => {
            // Enter and Space press the button; any other key still skips.
            if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
          }}
          aria-pressed={sound === 'on'}
          className="press inline-flex min-h-11 items-center gap-2 rounded-full bg-raised px-4 text-[13px] font-medium text-ink shadow-[inset_0_0_0_1px_var(--line),0_10px_30px_-14px_rgb(var(--shadow)/0.6)]"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, transition: { duration: 0.15 } }}
          transition={{ delay: late(0.4), duration: 0.4 }}
        >
          <SpeakerHighIcon size={17} weight={sound === 'on' ? 'fill' : 'duotone'} className="text-brand" aria-hidden />
          {sound === 'on' ? (
            'Sound on'
          ) : (
            <span>
              Turn the key <span className="text-ink-3">for sound</span>
            </span>
          )}
        </motion.button>
      </div>
    </motion.div>
  );
}

/**
 * The reveal, at once and never gated: it plays silently unless sound is on, and anyone can opt in
 * from it, skip it, or simply wait the three seconds.
 */
export function Splash({ onDone }: Readonly<{ onDone: () => void }>) {
  return <Reveal onDone={onDone} />;
}
