/**
 * Payanam's motion language, in one place. Everything moves like a vehicle, not a slide deck:
 * it pulls away with weight and settles without bouncing past its mark.
 *
 *  - glide: the house curve. Fast start, long settle (the "arrival").
 *  - snap: toggles and pills, a firm click into place.
 *  - settle: cards and rows rising into the panel.
 *  - travel: panels and sheets, a heavier body.
 *  - type: headlines, soft so the width axis has time to breathe.
 *
 * Plain-object exports so the same values can be shared with a future React Native app
 * (Reanimated's withSpring takes the same stiffness and damping).
 */
import type { Transition, Variants } from 'motion/react';

type Bezier = [number, number, number, number];

export const EASE: Record<'glide' | 'depart' | 'route', Bezier> = {
  glide: [0.32, 0.72, 0, 1],
  /** For things leaving: accelerate away. */
  depart: [0.55, 0, 0.75, 0.2],
  /** Symmetric, for paths that draw and loop. */
  route: [0.65, 0, 0.35, 1],
};

export const SPRING = {
  snap: { type: 'spring', stiffness: 500, damping: 36 },
  settle: { type: 'spring', stiffness: 260, damping: 28 },
  travel: { type: 'spring', stiffness: 180, damping: 26 },
  type: { type: 'spring', stiffness: 120, damping: 18 },
} as const satisfies Record<string, Transition>;

export const DURATION = {
  /** Hover, press and colour shifts. */
  quick: 0.22,
  /** Content swaps. */
  swap: 0.38,
  /** A route drawing itself on the map. */
  draw: 1.4,
} as const;

export const STAGGER = 0.07;

/** A list whose children rise in one after another. */
export const stagger: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: STAGGER, delayChildren: 0.05 } },
};

/** One item in a staggered list: up from just below, settling into place. */
export const rise: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: SPRING.settle },
};
