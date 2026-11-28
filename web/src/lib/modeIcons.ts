import { BicycleIcon, CarIcon, MotorcycleIcon, PersonSimpleWalkIcon, TruckIcon, type Icon } from '@phosphor-icons/react';
import type { ModeId } from '../domain/modes';

export const MODE_ICON: Record<ModeId, Icon> = {
  car: CarIcon,
  truck: TruckIcon,
  motorcycle: MotorcycleIcon,
  bike: BicycleIcon,
  walk: PersonSimpleWalkIcon,
};

/** Keyframes for transform properties only; each starts and ends at rest. */
type Gesture = Partial<Record<'x' | 'y' | 'rotate' | 'scaleY', number[]>>;

/**
 * The small move each vehicle makes as you pick it (about 280 ms, transform only): the car pulls
 * away and settles, the two-wheeler leans into a bend, the truck sinks onto its springs, the bicycle
 * rocks over a pedal stroke, and the walker takes two steps. Skipped under reduced motion.
 */
export const MODE_GESTURE: Record<ModeId, Gesture> = {
  car: { x: [0, 3, -0.5, 0] },
  motorcycle: { rotate: [0, -14, 2, 0] },
  truck: { y: [0, 1.5, -0.5, 0], scaleY: [1, 0.9, 1.02, 1] },
  bike: { rotate: [0, 7, -4, 0] },
  walk: { y: [0, -2.5, 0, -2, 0] },
};

/** Where each gesture pivots: a lean turns about the wheels, a settle compresses toward the road. */
export const MODE_ORIGIN: Record<ModeId, string> = {
  car: '50% 50%',
  motorcycle: '50% 90%',
  truck: '50% 100%',
  bike: '50% 90%',
  walk: '50% 100%',
};

export const GESTURE_S = 0.28;
