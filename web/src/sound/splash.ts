/**
 * The reveal's score: an auto rickshaw arriving, heard. Every cue is placed from the splash's own
 * timeline (lib/splash), so each sound lands on the frame it belongs to:
 *
 *   0.00  Before dawn: crickets.
 *   0.04  Off-screen left, the fare meter's flag goes down: clack.
 *   0.16  The driver pulls the starter lever twice; the single cylinder catches, dug-dug-dug.
 *   0.50  The auto pulls in. Engine rate, load, the tyres and the banner's flapping follow its speed,
 *         panned to where it is on screen. Each road joint is a bump and a shiver of the ghungroo.
 *   1.30  The speed breaker: a thump, the bells, and a happy "whee" from the back seat.
 *   1.95  The drum brakes bite as it pulls up beside the name.
 *   2.20  Pom-pom on the bulb horn. The ropes let go and the banner drops away.
 *   2.90  Birds. The engine idles until the hand-off, when the auto drives off to the right and
 *         the scene opens onto the map.
 */
import {
  ARRIVE,
  BANNER_DROP,
  BREAKER,
  DRIVE_DELAY,
  DRIVE_S,
  ENGINE_ON,
  FLAG_AT,
  HOLD_S,
  HORN_AT,
  IRIS_DELAY,
  IRIS_S,
  JOINTS,
  LEVER_AT,
  MARK_AT,
  TAMIL_AT,
  routeProgressAt,
  routeTimeAt,
} from '../lib/splash';
import { autoEngine, birds, bulbHorn, crickets, flutter, jingle, lever, meterFlag, seam, squeak, thump, whee, whoosh, type Bus } from './voices';

export interface Cue {
  /** Seconds after the splash starts. */
  at: number;
  /** Set for sounds that last, which can join part-way through. */
  dur?: number;
  name: string;
  play: (bus: Bus, t: number, skip: number) => void;
}

/** Where the auto is across the screen, as a stereo position: it rides in from the far left. */
export const panAt = (p: number) => -0.95 + 1.3 * p;
/** The engine idles until the hand-off; the drive away is the hand-off's own sound. */
export const ENGINE_END = HOLD_S;
export const BRAKE_AT = ARRIVE - 0.16;

/** The auto's speed at a moment, 0 to 1 (1 is its top speed, mid-drive). */
const STEP = 0.005;
const rawSpeed = (s: number) => (routeProgressAt(s + STEP) - routeProgressAt(s - STEP)) / (2 * STEP);
const TOP = rawSpeed(DRIVE_DELAY + DRIVE_S / 2);
export const speedAt = (s: number) => Math.max(0, Math.min(1, rawSpeed(s) / TOP));

const SAMPLES = 120;
const sample = (from: number, to: number, f: (s: number) => number) =>
  Array.from({ length: SAMPLES + 1 }, (_, i) => f(from + ((to - from) * i) / SAMPLES));

const IDLE = 13;

/** Firing rate (Hz): it catches with a flurry, idles, pulls away, cruises, eases off and idles. */
export function engineRateAt(s: number): number {
  if (s < ENGINE_ON + 0.06) return IDLE + 9 * (1 - (s - ENGINE_ON) / 0.06);
  if (s < DRIVE_DELAY) return IDLE;
  if (s < ARRIVE) return IDLE + 17 * speedAt(s);
  return IDLE;
}

function engineLevelAt(s: number): number {
  if (s < ENGINE_ON + 0.015) return ((s - ENGINE_ON) / 0.015) * 0.9;
  if (s < DRIVE_DELAY) return 0.75;
  if (s < ARRIVE) return 0.6 + 0.4 * speedAt(s);
  // Idling, and quietly out of the way of the horn and the birds, then handing over.
  const fade = Math.min(1, (ENGINE_END - s) / 0.08);
  return 0.42 * Math.max(0, fade);
}

const enginePanAt = (s: number) => panAt(routeProgressAt(s));

