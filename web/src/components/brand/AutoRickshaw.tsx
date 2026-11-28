import { motion, useTransform, type MotionValue } from 'motion/react';
import { useId, type ReactNode } from 'react';

/**
 * An Indian auto rickshaw, side on and facing right: yellow tub with a green stripe, black canvas
 * roof, a marigold garland, nimbu-mirchi swinging under the nose and a rubber bulb horn by the
 * handlebar. Two passengers lean out laughing and waving; the driver keeps his eyes on the road.
 *
 * Drawn in its own units (viewBox 220 × 150, ground at y = 146). The parent drives it:
 *  - `wheel`: wheel rotation in degrees.
 *  - `lift`: how far the whole auto is off the road (speed breakers), in drawing units.
 *  - `bounce`: the passengers' own bounce on their seat, in drawing units.
 *  - `honk`: 0 to 1, the bulb squeezed and the sound coming out of the horn.
 * Colours are fixed (it's a painted vehicle, not interface), and read on light and dark grounds.
 */
const C = {
  body: '#f6bd0e',
  bodyShade: '#d79f00',
  trim: '#2f8a3e',
  canopy: '#1d2226',
  canopyHi: '#3d454b',
  seat: '#7d2a35',
  tyre: '#15181a',
  rim: '#d9dcdf',
  spoke: '#7c838a',
  glass: '#cfe7ef',
  line: '#101315',
} as const;

const SKIN = { a: '#b8754a', b: '#8a5434', driver: '#9b6440' };

/** Marigolds along the roof's front edge, hanging in a little arc. */
const GARLAND = Array.from({ length: 7 }, (_, i) => {
  const u = i / 6;
  return { x: 146 + u * 22, y: 13 + u * 17 + Math.sin(u * Math.PI) * 5, c: i % 2 ? '#f6b21a' : '#f0801c' };
});

export interface AutoMotion {
  wheel: MotionValue<number>;
  lift: MotionValue<number>;
  bounce: MotionValue<number>;
  honk: MotionValue<number>;
  /** The engine's running: exhaust puffs. */
  running: boolean;
  /** Reduced motion, or an auto that has settled: still, nobody waves, no exhaust. */
  still: boolean;
  /** Headlamp beam on the road ahead, 0 to 1. Night driving only. */
  beam?: MotionValue<number>;
  /**
   * The parent mirrors the drawing to face left: the painted Tamil on the tub is mirrored back so it
   * still reads.
   */
  flip?: boolean;
}

function Wheel({ cx, cy, r, angle }: Readonly<{ cx: number; cy: number; r: number; angle: MotionValue<number> }>) {
  const rim = r * 0.55;
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill={C.tyre} />
      <circle cx={cx} cy={cy} r={r - 2.2} fill="none" stroke="#2a2f33" strokeWidth={1} />
      <motion.g style={{ rotate: angle, transformBox: 'fill-box', transformOrigin: 'center' }}>
        <circle cx={cx} cy={cy} r={rim} fill={C.rim} />
        {[0, 60, 120].map((a) => {
          const rad = (a * Math.PI) / 180;
          const dx = Math.cos(rad) * rim * 0.85;
          const dy = Math.sin(rad) * rim * 0.85;
          return <line key={a} x1={cx - dx} y1={cy - dy} x2={cx + dx} y2={cy + dy} stroke={C.spoke} strokeWidth={1.6} strokeLinecap="round" />;
        })}
        <circle cx={cx} cy={cy} r={2.4} fill="#5b6166" />
      </motion.g>
    </g>
  );
}

