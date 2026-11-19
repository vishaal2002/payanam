import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useState, type ReactNode } from 'react';
import { SPRING } from '../../lib/motion';
import { MiniAuto } from './MiniAuto';

/**
 * The wordmark as a way back to the reveal: press it and the auto brings the name again. Pointing
 * at it, the auto pulls up beside the name and gives a little pom-pom, so it's clear something is
 * there to press.
 */
export function BrandReplay({ children, onReplay }: Readonly<{ children: ReactNode; onReplay: () => void }>) {
  const reduce = useReducedMotion();
  const [near, setNear] = useState(false);
  return (
    <button
      type="button"
      onClick={onReplay}
      onPointerEnter={() => setNear(true)}
      onPointerLeave={() => setNear(false)}
      onFocus={() => setNear(true)}
      onBlur={() => setNear(false)}
      title="Play the intro again"
      aria-label="Payanam. Play the intro again"
      className="press relative inline-flex items-center rounded-full outline-offset-4"
    >
      {children}
      <AnimatePresence>
        {near && !reduce && (
          <motion.span
            className="pointer-events-none absolute left-full top-1/2 ml-2.5 flex -translate-y-[62%]"
            initial={{ opacity: 0, x: -18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 22, transition: { duration: 0.25, ease: [0.55, 0, 0.75, 0.2] } }}
            transition={SPRING.settle}
          >
            <MiniAuto width={36} honk={1} />
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
}
