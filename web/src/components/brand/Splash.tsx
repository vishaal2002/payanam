import {
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useTransform,
  type MotionValue,
} from 'motion/react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { config } from '../../config/env';
import { EASE, SPRING } from '../../lib/motion';
import { BRAND_IDS } from '../../lib/brand';
import { BrandMark } from '../ui/Wordmark';

/**
 * The brand reveal: "the road writes the name".
 *
 *   0.0s  Contour lines of a landscape settle into focus.
 *   0.35  A route draws itself in from the edge; a traveller rides its head, and the clock ticks
 *         along it (Payanam reads every road at the hour you reach it).
 *   1.8   It arrives at a milestone, which rises out of the road.
 *   1.9   The name settles letter by letter along Mona Sans' width axis.
 *   2.15  The road runs on under the name and writes பயணம் as it goes.
 *   3.1   Hand-off: the mark and name fly into the planner, and the scene irises open from the
 *         milestone onto the live map underneath.
 *
 * Click or any key skips. Reduced motion gets the finished lockup, held briefly, then a fade.
 */

const ROUTE_D =
  'M-40 214 C 70 222 120 168 196 170 S 300 214 372 196 S 470 112 548 128 S 650 196 712 176 S 790 120 840 132';
const ROUTE_END = { x: 840, y: 132 };
const VIEW = { w: 860, h: 240 };
const TICKS = [
  { at: 0.3, label: '05:40' },
  { at: 0.56, label: '07:15' },
  { at: 0.8, label: '08:50' },
];
/** Route drawing size relative to its viewBox. */
const ROUTE_SCALE = 0.62;
const DRAW_DELAY = 0.35;
const DRAW_S = 1.45;
const ARRIVE = DRAW_DELAY + DRAW_S;
const HOLD_MS = 3100;

/** Contour rings around a summit, wobbled by a few harmonics so they read as terrain, not targets. */
function contours(cx: number, cy: number, rings: number, base: number, seed: number): string[] {
  return Array.from({ length: rings }, (_, k) => {
    const r = base * (k + 1);
    const pts = Array.from({ length: 73 }, (_, i) => {
      const t = (i / 72) * Math.PI * 2;
      const wob = 1 + 0.09 * Math.sin(3 * t + seed + k * 0.35) + 0.05 * Math.sin(5 * t - seed * 2 + k * 0.2) + 0.03 * Math.sin(9 * t + k);
      return `${(cx + Math.cos(t) * r * 1.35 * wob).toFixed(1)},${(cy + Math.sin(t) * r * wob).toFixed(1)}`;
    });
    return `M${pts.join('L')}Z`;
  });
}

function Tick({ progress, at, label, point }: Readonly<{ progress: MotionValue<number>; at: number; label: string; point: { x: number; y: number } }>) {
  const opacity = useTransform(progress, [at - 0.02, at + 0.04], [0, 1]);
  const y = useTransform(progress, [at - 0.02, at + 0.06], [6, 0]);
  return (
    <motion.g style={{ opacity, y }}>
      <circle cx={point.x} cy={point.y} r={3.2} fill="var(--bg)" stroke="var(--ink)" strokeWidth={1.4} />
      <line x1={point.x} x2={point.x} y1={point.y - 8} y2={point.y - 22} stroke="var(--ink-3)" strokeWidth={1} />
      <text x={point.x} y={point.y - 28} textAnchor="middle" className="fill-ink-2 font-mono text-[11px] tracking-[0.04em]">
        {label}
      </text>
    </motion.g>
  );
}