/** One waving arm: a sleeve and a hand, rocking about the shoulder. */
function Arm({ shoulder, hand, sleeve, skin, still, delay = 0, children }: Readonly<{
  shoulder: [number, number];
  hand: [number, number];
  sleeve: string;
  skin: string;
  still: boolean;
  delay?: number;
  children?: ReactNode;
}>) {
  const [sx, sy] = shoulder;
  const [hx, hy] = hand;
  const ex = sx + (hx - sx) * 0.5 + 3;
  const ey = sy + (hy - sy) * 0.5 + 2;
  return (
    <motion.g
      style={{ transformBox: 'view-box', transformOrigin: `${sx}px ${sy}px` }}
      animate={still ? { rotate: 0 } : { rotate: [-16, 14, -16] }}
      transition={still ? { duration: 0.3 } : { duration: 0.62, repeat: Infinity, ease: 'easeInOut', delay }}
    >
      <path d={`M${sx} ${sy} Q${ex} ${ey} ${hx} ${hy}`} fill="none" stroke={sleeve} strokeWidth={5.5} strokeLinecap="round" />
      <path d={`M${ex} ${ey} Q${(ex + hx) / 2} ${(ey + hy) / 2} ${hx} ${hy}`} fill="none" stroke={skin} strokeWidth={4} strokeLinecap="round" />
      <circle cx={hx} cy={hy} r={3.4} fill={skin} />
      {children}
    </motion.g>
  );
}

/** Eyes shut with laughing, cheeks up. */
function Laugh({ x, y, mouth = 'open' }: Readonly<{ x: number; y: number; mouth?: 'open' | 'grin' }>) {
  return (
    <g>
      <path d={`M${x - 4} ${y} q1.6 -2.2 3.2 0 M${x + 1.6} ${y} q1.6 -2.2 3.2 0`} fill="none" stroke={C.line} strokeWidth={1.25} strokeLinecap="round" />
      <circle cx={x - 3.6} cy={y + 3} r={1.7} fill="#ff6f86" opacity={0.45} />
      <circle cx={x + 4.6} cy={y + 3} r={1.7} fill="#ff6f86" opacity={0.45} />
      {mouth === 'open' ? (
        <path d={`M${x - 1.6} ${y + 3.2} q2.2 4.6 4.6 0 z`} fill="#7a1f2b" stroke={C.line} strokeWidth={0.6} strokeLinejoin="round" />
      ) : (
        <path d={`M${x - 1.8} ${y + 3.4} q2.4 2.8 4.8 0`} fill="none" stroke={C.line} strokeWidth={1.1} strokeLinecap="round" />
      )}
    </g>
  );
}

