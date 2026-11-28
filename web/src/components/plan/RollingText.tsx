import { AnimatePresence, motion, useReducedMotion, type Variants } from 'motion/react';
import { useState } from 'react';

/** Up when the value grows (a later time), down when it shrinks. */
const roll: Variants = {
  enter: (dir: number) => ({ y: dir < 0 ? '-0.9em' : '0.9em', opacity: 0 }),
  center: { y: '0em', opacity: 1 },
  exit: (dir: number) => ({ y: dir < 0 ? '0.9em' : '-0.9em', opacity: 0 }),
};

const TRANSITION = { type: 'spring', stiffness: 420, damping: 34 } as const;

/**
 * A figure whose characters roll when it changes: each changed character slides out and its
 * replacement slides in, up when `value` grew and down when it shrank (a later or earlier time).
 * Slots are matched from the right, so "9:30" to "10:30" rolls only what changed. Set it in
 * tabular figures so nothing shifts. Screen readers get the text once; reduced motion swaps it.
 */
export function RollingText({ text, value, className = '' }: Readonly<{ text: string; value: number; className?: string }>) {
  const reduce = useReducedMotion();
  // The direction of the last change, derived during render from the previous value.
  const [seen, setSeen] = useState({ value, dir: 0 });
  if (seen.value !== value) setSeen({ value, dir: Math.sign(value - seen.value) });
  const dir = seen.value !== value ? Math.sign(value - seen.value) : seen.dir;
  const chars = [...text];

  return (
    <span className={`tnum inline-flex whitespace-pre ${className}`}>
      <span className="sr-only">{text}</span>
      <span aria-hidden className="inline-flex overflow-hidden">
        {chars.map((c, i) => {
          const slot = chars.length - i;
          return (
            <span key={slot} className="relative inline-block">
              {reduce ? (
                c
              ) : (
                <AnimatePresence initial={false} custom={dir} mode="popLayout">
                  <motion.span
                    key={c}
                    custom={dir}
                    variants={roll}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{ ...TRANSITION, delay: Math.min(slot, 6) * 0.012 }}
                    className="inline-block"
                  >
                    {c}
                  </motion.span>
                </AnimatePresence>
              )}
            </span>
          );
        })}
      </span>
    </span>
  );
}
