/**
 * The one AudioContext, the person's sound preference, and the browser's autoplay rules.
 *
 * Browsers keep a page silent until the person interacts with it (a click, tap or key). So on a
 * fresh load the reveal can only play its score where the browser already allows sound; otherwise
 * it plays silently, and the first tap or key unlocks sound for everything after it. A score that is
 * unlocked part-way through joins at the right moment instead of starting over.
 */
import { HOLD_S } from '../lib/splash';
import { playHandoff, splashCues } from './splash';
import { makeBus, subBus, type Bus } from './voices';

export type SoundState = 'off' | 'locked' | 'on';

const KEY = 'payanam.sound';
const VOLUME = 1;
const listeners = new Set<() => void>();
let enabled = readPref();
let ctx: AudioContext | null = null;
let bus: Bus | null = null;
/** A gesture has asked the context to resume, and it will (Safari reports it a moment later). */
let armed = false;
/** When a gesture last unlocked sound (performance.now). */
let unlockedAt = -Infinity;
/** Interface sounds hold back until then (epoch ms from performance.now), under the reveal. */
let quietUntil = 0;

function readPref(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

function emit() {
  listeners.forEach((l) => l());
}

export function subscribeSound(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function soundState(): SoundState {
  if (!enabled) return 'off';
  return ctx && (ctx.state === 'running' || armed) ? 'on' : 'locked';
}

function create(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  try {
    ctx = new AC({ latencyHint: 'interactive' });
  } catch {
    return null;
  }
  bus = makeBus(ctx, ctx.destination, VOLUME);
  ctx.addEventListener('statechange', () => {
    if (ctx?.state === 'running') armed = false;
    emit();
  });
  return ctx;
}

/** Called from a gesture: this is the moment browsers allow sound to start. */
function unlock() {
  if (!enabled) return;
  const c = create();
  if (!c || c.state === 'running') return;
  armed = true;
  unlockedAt = performance.now();
  c.resume().then(emit, () => {
    armed = false;
    emit();
  });
  emit();
}

/** Without a gesture: only where the browser already allows sound (and never where it says it won't). */
function tryAutostart() {
  if (!enabled) return;
  const policy = (navigator as Navigator & { getAutoplayPolicy?: (type: string) => string }).getAutoplayPolicy?.('audiocontext');
  if (policy === 'disallowed') return;
  const c = create();
  if (c && c.state !== 'running') void c.resume().catch(() => undefined);
}

if (typeof window !== 'undefined') {
  for (const type of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(type, unlock, { capture: true, passive: true });
  tryAutostart();
}

/** The current gesture is the one that unlocked sound (so a sound toggle shouldn't flip it back off). */
export function justUnlocked(): boolean {
  return performance.now() - unlockedAt < 1000;
}

export function setSoundEnabled(on: boolean) {
  if (on === enabled) return;
  enabled = on;
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* storage blocked: the choice lasts for this visit */
  }
  if (on) {
    unlock();
    if (bus && ctx) {
      bus.master.gain.cancelScheduledValues(ctx.currentTime);
      bus.master.gain.setValueAtTime(VOLUME, ctx.currentTime);
    }
  } else if (bus && ctx) {
    const t = ctx.currentTime;
    bus.master.gain.cancelScheduledValues(t);
    bus.master.gain.setValueAtTime(bus.master.gain.value, t);
    bus.master.gain.linearRampToValueAtTime(0, t + 0.12);
    const c = ctx;
    window.setTimeout(() => {
      if (!enabled) void c.suspend().catch(() => undefined);
    }, 200);
  }
  emit();
}

/**
 * The output to play on now, or null when sound is off, locked or the tab is hidden. `strict` asks
 * for a context that is actually running, for cues that must be placed against the clock.
 */
export function live(strict = false): Bus | null {
  if (!enabled || !ctx || !bus || document.hidden) return null;
  if (ctx.state !== 'running' && (strict || !armed)) return null;
  return bus;
}

/** Interface sounds wait while the reveal is playing. */
export function quiet(): boolean {
  return performance.now() < quietUntil;
}

/** The context time that will be heard at a given performance.now() instant. */
function ctxTimeAt(c: AudioContext, perfMs: number): number {
  const ts = c.getOutputTimestamp?.();
  if (ts?.performanceTime && ts.contextTime !== undefined) return ts.contextTime + (perfMs - ts.performanceTime) / 1000;
  return c.currentTime + (perfMs - performance.now()) / 1000 - (c.outputLatency || c.baseLatency || 0);
}

export interface SplashScore {
  /** The splash is handing off to the app (timed out, or skipped). */
  handoff: () => void;
  dispose: () => void;
}

/**
 * Score the reveal that mounted at `startPerf`. If sound is locked now and unlocks while the splash
 * is still up, the score joins at that moment, every remaining cue still on its frame.
 */
export function splashScore(startPerf: number, reduce: boolean): SplashScore {
  const cues = splashCues(reduce);
  let mix: ReturnType<typeof subBus> | null = null;
  let over = false;
  quietUntil = startPerf + (HOLD_S + 1.4) * 1000;

  const join = () => {
    if (mix || over) return;
    const b = live(true);
    if (!b || !ctx) return;
    mix = subBus(b);
    const elapsed = (performance.now() - startPerf) / 1000;
    const t0 = ctxTimeAt(ctx, startPerf);
    for (const cue of cues) {
      if (cue.dur !== undefined ? cue.at + cue.dur <= elapsed : cue.at < elapsed - 0.04) continue;
      // A cue a few ms late (the context has only just started) plays now rather than in the past.
      if (cue.dur !== undefined) cue.play(mix.bus, t0 + cue.at, Math.max(0, elapsed - cue.at, ctx.currentTime - t0 - cue.at));
      else cue.play(mix.bus, Math.max(ctx.currentTime, t0 + cue.at), 0);
    }
  };
  const unsubscribe = subscribeSound(() => {
    if (soundState() === 'off') mix?.fade(0.12);
    else join();
  });
  join();

  return {
    handoff() {
      if (over) return;
      over = true;
      const elapsed = (performance.now() - startPerf) / 1000;
      // Skipped early: cut what hasn't played yet, then open onto the map.
      if (elapsed < (reduce ? 0.9 : HOLD_S) - 0.05) mix?.fade(0.12);
      quietUntil = performance.now() + 1200;
      const b = live();
      if (b) playHandoff(b, b.ctx.currentTime + 0.005, reduce);
    },
    dispose() {
      unsubscribe();
      if (!over) mix?.fade(0.05);
      over = true;
    },
  };
}
