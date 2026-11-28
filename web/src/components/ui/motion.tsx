import { motion, useMotionTemplate, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';
import type { ButtonHTMLAttributes, PointerEvent, ReactNode } from 'react';

const SPRING = { stiffness: 220, damping: 22, mass: 0.6 };

/**
 * A surface that tilts a few degrees toward a mouse pointer, with a soft highlight under it.
 * Mouse only: touch and reduced-motion users get a still card.
 */
export function TiltSurface({ children, className = '', max = 5 }: Readonly<{ children: ReactNode; className?: string; max?: number }>) {
  const reduce = useReducedMotion();
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const rx = useSpring(useTransform(py, [0, 1], [max, -max]), SPRING);
  const ry = useSpring(useTransform(px, [0, 1], [-max, max]), SPRING);
  const gx = useTransform(px, (v) => `${v * 100}%`);
  const gy = useTransform(py, (v) => `${v * 100}%`);
  const glare = useMotionTemplate`radial-gradient(420px circle at ${gx} ${gy}, rgb(255 255 255 / 0.16), transparent 60%)`;

  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (reduce || e.pointerType !== 'mouse') return;
    const r = e.currentTarget.getBoundingClientRect();
    px.set((e.clientX - r.left) / r.width);
    py.set((e.clientY - r.top) / r.height);
  };
  const leave = () => {
    px.set(0.5);
    py.set(0.5);
  };

  return (
    <div style={{ perspective: 1000 }} onPointerMove={move} onPointerLeave={leave}>
      <motion.div style={reduce ? undefined : { rotateX: rx, rotateY: ry, transformStyle: 'preserve-3d' }} className={`relative ${className}`}>
        {children}
        {!reduce && <motion.div className="pointer-events-none absolute inset-0 rounded-[inherit] mix-blend-overlay" style={{ background: glare }} aria-hidden />}
      </motion.div>
    </div>
  );
}

/**
 * Words settle into place: each arrives condensed and widens as it lands, the way the width axis
 * moves in the brand. The widening is a horizontal scale from the word's start (cheap to animate,
 * unlike font-stretch), and the words rest at the `stretch` width they're set in. One-shot, per
 * `key`. Screen readers get the sentence once, as text.
 */
export function KineticWords({
  text,
  className = '',
  delay = 0,
  stretch = 118,
}: Readonly<{ text: string; className?: string; delay?: number; /** Width the words are set at, % (match the surrounding style). */ stretch?: number }>) {
  const reduce = useReducedMotion();
  const words = text.split(' ');
  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden style={{ fontStretch: `${stretch}%` }}>
        {words.map((w, i) => (
          <motion.span
            key={`${w}-${i}`}
            className="inline-block origin-left whitespace-pre"
            initial={reduce ? false : { opacity: 0, y: '0.35em', scaleX: 0.78 }}
            animate={{ opacity: 1, y: '0em', scaleX: 1 }}
            transition={{ type: 'spring', stiffness: 120, damping: 18, delay: delay + i * 0.07 }}
          >
            {w}
            {i < words.length - 1 ? ' ' : ''}
          </motion.span>
        ))}
      </span>
    </span>
  );
}

/** Primary action: a pill drawn a little toward the pointer, with its icon in its own nested well. */
export function MagneticButton({
  children,
  icon,
  className = '',
  ...rest
}: Readonly<ButtonHTMLAttributes<HTMLButtonElement> & { icon?: ReactNode }>) {
  const reduce = useReducedMotion();
  const x = useSpring(0, SPRING);
  const y = useSpring(0, SPRING);
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    if (reduce || e.pointerType !== 'mouse') return;
    const r = e.currentTarget.getBoundingClientRect();
    x.set((e.clientX - (r.left + r.width / 2)) * 0.12);
    y.set((e.clientY - (r.top + r.height / 2)) * 0.25);
  };
  const leave = () => {
    x.set(0);
    y.set(0);
  };
  const { onDrag: _d, onDragStart: _ds, onDragEnd: _de, onAnimationStart: _as, ...buttonProps } = rest;
  return (
    <motion.button
      {...buttonProps}
      style={{ x, y }}
      onPointerMove={move}
      onPointerLeave={leave}
      className={`group relative flex items-center justify-between gap-3 rounded-full py-2 pl-6 pr-2 transition-[box-shadow,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.98] ${className}`}
    >
      <span className="relative">{children}</span>
      {icon && (
        <span className="relative grid size-10 place-items-center rounded-full bg-white/15 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:-translate-y-px group-hover:translate-x-0.5 group-hover:scale-105">
          {icon}
        </span>
      )}
    </motion.button>
  );
}
