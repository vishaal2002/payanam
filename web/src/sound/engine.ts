/**
 * The one AudioContext, the person's sound preference, and the browser's autoplay rules.
 *
 * Sound is an invitation, never a default: the preference starts unset, and only an explicit "on"
 * makes any sound. Nothing listens for stray clicks to unlock audio, and nothing starts it without
 * a gesture. The context is created the first time sound is wanted, from the gesture that wants it:
 * the opt-in press itself, or (once someone has said yes) the next press of a control that plays a
 * cue. A score that starts part-way through the reveal joins at the right moment.
 */
import { HOLD_S } from '../lib/splash';
import { playHandoff, splashCues } from './splash';
import { makeBus, subBus, type Bus } from './voices';

/** What the person chose. `unset` (never asked) is silent, the same as `off`. */
export type SoundPref = 'unset' | 'on' | 'off';
/** Whether sound is off, chosen but waiting for a gesture to let the browser start it, or playing. */
export type SoundState = 'off' | 'locked' | 'on';

export interface SoundSettings {
  pref: SoundPref;
  state: SoundState;
  /** Master volume, 0 to 1. */
  volume: number;
  /** "Road ambience during previews". */
  ambience: boolean;
}

const KEY = 'payanam.sound';
const VOLUME_KEY = 'payanam.volume';
const AMBIENCE_KEY = 'payanam.ambience';
export const DEFAULT_VOLUME = 0.35;

/**
 * Stored values: 'on' and 'off' were only ever written by an explicit choice. Nothing stored means
 * the round-two default (on without asking), which now reads as never asked.
 */
export function parsePref(raw: string | null): SoundPref {
  return raw === 'on' || raw === 'off' ? raw : 'unset';
}

export function parseVolume(raw: string | null): number {
  const v = raw === null || raw.trim() === '' ? Number.NaN : Number(raw);
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : DEFAULT_VOLUME;
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage blocked: the choice lasts for this visit */
  }
}

const listeners = new Set<() => void>();
let pref: SoundPref = parsePref(read(KEY));
let volume = parseVolume(read(VOLUME_KEY));
let ambienceOn = read(AMBIENCE_KEY) !== 'off';
let ctx: AudioContext | null = null;
let bus: Bus | null = null;
/** A gesture has asked the context to resume, and it will (Safari reports it a moment later). */
let armed = false;
/** Interface sounds hold back until then (performance.now ms), under the reveal. */
let quietUntil = 0;
let snapshot: SoundSettings = { pref, state: soundState(), volume, ambience: ambienceOn };

function emit() {
  snapshot = { pref, state: soundState(), volume, ambience: ambienceOn };
  listeners.forEach((l) => l());
}

export function subscribeSound(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function soundState(): SoundState {
  if (pref !== 'on') return 'off';
  return ctx && (ctx.state === 'running' || armed) ? 'on' : 'locked';
}

export function soundPref(): SoundPref {
  return pref;
}

/** Everything Settings shows, as one object that only changes when something in it does. */
export function soundSettings(): SoundSettings {
  return snapshot;
}

/**
 * iOS 17+: 'ambient' respects the silent switch and mixes with the person's music or navigation
 * instead of pausing it.
 */
function preferAmbientSession() {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (!session) return;
  try {
    session.type = 'ambient';
  } catch {
    /* read-only or unsupported here */
  }
}

function create(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  preferAmbientSession();
  try {
    ctx = new AC({ latencyHint: 'interactive' });
  } catch {
    return null;
  }
  bus = makeBus(ctx, ctx.destination, volume);
  ctx.addEventListener('statechange', () => {
    if (ctx?.state === 'running') armed = false;
    emit();
  });
  return ctx;
}

/** Start (or resume) the context. Only ever called while a gesture is being handled. */
function arm() {
  const c = create();
  if (!c || c.state === 'running' || armed) return;
  armed = true;
  c.resume().then(emit, () => {
    armed = false;
    emit();
  });
  emit();
}

/**
 * Sound was chosen on an earlier visit: the first control pressed this visit that plays a cue
 * starts the context. Browsers only allow that during a gesture, so outside one it waits.
 */
function wake() {
  if (pref !== 'on' || armed || ctx?.state === 'running') return;
  const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
  if (activation && !activation.isActive) return;
  arm();
}

function rampMaster(to: number, seconds: number) {
  if (!bus || !ctx) return;
  const g = bus.master.gain;
  const t = ctx.currentTime;
  g.cancelScheduledValues(t);
  g.setValueAtTime(g.value, t);
  g.linearRampToValueAtTime(to, t + seconds);
}

/** Call from the press that makes the choice: that press is what lets the browser start sound. */
export function setSoundEnabled(on: boolean) {
  const next: SoundPref = on ? 'on' : 'off';
  const changed = next !== pref;
  pref = next;
  if (changed) write(KEY, next);
  if (on) {
    // Also when it was already on: chosen on an earlier visit, this press is what starts it now.
    arm();
    rampMaster(volume, 0.05);
  } else if (changed && ctx) {
    rampMaster(0, 0.12);
    const c = ctx;
    window.setTimeout(() => {
      if (pref !== 'on') void c.suspend().catch(() => undefined);
    }, 200);
  }
  emit();
}

export function soundVolume(): number {
  return volume;
}

/** Master volume, 0 to 1, kept for next time. */
export function setSoundVolume(v: number) {
  const next = Math.min(1, Math.max(0, v));
  if (next === volume) return;
  volume = next;
  write(VOLUME_KEY, String(next));
  if (pref === 'on' && bus && ctx) {
    const g = bus.master.gain;
    g.cancelScheduledValues(ctx.currentTime);
    g.setTargetAtTime(next, ctx.currentTime, 0.03);
  }
  emit();
}

export function ambienceEnabled(): boolean {
  return ambienceOn;
}

export function setAmbienceEnabled(on: boolean) {
  if (on === ambienceOn) return;
  ambienceOn = on;
  write(AMBIENCE_KEY, on ? 'on' : 'off');
  emit();
}

/**
 * The output to play on now, or null when sound is off, waiting for a gesture, or the tab is
 * hidden. `strict` asks for a context that is actually running, for cues placed against the clock.
 */
export function live(strict = false): Bus | null {
  if (pref !== 'on' || document.hidden) return null;
  wake();
  if (!ctx || !bus) return null;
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
 * Score the reveal that mounted at `startPerf`. If sound is off now and is switched on while the
 * splash is still up, the score joins at that moment, every remaining cue still on its frame.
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