export function AutoRickshaw({ wheel, lift, bounce, honk, running, still, beam, flip = false, className = '', children }: Readonly<AutoMotion & { className?: string; children?: ReactNode }>) {
  const beamId = `beam-${useId().replace(/[^\w-]/g, '')}`;
  const up = useTransform(lift, (v) => -v);
  const bob = useTransform(bounce, (v) => -v);
  const bulb = useTransform(honk, [0, 1], [1, 0.72]);
  const waves = useTransform(honk, [0, 0.15, 1], [0, 1, 1]);
  const waveScale = useTransform(honk, [0, 1], [0.6, 1.25]);

  return (
    <svg viewBox="0 0 220 150" className={`overflow-visible ${className}`} aria-hidden>
      <ellipse cx={112} cy={146.5} rx={96} ry={3.6} fill="rgb(0 0 0 / 0.16)" />

      {/* Exhaust: little grey puffs from the tailpipe while the engine runs. Transforms only, so they never repaint the drawing. */}
      {running && !still && (
        <g>
          {[0, 0.3, 0.6].map((d) => (
            <motion.circle
              key={d}
              cx={12}
              cy={120}
              r={4}
              fill="#9aa1a6"
              style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
              initial={{ opacity: 0 }}
              animate={{ x: [0, -26], y: [0, -8], scale: [0.6, 2], opacity: [0.55, 0] }}
              transition={{ duration: 0.9, repeat: Infinity, ease: 'easeOut', delay: d }}
            />
          ))}
        </g>
      )}

      {beam && (
        <motion.g style={{ y: up, opacity: beam }}>
          <defs>
            <linearGradient id={beamId} x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#fff4c2" stopOpacity={0.75} />
              <stop offset="0.45" stopColor="#ffe9a3" stopOpacity={0.28} />
              <stop offset="1" stopColor="#ffe9a3" stopOpacity={0} />
            </linearGradient>
          </defs>
          {/* The lamp's throw: a cone that widens onto the road ahead. */}
          <path d="M198 93 L560 96 L560 147 L198 101 Z" fill={`url(#${beamId})`} />
        </motion.g>
      )}

      <motion.g style={{ y: up }}>
        {/* Black canvas roof, rear panel and the pillar between passengers and driver. */}
        <path d="M17 37 C17 22 28 13 46 12 L148 11 C159 11 166 16 169 24 L172 34 L17 37 Z" fill={C.canopy} stroke="rgb(255 255 255 / 0.22)" strokeWidth={0.8} />
        <path d="M30 19.5 L156 17.5" stroke={C.canopyHi} strokeWidth={1} strokeDasharray="3 3" />
        <path d="M20 35.5 L171 32.5" stroke={C.canopyHi} strokeWidth={1.4} strokeLinecap="round" />
        <rect x={16} y={30} width={18} height={54} rx={4} fill={C.canopy} stroke="rgb(255 255 255 / 0.22)" strokeWidth={0.8} />
        <rect x={123} y={32} width={7} height={52} rx={2} fill={C.canopy} />

        {/* The passengers' bench. */}
        <rect x={36} y={55} width={84} height={30} rx={7} fill={C.seat} />
        <path d="M40 66 H116" stroke="#9b3a46" strokeWidth={1} />

        {/* The driver, eyes on the road, hand on the handlebar. */}
        <g>
          <rect x={137} y={58} width={18} height={28} rx={6} fill="#c3a46a" />
          <circle cx={146} cy={50} r={7} fill={SKIN.driver} />
          <path d="M139 48 Q140 41 147 41 Q153 41 154 47 L157 47.5 L154 49 Z" fill="#6f5a33" />
          <circle cx={149.5} cy={50} r={0.9} fill={C.line} />
          <path d="M147.5 53.4 q2.4 1.4 4.8 0" fill="none" stroke={C.line} strokeWidth={1.4} strokeLinecap="round" />
          <path d="M151 64 L163 62" stroke={SKIN.driver} strokeWidth={3.6} strokeLinecap="round" />
          <path d="M160 67 L168 59" stroke="#3a4146" strokeWidth={2.4} strokeLinecap="round" />
        </g>

        {/* The bulb horn: a rubber bulb and a brass trumpet by the handlebar. */}
        <g>
          <path d="M170 58 L182 52 L183 60 Z" fill="#c9962c" stroke="#8d6516" strokeWidth={0.8} strokeLinejoin="round" />
          <motion.circle cx={167} cy={59} r={4} fill="#1b1e21" style={{ scale: bulb, transformBox: 'fill-box', transformOrigin: 'center' }} />
          <motion.g style={{ opacity: waves, scale: waveScale, transformBox: 'view-box', transformOrigin: '184px 56px' }}>
            <path d="M188 50 q4 6 0 12" fill="none" stroke="var(--ink-2)" strokeWidth={1.6} strokeLinecap="round" />
            <path d="M193 46 q6 10 0 20" fill="none" stroke="var(--ink-3)" strokeWidth={1.4} strokeLinecap="round" />
          </motion.g>
        </g>

        {/* Passengers: they bounce on the bench a beat behind the auto. */}
        <motion.g style={{ y: bob }}>
          {/* A, at the back, leaning out with jasmine in her plait. */}
          <g>
            <rect x={30} y={57} width={22} height={30} rx={9} fill="#d9467a" />
            <path d="M33 60 L50 82" stroke="#f3c24b" strokeWidth={2.4} strokeLinecap="round" />
            <g transform="rotate(-14 34 46) translate(34 54) scale(1.38) translate(-34 -54)">
              <path d="M27 40 C 18 42 12 48 3 47 C 9 51 18 51 26 47 Z" fill="#1b1416" />
              {[8, 13, 18].map((x, i) => (
                <circle key={x} cx={x} cy={48.2 - i * 0.3} r={1.5} fill="#fffdf4" stroke="#e8e2cf" strokeWidth={0.4} />
              ))}
              <circle cx={34} cy={45} r={9.5} fill={SKIN.a} />
              <path d="M24.6 44 C 25 34 34 32.5 40 35.5 C 43 37 44 39.5 44 41.5 C 38 39 31 40 26.5 47 Z" fill="#1b1416" />
              <circle cx={37.6} cy={40.4} r={0.9} fill="#d0283a" />
              <Laugh x={37} y={44.5} />
            </g>
            <Arm shoulder={[46, 62]} hand={[62, 30]} sleeve="#d9467a" skin={SKIN.a} still={still} />
          </g>

          {/* B, by the pillar, laughing with a little pennant. */}
          <g>
            <rect x={98} y={59} width={22} height={28} rx={9} fill="#2747d4" />
            <g transform="rotate(10 110 48) translate(110 56) scale(1.32) translate(-110 -56)">
              <circle cx={110} cy={48} r={9} fill={SKIN.b} />
              <path d="M101 46 C 100 38 106 36.5 111 37 C 116 37.5 119 40 119 43 L 114 41 L 112 43.5 L 109 40.6 L 106 43.4 L 104 41.4 Z" fill="#1b1416" />
              <path d="M101.5 43 l-5 -3.2 M101 45.5 l-6 -1" stroke="#1b1416" strokeWidth={1.6} strokeLinecap="round" />
              <Laugh x={112} y={47} />
            </g>
            <Arm shoulder={[102, 63]} hand={[84, 32]} sleeve="#2747d4" skin={SKIN.b} still={still} delay={0.18}>
              <path d="M84 32 L84 15" stroke="#7a5a2b" strokeWidth={1.1} />
              <path d="M84 15 L96 18.5 L84 22 Z" fill="#f0801c" />
            </Arm>
          </g>
        </motion.g>

        {/* The yellow tub, the green stripe and the nose. */}
        <path d="M15 89 Q15 82 23 82 L176 82 Q191 84 198 102 L202 114 Q204 123 195 123 L23 123 Q15 123 15 115 Z" fill={C.body} />
        <path d="M15 112 L203 112 L203.5 115 Q204 123 195 123 L23 123 Q15 123 15 115 Z" fill={C.bodyShade} />
        <path d="M15 100 L199 100 L200.6 105 L15 105 Z" fill={C.trim} />
        <path d="M23 85 L174 85" stroke="#ffe27a" strokeWidth={1.2} strokeLinecap="round" opacity={0.8} />
        <text x={89} y={96} textAnchor="middle" transform={flip ? 'translate(178 0) scale(-1 1)' : undefined} fontSize={10.5} fontWeight={600} fill={C.canopy} style={{ fontFamily: 'var(--font-tamil, "Noto Sans Tamil Variable", sans-serif)' }}>
          பயணம்
        </text>
        <rect x={6} y={116.5} width={11} height={4} rx={2} fill="#6b7177" />

        {/* Windscreen and the marigold garland over it. */}
        <path d="M158 30 L168 30 L184 83 L172 83 Z" fill={C.glass} fillOpacity={0.85} stroke={C.canopy} strokeWidth={2} strokeLinejoin="round" />
        {GARLAND.map((g, i) => (
          <circle key={i} cx={g.x} cy={g.y} r={2.3} fill={g.c} />
        ))}

        {/* Headlamp. */}
        <circle cx={196} cy={97} r={5.6} fill="#fff4c2" stroke={C.canopy} strokeWidth={1.6} />
        <circle cx={197} cy={96} r={1.6} fill="#ffffff" />

        {/* Nimbu-mirchi, swinging under the nose. */}
        <motion.g
          style={{ transformBox: 'view-box', transformOrigin: '191px 123px' }}
          animate={still ? { rotate: 0 } : { rotate: [-14, 12, -14] }}
          transition={still ? { duration: 0.3 } : { duration: 0.8, repeat: Infinity, ease: 'easeInOut' }}
        >
          <path d="M191 123 V131" stroke="#e8e2cf" strokeWidth={0.8} />
          <circle cx={191} cy={133} r={3} fill="#a5c93b" stroke="#6f8c1f" strokeWidth={0.6} />
          <path d="M191 136 q2.5 5 -0.5 9" fill="none" stroke="#d8352a" strokeWidth={2.2} strokeLinecap="round" />
        </motion.g>

        {/* Dark wheel arches. */}
        <circle cx={58} cy={128} r={20.5} fill={C.canopy} />
        <circle cx={176} cy={131} r={18} fill={C.canopy} />
      </motion.g>

      <motion.g style={{ y: up }}>
        <Wheel cx={58} cy={128} r={16.5} angle={wheel} />
        <Wheel cx={176} cy={131} r={14} angle={wheel} />
      </motion.g>

      {/* Whatever the scene hangs on the auto (ropes, sparkles), in its units. */}
      <motion.g style={{ y: up }}>{children}</motion.g>
    </svg>
  );
}
