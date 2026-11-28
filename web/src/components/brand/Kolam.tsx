import { motion, useReducedMotion } from 'motion/react';
import { useMemo } from 'react';
import type { RoadTraits } from '../../domain/fingerprint';
import { kolamGeometry } from '../../lib/kolam';

export interface KolamProps {
  traits: RoadTraits;
  /** Picks among equally honest arrangements; use the trip's key so a road always draws the same. */
  seed: string;
  /** Rendered size in px (square). */
  size?: number;
  /** Draw the line in, once, when it mounts or the traits change. */
  draw?: boolean;
  /** Show the frame and the accents (ghats, rivers, borders, gaps). Off for tiny marks. */
  detail?: boolean;
  /** Accessible name; the legend sentence is usually right. Omit to hide it from assistive tech. */
  title?: string;
  className?: string;
}

/** Ink for the line: Neel by day; warmer toward milestone yellow the more of the road is after dark. */
function strokeFor(warmth: number | null): string {
  if (warmth === null || warmth < 0.05) return 'var(--brand)';
  const pct = Math.round(Math.min(1, warmth) * 70);
  return `color-mix(in oklab, var(--milestone) ${pct}%, var(--brand))`;
}

const ACCENT_FILL: Record<string, string> = {
  ghat: 'var(--milestone)',
  river: 'var(--brand)',
  border: 'var(--ink-2)',
  gap: 'var(--ink-3)',
};

/**
 * A road's kolam: pulli dots and one unbroken line, generated from the road's own traits
 * (`lib/kolam.ts`). It never carries risk colour, so it can't be read as a warning.
 */
export function Kolam({ traits, seed, size = 96, draw = false, detail = true, title, className }: Readonly<KolamProps>) {
  const reduce = useReducedMotion();
  const g = useMemo(() => kolamGeometry(traits, seed), [traits, seed]);
  const animate = draw && !reduce;
  const dot = size < 64 ? 1.6 : 1.15;
  const stroke = size < 64 ? 2.4 : 1.35;

  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {detail && <path d={g.frame} fill="none" stroke="var(--line)" strokeWidth={1} strokeLinecap="round" />}
      {g.dots.map((d) => (
        <circle key={`${d.x},${d.y}`} cx={d.x} cy={d.y} r={dot} fill="var(--ink-2)" />
      ))}
      <motion.path
        key={g.path}
        d={g.path}
        fill="none"
        stroke={strokeFor(g.warmth)}
        strokeWidth={stroke}
        strokeLinejoin="round"
        strokeLinecap="round"
        initial={animate ? { pathLength: 0, opacity: 0.4 } : false}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: Math.min(2.4, 0.9 + g.length / 1400), ease: [0.65, 0, 0.35, 1] }}
      />
      {detail &&
        g.accents.map((a) => (
          <circle key={`${a.kind}-${a.x},${a.y}`} cx={a.x} cy={a.y} r={a.kind === 'river' ? 1.7 : 1.9} fill={ACCENT_FILL[a.kind]} />
        ))}
    </svg>
  );
}