export function splashCues(reduce: boolean): Cue[] {
  if (reduce) {
    return [
      {
        at: 0.02,
        name: 'arrived',
        play: (b, t) => {
          bulbHorn(b, t, { gain: 0.1, pan: 0.35 });
          bulbHorn(b, t + 0.2, { gain: 0.1, pan: 0.35 });
          birds(b, t + 0.6, { seed: 3, pan: -0.3 });
        },
      },
    ];
  }

  const engineDur = ENGINE_END - ENGINE_ON;
  const cues: Cue[] = [
    { at: FLAG_AT, name: 'meter flag', play: (b, t) => meterFlag(b, t, { pan: panAt(0) }) },
    { at: 0.02, name: 'crickets', play: (b, t) => crickets(b, t, { gain: 0.016, pan: -0.4, chirps: 3 }) },
    { at: 0.9, name: 'crickets', play: (b, t) => crickets(b, t, { gain: 0.012, pan: 0.5, chirps: 2 }) },
    { at: LEVER_AT, name: 'lever', play: (b, t) => lever(b, t, { pan: panAt(0) }) },
    {
      at: ENGINE_ON,
      dur: engineDur,
      name: 'engine',
      play: (b, t, skip) =>
        autoEngine(b, t, engineDur, {
          rate: sample(ENGINE_ON, ENGINE_END, engineRateAt),
          level: sample(ENGINE_ON, ENGINE_END, engineLevelAt),
          panCurve: sample(ENGINE_ON, ENGINE_END, enginePanAt),
          skip,
        }),
    },
    {
      at: DRIVE_DELAY,
      dur: DRIVE_S,
      name: 'tyres',
      play: (b, t, skip) =>
        whoosh(b, t, DRIVE_S, {
          from: 240,
          to: 480,
          q: 0.6,
          gain: 0.04,
          send: 0.06,
          shape: sample(DRIVE_DELAY, ARRIVE, speedAt),
          panCurve: sample(DRIVE_DELAY, ARRIVE, enginePanAt),
          skip,
        }),
    },
    {
      at: DRIVE_DELAY,
      dur: DRIVE_S + 0.2,
      name: 'banner',
      // The banner trails the auto, so it's heard a little to the left of it.
      play: (b, t, skip) =>
        flutter(b, t, DRIVE_S + 0.2, {
          shape: sample(DRIVE_DELAY, ARRIVE + 0.2, (s) => 0.25 + 0.75 * speedAt(s)),
          panCurve: sample(DRIVE_DELAY, ARRIVE + 0.2, (s) => enginePanAt(s) - 0.3),
          skip,
        }),
    },
    ...JOINTS.map<Cue>((p, i) => {
      const at = routeTimeAt(p);
      const v = speedAt(at);
      return {
        at,
        name: `joint ${i + 1}`,
        play: (b, t) => {
          seam(b, t, { gain: 0.035 + 0.025 * v, gap: 0.03 + 0.05 * (1 - v), pan: panAt(p) });
          jingle(b, t + 0.01, { seed: 20 + i, bells: 3, gain: 0.018, pan: panAt(p) });
        },
      };
    }),
    {
      at: routeTimeAt(BREAKER),
      name: 'breaker',
      play: (b, t) => {
        const pan = panAt(BREAKER);
        seam(b, t, { gain: 0.09, gap: 0.05, pan });
        thump(b, t + 0.1, { gain: 0.1, from: 110, to: 55, decay: 0.2, pan });
        jingle(b, t + 0.02, { seed: 9, bells: 6, gain: 0.03, pan });
        whee(b, t + 0.03, { pan: pan - 0.15 });
      },
    },
    {
      at: BRAKE_AT,
      name: 'brakes',
      play: (b, t) => {
        squeak(b, t, { pan: panAt(0.97) });
        jingle(b, t + 0.14, { seed: 31, bells: 4, gain: 0.02, pan: panAt(1) });
      },
    },
    { at: MARK_AT, name: 'milestone', play: (b, t) => thump(b, t, { gain: 0.06, from: 130, to: 60, decay: 0.2, pan: -0.15 }) },
    ...HORN_AT.map<Cue>((at, i) => ({
      at,
      name: `horn ${i + 1}`,
      play: (b, t) => bulbHorn(b, t, { pan: panAt(1) + 0.05, pitch: i ? 412 : 405 }),
    })),
    {
      at: BANNER_DROP,
      name: 'banner drop',
      play: (b, t) => whoosh(b, t, 0.42, { from: 1800, to: 500, q: 0.7, gain: 0.03, send: 0.2, pan: -0.1 }),
    },
    { at: TAMIL_AT + 0.25, name: 'birds', play: (b, t) => birds(b, t, { seed: 3, pan: -0.35 }) },
    { at: TAMIL_AT + 0.65, name: 'birds', play: (b, t) => birds(b, t, { seed: 8, pan: 0.55, notes: 2, gain: 0.03 }) },
  ];
  return cues.sort((a, b) => a.at - b.at);
}

/** How long the auto takes to drive off at the hand-off. */
export const DRIVE_OFF_S = 0.85;

/**
 * The hand-off: a goodbye pom, the auto revving away to the right, and the iris opening onto the
 * map with a breath of open air.
 */
export function playHandoff(bus: Bus, t: number, reduce: boolean) {
  const at = t + (reduce ? 0 : IRIS_DELAY);
  if (!reduce) {
    bulbHorn(bus, t, { pan: 0.4, len: 0.11, gain: 0.1, pitch: 412 });
    const n = 24;
    autoEngine(bus, t, DRIVE_OFF_S + 0.3, {
      rate: Array.from({ length: n + 1 }, (_, i) => IDLE + 19 * Math.min(1, (i / n) * 1.6)),
      level: Array.from({ length: n + 1 }, (_, i) => 0.45 + 0.5 * Math.sin(Math.min(1, (i / n) * 1.8) * Math.PI * 0.5) * (1 - (i / n) ** 2)),
      panCurve: Array.from({ length: n + 1 }, (_, i) => 0.35 + 0.65 * (i / n) ** 1.5),
    });
  }
  whoosh(bus, at, IRIS_S + 0.4, { from: 300, to: 2400, q: 0.4, gain: reduce ? 0.02 : 0.04, send: 0.5, shape: [0, 0.8, 1, 0.8, 0.5, 0.25, 0.08, 0], panCurve: [-0.4, 0.4] });
  birds(bus, at + 0.3, { seed: 13, pan: 0.5, gain: 0.032 });
}