export function Splash({ onDone }: Readonly<{ onDone: () => void }>) {
  const reduce = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLSpanElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const progress = useMotionValue(reduce ? 1 : 0);
  const dash = useTransform(progress, (p) => 1 - p);
  const dotX = useMotionValue(-40);
  const dotY = useMotionValue(214);
  const dotOpacity = useTransform(progress, [0, 0.03, 0.97, 1], [0, 1, 1, 0]);
  const [ticks, setTicks] = useState<{ x: number; y: number }[]>([]);
  const done = useRef(false);

  const rings = useMemo(() => [...contours(260, 120, 7, 26, 0.6), ...contours(700, 300, 6, 30, 2.1), ...contours(-20, 420, 5, 34, 4)], []);

  const finish = useCallback(() => {
    if (done.current) return;
    done.current = true;
    // The iris opens from wherever the milestone sits on this screen.
    const m = markRef.current?.getBoundingClientRect();
    if (m && root.current) {
      root.current.style.setProperty('--ox', `${m.left + m.width / 2}px`);
      root.current.style.setProperty('--oy', `${m.top + m.height / 2}px`);
    }
    onDone();
  }, [onDone]);

  useLayoutEffect(() => {
    const path = pathRef.current;
    if (!path) return;
    const len = path.getTotalLength();
    setTicks(TICKS.map((t) => path.getPointAtLength(len * t.at)));
  }, []);

  useMotionValueEvent(progress, 'change', (p) => {
    const path = pathRef.current;
    if (!path) return;
    const pt = path.getPointAtLength(path.getTotalLength() * p);
    dotX.set(pt.x);
    dotY.set(pt.y);
  });

  useEffect(() => {
    const controls = reduce ? null : animate(progress, 1, { duration: DRAW_S, delay: DRAW_DELAY, ease: EASE.route });
    const timer = window.setTimeout(finish, reduce ? 900 : HOLD_MS);
    const skip = () => finish();
    window.addEventListener('keydown', skip);
    return () => {
      controls?.stop();
      window.clearTimeout(timer);
      window.removeEventListener('keydown', skip);
    };
  }, [finish, progress, reduce]);

  const diag = typeof window === 'undefined' ? 2400 : Math.hypot(window.innerWidth, window.innerHeight) + 40;
  const late = (s: number) => (reduce ? 0 : s);
  const letters = [...config.appName];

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
      exit={reduce ? { opacity: 0, transition: { duration: 0.3 } } : { '--r': `${diag}px`, transition: { duration: 0.95, ease: EASE.glide, delay: 0.08 } }}
    >
      {/* Terrain: contour lines that drift into focus, like a camera settling over the land. */}
      <motion.svg
        aria-hidden
        className="absolute inset-0 h-full w-full text-ink"
        viewBox="0 0 860 480"
        preserveAspectRatio="xMidYMid slice"
        initial={reduce ? false : { opacity: 0, scale: 1.12 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 1.04, transition: { duration: 0.4 } }}
        transition={{ duration: 2.4, ease: EASE.glide }}
      >
        {rings.map((d, i) => (
          <path key={i} d={d} fill="none" stroke="currentColor" strokeOpacity={0.075} strokeWidth={0.8} />
        ))}
      </motion.svg>

      <div className="absolute inset-0 grid place-items-center px-4">
        <div className="relative flex flex-col items-start">
          {/* The lockup, the same shape as the header's so the hand-off scales cleanly. */}
          <div className="relative flex items-center gap-[0.32em] text-[44px] text-ink sm:text-[76px]">
            <span ref={markRef} className="relative inline-flex">
              {/* The road arrives from the left and ends at the foot of the milestone. */}
              <motion.svg
                aria-hidden
                viewBox={`0 0 ${VIEW.w} ${VIEW.h}`}
                className="pointer-events-none absolute overflow-visible"
                style={{ width: VIEW.w * ROUTE_SCALE, height: VIEW.h * ROUTE_SCALE, right: '50%', bottom: 0, x: (VIEW.w - ROUTE_END.x) * ROUTE_SCALE, y: (VIEW.h - ROUTE_END.y) * ROUTE_SCALE - 2 }}
                exit={{ opacity: 0, transition: { duration: 0.25 } }}
              >
                <path d={ROUTE_D} fill="none" stroke="var(--line)" strokeWidth={9} strokeLinecap="round" opacity={0.6} />
                <motion.path
                  ref={pathRef}
                  d={ROUTE_D}
                  fill="none"
                  stroke="var(--ink)"
                  strokeWidth={3}
                  strokeLinecap="round"
                  pathLength={1}
                  strokeDasharray="1 1"
                  style={{ strokeDashoffset: dash }}
                />
                {ticks.map((pt, i) => (
                  <Tick key={i} progress={progress} at={TICKS[i]!.at} label={TICKS[i]!.label} point={pt} />
                ))}
                {/* The traveller, with a soft wake of brand light. */}
                <motion.g style={{ opacity: dotOpacity }}>
                  <motion.circle cx={dotX} cy={dotY} r={14} fill="var(--brand)" fillOpacity={0.18} />
                  <motion.circle cx={dotX} cy={dotY} r={5.5} fill="var(--brand)" stroke="var(--bg)" strokeWidth={2} />
                </motion.g>
              </motion.svg>

              <motion.span layoutId={BRAND_IDS.mark} layoutCrossfade={false} className="relative inline-flex origin-bottom">
                <motion.span
                  className="inline-flex origin-bottom"
                  initial={reduce ? false : { scaleY: 0.1, scaleX: 0.5, opacity: 0 }}
                  animate={{ scaleY: 1, scaleX: 1, opacity: 1 }}
                  transition={{ ...SPRING.settle, delay: late(ARRIVE - 0.05) }}
                >
                  <BrandMark size={0.78 * 76} className="h-[1.1em] w-auto" />
                </motion.span>
              </motion.span>
            </span>

            <motion.span layoutId={BRAND_IDS.name} layoutCrossfade={false} className="display relative leading-none [text-wrap:nowrap]" aria-label={config.appName}>
              {letters.map((ch, i) => (
                <motion.span
                  key={i}
                  aria-hidden
                  className="inline-block"
                  initial={reduce ? false : { opacity: 0, y: '0.28em', fontStretch: '62%', fontWeight: 300, filter: 'blur(8px)' }}
                  animate={{ opacity: 1, y: '0em', fontStretch: '116%', fontWeight: 640, filter: 'blur(0px)' }}
                  transition={{ ...SPRING.type, delay: late(ARRIVE + 0.1 + i * 0.05) }}
                >
                  {ch}
                </motion.span>
              ))}
            </motion.span>
          </div>

          {/* The road runs on under the name, and writes it in Tamil as it goes. */}
          <motion.div className="relative mt-3 w-full pl-[1.24em] text-[44px] sm:mt-4 sm:text-[76px]" exit={{ opacity: 0, transition: { duration: 0.2 } }}>
            <svg aria-hidden className="block h-3 w-full overflow-visible" viewBox="0 0 100 6" preserveAspectRatio="none">
              <motion.path
                d="M0 3 C 20 1, 35 5, 55 3 S 85 1, 100 3"
                fill="none"
                stroke="var(--milestone)"
                strokeWidth={1.3}
                strokeLinecap="round"
                initial={reduce ? false : { pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.9, ease: EASE.glide, delay: late(ARRIVE + 0.35) }}
              />
            </svg>
            <div className="mt-2 flex items-baseline justify-between gap-6">
              <motion.span
                lang="ta"
                className="font-tamil text-[20px] font-medium text-ink-2 sm:text-[26px]"
                initial={reduce ? false : { clipPath: 'inset(0 100% 0 0)' }}
                animate={{ clipPath: 'inset(0 0% 0 0)' }}
                transition={{ duration: 0.9, ease: EASE.glide, delay: late(ARRIVE + 0.42) }}
              >
                பயணம்
              </motion.span>
              <motion.span
                className="hidden font-mono text-[10.5px] uppercase tracking-[0.22em] text-ink-3 sm:inline"
                initial={reduce ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...SPRING.settle, delay: late(ARRIVE + 0.7) }}
              >
                Every road, at the hour you reach it
              </motion.span>
            </div>
          </motion.div>
        </div>
      </div>

      <motion.p
        className="absolute inset-x-0 bottom-6 text-center font-mono text-[10px] uppercase tracking-[0.24em] text-ink-3"
        initial={{ opacity: 0 }}
        animate={{ opacity: 0.8 }}
        exit={{ opacity: 0, transition: { duration: 0.15 } }}
        transition={{ delay: late(1.2), duration: 0.6 }}
      >
        Tap to skip
      </motion.p>
    </motion.div>
  );
}
