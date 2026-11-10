import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import { useEffect } from 'react';
import type { RiskLevel } from '../../domain/modes';
import { riskVar } from '../../lib/riskStyle';

const R = 34;
const ARC = Math.PI * R; // half circle

/** A half-dial that fills to the margin score, in the colour of the worst condition met. */
export function MarginGauge({ value, level }: { value: number; level: RiskLevel }) {
  const reduce = useReducedMotion();
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => String(Math.round(v)));
  const dash = useTransform(mv, (v) => `${(v / 100) * ARC} ${ARC}`);

  useEffect(() => {
    const controls = animate(mv, value, reduce ? { duration: 0 } : { type: 'spring', stiffness: 60, damping: 16 });
    return () => controls.stop();
  }, [mv, value, reduce]);

  return (
    <div className="relative grid h-[58px] w-[88px] shrink-0 place-items-end justify-center" role="img" aria-label={`Margin ${value} out of 100`}>
      <svg viewBox="0 0 88 50" className="absolute inset-x-0 top-0 w-full overflow-visible" aria-hidden>
        <path d={`M ${44 - R} 44 A ${R} ${R} 0 0 1 ${44 + R} 44`} fill="none" stroke="var(--line)" strokeWidth="7" strokeLinecap="round" />
        <motion.path
          d={`M ${44 - R} 44 A ${R} ${R} 0 0 1 ${44 + R} 44`}
          fill="none"
          stroke={riskVar(level)}
          strokeWidth="7"
          strokeLinecap="round"
          style={{ strokeDasharray: dash, filter: `drop-shadow(0 0 6px color-mix(in srgb, ${riskVar(level)} 45%, transparent))` }}
        />
      </svg>
      <div className="relative text-center leading-none">
        <motion.div className="font-mono text-[22px] font-medium tnum" style={{ color: riskVar(level) }}>
          {text}
        </motion.div>
        <div className="mt-0.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-ink-3">margin</div>
      </div>
    </div>
  );
}
