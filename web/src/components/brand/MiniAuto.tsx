import { animate, useMotionValue, useReducedMotion, useSpring, useTransform, type MotionValue } from 'motion/react';
import { useEffect, useState } from 'react';
import { AutoRickshaw } from './AutoRickshaw';

/** The drawing's own width and rear wheel radius (see AutoRickshaw). */
const AUTO_W = 220;
const WHEEL_R = 16.5;
/** A parked auto idles this long, then the engine is switched off and everyone sits still. */
const IDLE_MS = 3500;

interface MiniAutoProps {
  /** Rendered width in px. */
  width: number;
  /**
   * How far it has driven, in px on screen. The wheels turn by exactly that much, so they never
   * skid. Without it, the wheels spin on their own while `moving`.
   */
  travel?: MotionValue<number>;
  moving?: boolean;
  /** Off the road, 0 to 1 (a bump or a dot it rolls over). */
  hop?: MotionValue<number>;
  /** Change it to sound the horn: the bulb squeezes twice. */
  honk?: number;
  /** Facing left. */
  flip?: boolean;
  className?: string;
}

/**
 * The reveal's auto, small, for the rest of the app: it drives the loader, putters through search
 * and draws the route on the map. Parked, it idles with a little engine shake for a few seconds and
 * then switches off, so nothing animates forever where it means nothing.
 */
export function MiniAuto({ width, travel, moving = false, hop, honk = 0, flip = false, className = '' }: Readonly<MiniAutoProps>) {
  const reduce = Boolean(useReducedMotion());
  const parked = !travel && !moving;
  const [settled, setSettled] = useState(false);
  const still = reduce || (parked && settled);
  const spin = useMotionValue(0);
  const shake = useMotionValue(0);
  const horn = useMotionValue(0);
  const none = useMotionValue(0);
  const radius = (WHEEL_R * width) / AUTO_W;
  const driven = travel ?? none;
  const wheel = useTransform(() => spin.get() + (driven.get() / radius) * (180 / Math.PI));
  const bump = hop ?? none;
  const lift = useTransform(() => (reduce ? 0 : shake.get() + bump.get() * 7));
  // The passengers land a beat after the auto does.
  const lagged = useSpring(lift, { stiffness: 380, damping: 9, mass: 0.7 });
  const bounce = useTransform(() => (lagged.get() - lift.get()) * 1.5);

  useEffect(() => {
    if (!parked) return;
    const t = window.setTimeout(() => setSettled(true), IDLE_MS);
    return () => window.clearTimeout(t);
  }, [parked]);

  useEffect(() => {
    if (reduce || travel || !moving) return;
    const c = animate(spin, spin.get() + 360, { duration: 0.45, ease: 'linear', repeat: Infinity });
    return () => c.stop();
  }, [reduce, travel, moving, spin]);

  useEffect(() => {
    if (still) {
      shake.set(0);
      return;
    }
    // The single cylinder at idle: a quick, small judder.
    const c = animate(shake, [0, 0.9, 0], { duration: 0.16, repeat: Infinity, ease: 'easeInOut' });
    return () => c.stop();
  }, [still, shake]);

  useEffect(() => {
    if (!honk) return;
    const c = animate(horn, [0, 1, 0, 0, 1, 0], { duration: 0.5, times: [0, 0.12, 0.42, 0.5, 0.62, 1] });
    return () => c.stop();
  }, [honk, horn]);

  return (
    <span className={`inline-block ${className}`} style={{ width, transform: flip ? 'scaleX(-1)' : undefined }} aria-hidden>
      <AutoRickshaw wheel={wheel} lift={lift} bounce={bounce} honk={horn} running={!still} still={still} flip={flip} className="block h-auto w-full" />
    </span>
  );
}
