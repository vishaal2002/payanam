/**
 * Interface sounds, from the same journey as the reveal. Each one marks something that happened,
 * never a hover, and borrows its sound from the road:
 *
 *   - a trip sets off: the conductor's two bells (go) and an engine pulling away;
 *   - the plan's answer sounds like its verdict: go is the two bells, wait is the indicator
 *     ticking then a bell, hold is the air brake and a single bell (stop);
 *   - planning failed: an engine that cranks and doesn't catch;
 *   - the departure scrubber ticks like the indicator relay, crisp at safe hours and low and dull
 *     at risky ones, so you can hear the window;
 *   - night brings a cricket, day a bird; a copied link is a punched ticket.
 *
 * All of them are silent unless the person has switched sound on (see engine).
 */
import type { RiskLevel } from '../domain/modes';
import type { VerdictTone } from '../domain/verdict';
import { live, quiet } from './engine';
import { airBrake, birds, bulbHorn, busBell, crickets, engine, keyTurn, punch, relay, starter, thump, tick, whoosh, type Bus } from './voices';

const last = new Map<string, number>();

function cue(name: string, minGapMs: number, play: (b: Bus, t: number) => void) {
  const b = live();
  if (!b || quiet()) return;
  const now = performance.now();
  if (now - (last.get(name) ?? -Infinity) < minGapMs) return;
  last.set(name, now);
  play(b, b.ctx.currentTime + 0.005);
}

/** Detent pitch and length per risk level: a clear tick when it's safe, a low knock when it isn't. */
const DETENT: Record<RiskLevel, { freq: number; decay: number; gain: number }> = {
  0: { freq: 2600, decay: 0.03, gain: 0.04 },
  1: { freq: 1900, decay: 0.04, gain: 0.042 },
  2: { freq: 1250, decay: 0.055, gain: 0.046 },
  3: { freq: 720, decay: 0.08, gain: 0.05 },
  4: { freq: 420, decay: 0.12, gain: 0.055 },
};

/** A short pull away: idle, a rise in revs, easing off. */
function pullAway(b: Bus, t: number, gain = 0.05) {
  engine(b, t, 0.9, { freq: [30, 34, 48, 62, 66, 58, 44, 34], level: [0, 0.7, 0.9, 1, 0.9, 0.6, 0.3, 0], gain, panCurve: [-0.3, 0.3] });
}

/** The conductor's two bells: go. */
function go(b: Bus, t: number, gain = 0.07) {
  busBell(b, t, { gain });
  busBell(b, t + 0.16, { gain: gain * 0.9 });
}

export const sfx = {
  /** A control changed: a segmented option, a play toggle, zoom. */
  tap: () => cue('tap', 40, (b, t) => tick(b, t, { freq: 1800, gain: 0.035 })),

  /** A place picked from search: a pin set down. */
  select: () =>
    cue('select', 80, (b, t) => {
      thump(b, t, { gain: 0.08, from: 420, to: 260, decay: 0.06, send: 0.05 });
      tick(b, t + 0.01, { freq: 2600, gain: 0.03 });
    }),

  /** From and To swapped: the indicator, and a pass from one side to the other. */
  swap: () =>
    cue('swap', 120, (b, t) => {
      relay(b, t);
      whoosh(b, t + 0.04, 0.26, { from: 900, to: 2600, gain: 0.035, panCurve: [-0.6, 0.6], send: 0.15 });
    }),

  /** A trip sets off: two bells, and away. */
  depart: () =>
    cue('depart', 400, (b, t) => {
      go(b, t);
      pullAway(b, t + 0.3);
    }),

  /** The plan is in, and it sounds like its verdict. */
  ready: (tone: VerdictTone) =>
    cue('ready', 600, (b, t) => {
      if (tone === 'go') go(b, t);
      else if (tone === 'care') {
        // Go, with care: the indicator, then the bells.
        relay(b, t);
        go(b, t + 0.25, 0.055);
      } else if (tone === 'wait') {
        // Better later: the indicator ticks while you wait, then one bell.
        relay(b, t);
        relay(b, t + 0.36);
        busBell(b, t + 0.72, { gain: 0.06 });
      } else {
        // Hold: the air brake, and a single bell. Serious, not an alarm.
        airBrake(b, t, { gain: 0.06 });
        busBell(b, t + 0.35, { gain: 0.06, pitch: 1400 });
      }
    }),

  /** Planning failed: the starter cranks and the engine doesn't catch. */
  error: () =>
    cue('error', 600, (b, t) => {
      keyTurn(b, t, { gain: 0.14 });
      starter(b, t + 0.05, 0.42, { gain: 0.06, rate: 7 });
    }),

  /** A departure hour under the scrubber, by how risky that hour is. */
  detent: (level: RiskLevel) => {
    const d = DETENT[level];
    cue('detent', 28, (b, t) => tick(b, t, { freq: d.freq, decay: d.decay, gain: d.gain }));
  },

  /** A popover or panel opens, or closes. */
  open: () => cue('open', 80, (b, t) => tick(b, t, { freq: 1500, gain: 0.03 })),
  close: () => cue('close', 80, (b, t) => tick(b, t, { freq: 1100, gain: 0.03, decay: 0.05 })),

  /** The desktop dock grows into the full timeline, or folds away. */
  dock: (open: boolean) =>
    cue('dock', 200, (b, t) => whoosh(b, t, 0.34, open ? { from: 400, to: 2400, gain: 0.03 } : { from: 2400, to: 400, gain: 0.026 })),

  /** Day or night: one chirp of a bird, or of a cricket. Short, so a theme switch stays light. */
  theme: (dark: boolean) =>
    cue('theme', 200, (b, t) => {
      if (dark) crickets(b, t, { chirps: 1, gain: 0.016 });
      else birds(b, t, { seed: 5, notes: 2, gain: 0.03 });
    }),

  /** The auto pulled up at the end of the route on the map: pom-pom, softer than the reveal's. */
  horn: () =>
    cue('horn', 1200, (b, t) => {
      bulbHorn(b, t, { gain: 0.07 });
      bulbHorn(b, t + 0.2, { gain: 0.06, pitch: 392 });
    }),

  /** A link copied: a punched ticket. */
  done: () => cue('done', 200, (b, t) => punch(b, t)),

  /** Sound was just switched on: the key turning, so you know it works. */
  hello: () => cue('hello', 300, (b, t) => keyTurn(b, t, { gain: 0.14 })),
};
