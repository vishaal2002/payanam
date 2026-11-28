/**
 * The brand reveal's timeline, in seconds from the moment the splash mounts. The animation
 * (components/brand/Splash) and its score (sound/splash) both read these, so every sound lands on
 * the frame it belongs to by construction rather than by hand-tuned delays.
 */
import { EASE } from './motion';

/** The meter flag goes down, and the driver pulls the starter lever. */
export const FLAG_AT = 0.04;
export const LEVER_AT = 0.16;
/** The engine catches. */
export const ENGINE_ON = 0.42;
/** The auto pulls away, and how long it takes to reach its spot beside the name. */
export const DRIVE_DELAY = 0.5;
export const DRIVE_S = 1.6;
export const ARRIVE = DRIVE_DELAY + DRIVE_S;
/** The speed breaker in the road, as a fraction of the drive: everyone hops. */
export const BREAKER = 0.5;
/** Pulled up: the horn, pom-pom. */
export const HORN_AT = [ARRIVE + 0.1, ARRIVE + 0.3] as const;
/**
 * Night to dawn: the auto drives in before sunrise with its headlamp on, and the sky lightens as it
 * pulls up, done by the time the banner drops. Payanam is about the hour you leave; the reveal is
 * the hour it gets light.
 */
export const DAWN_AT = ARRIVE - 0.22;
export const DAWN_S = 0.75;
/** The clock in the corner runs from before first light to the hour the sky turns. */
export const CLOCK_FROM_MIN = 5 * 60 + 41;
export const CLOCK_TO_MIN = 6 * 60 + 12;
/** The milestone rises out of the road behind the auto. */
export const MARK_AT = ARRIVE + 0.04;
/** The ropes let go and the banner drops away, leaving the name it carried. */
export const BANNER_DROP = ARRIVE + 0.2;
/** Each letter settles into the wordmark this long after the one before. */
export const letterAt = (i: number) => BANNER_DROP + 0.08 + i * 0.04;
/** The Tamil is written under the line the auto drew. */
export const TAMIL_AT = ARRIVE + 0.58;
/** How long the Tamil takes to write: it is whole before the hand-off, never cut off mid-word. */
export const TAMIL_S = 0.55;
export const TAGLINE_AT = ARRIVE + 0.8;
/** The engine settles to an idle and is switched off. */
export const ENGINE_OFF = ARRIVE + 1.05;
/** Hand-off: the auto drives off and the scene irises open onto the map. */
export const HOLD_MS = 3500;
export const HOLD_S = HOLD_MS / 1000;
/** The iris waits this long after the hand-off, then opens over this long. */
export const IRIS_DELAY = 0.08;
export const IRIS_S = 0.95;
/** Reduced motion: the finished picture, held, then a fade. */
export const REDUCED_HOLD_MS = 1100;

/** Road joints the wheels go over, as fractions of the drive. The breaker sits between them. */
export const JOINTS = [0.14, 0.28, 0.72, 0.86];

const [X1, Y1, X2, Y2] = EASE.route;
const bez = (u: number, a: number, b: number) => 3 * (1 - u) ** 2 * u * a + 3 * (1 - u) * u ** 2 * b + u ** 3;

/** Solve one coordinate of the curve for its parameter (both are monotonic for this ease). */
function solve(target: number, a: number, b: number): number {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    if (bez(mid, a, b) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** How far through its drive the auto is (0 to 1) at a time after the splash mounts. */
export function routeProgressAt(s: number): number {
  const x = Math.min(1, Math.max(0, (s - DRIVE_DELAY) / DRIVE_S));
  return bez(solve(x, X1, X2), Y1, Y2);
}

/** When the auto reaches a point in its drive (0 to 1), in seconds after the splash mounts. */
export function routeTimeAt(p: number): number {
  return DRIVE_DELAY + bez(solve(p, Y1, Y2), X1, X2) * DRIVE_S;
}

/** The hop over the speed breaker (and the small ones at the joints), as a lift 0 to 1. */
export function hopAt(p: number): number {
  const bump = (at: number, w: number) => Math.exp(-(((p - at) / w) ** 2));
  return bump(BREAKER, 0.035) + JOINTS.reduce((s, j) => s + 0.18 * bump(j, 0.012), 0);
}
