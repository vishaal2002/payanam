/**
 * Payanam's instruments, synthesised with the Web Audio API: no sound files to download, and every
 * voice works the same in a live AudioContext or an OfflineAudioContext (which is how the score is
 * rendered and checked).
 *
 * The palette is the journey itself: an auto rickshaw (meter flag, starter lever, single cylinder,
 * bulb horn, ghungroo), and for the interface a key turning, an engine pulling away, tyres over
 * road joints, the indicator relay, an air brake, the conductor's bell on an Indian bus, and the
 * birds outside when you step out. Nothing is a sample: each is a small physical sketch.
 */

export interface Bus {
  ctx: BaseAudioContext;
  /** Dry input. */
  out: AudioNode;
  /** Reverb send. */
  verb: AudioNode;
  master: GainNode;
}

/** Deterministic noise, so offline renders are repeatable. */
export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 31 - 1;
  };
}

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
export function noise(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseCache.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0);
    const r = seeded(7);
    for (let i = 0; i < d.length; i++) d[i] = r();
    noiseCache.set(ctx, b);
  }
  return b;
}

/** A small hall: stereo noise with an exponential tail. */
function impulse(ctx: BaseAudioContext, seconds: number, decay: number): AudioBuffer {
  const len = Math.round(ctx.sampleRate * seconds);
  const b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    const r = seeded(11 + ch);
    for (let i = 0; i < len; i++) d[i] = r() * (1 - i / len) ** decay;
  }
  return b;
}

export function makeBus(ctx: BaseAudioContext, destination: AudioNode, volume = 0.8): Bus {
  const master = ctx.createGain();
  master.gain.value = volume;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.knee.value = 12;
  comp.ratio.value = 3;
  comp.attack.value = 0.004;
  comp.release.value = 0.25;
  const out = ctx.createGain();
  out.connect(comp);
  comp.connect(master);
  master.connect(destination);
  const verb = ctx.createConvolver();
  verb.buffer = impulse(ctx, 2.4, 3);
  const wet = ctx.createGain();
  wet.gain.value = 0.45;
  verb.connect(wet);
  wet.connect(out);
  return { ctx, out, verb, master };
}

/** A sub-mix that can be faded out on its own (the splash's score, when it's skipped). */
export function subBus(bus: Bus): { bus: Bus; fade: (seconds: number) => void } {
  const c = bus.ctx;
  const dry = c.createGain();
  const wet = c.createGain();
  dry.connect(bus.out);
  wet.connect(bus.verb);
  return {
    bus: { ...bus, out: dry, verb: wet },
    fade(seconds) {
      const t = c.currentTime;
      for (const g of [dry.gain, wet.gain]) {
        g.cancelScheduledValues(t);
        g.setValueAtTime(g.value, t);
        g.linearRampToValueAtTime(0, t + seconds);
      }
    },
  };
}

interface VoiceOpts {
  gain?: number;
  send?: number;
  pan?: number;
}

function voiceOut(bus: Bus, gain: number, send: number, pan: number): GainNode {
  const c = bus.ctx;
  const g = c.createGain();
  g.gain.value = gain;
  let node: AudioNode = g;
  if (pan) {
    const p = c.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p);
    node = p;
  }
  node.connect(bus.out);
  if (send > 0) {
    const s = c.createGain();
    s.gain.value = send;
    node.connect(s);
    s.connect(bus.verb);
  }
  return g;
}

function envelope(param: AudioParam, t: number, attack: number, decay: number, peak = 1) {
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + attack);
  param.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

function osc(c: BaseAudioContext, type: OscillatorType, freq: number) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  return o;
}

/** A soft, low landing: a sine that drops in pitch. */
export function thump(bus: Bus, t: number, o: VoiceOpts & { from?: number; to?: number; decay?: number } = {}) {
  const { gain = 0.3, from = 150, to = 52, decay = 0.4, send = 0.12, pan = 0 } = o;
  const c = bus.ctx;
  const out = voiceOut(bus, gain, send, pan);
  const env = c.createGain();
  envelope(env.gain, t, 0.003, decay);
  env.connect(out);
  const s = osc(c, 'sine', from);
  s.frequency.setValueAtTime(from, t);
  s.frequency.exponentialRampToValueAtTime(to, t + 0.14);
  s.connect(env);
  s.start(t);
  s.stop(t + decay + 0.05);
}

/** A short, dry tick: clock hands, detents and taps. */
export function tick(bus: Bus, t: number, o: VoiceOpts & { freq?: number; decay?: number } = {}) {
  const { gain = 0.05, freq = 2200, decay = 0.035, send = 0.06, pan = 0 } = o;
  const c = bus.ctx;
  const out = voiceOut(bus, gain, send, pan);
  const env = c.createGain();
  envelope(env.gain, t, 0.001, decay);
  env.connect(out);
  const s = osc(c, 'triangle', freq);
  s.frequency.setValueAtTime(freq, t);
  s.frequency.exponentialRampToValueAtTime(freq * 0.6, t + decay);
  s.connect(env);
  s.start(t);
  s.stop(t + decay + 0.03);
}

/** Resample a curve from a fraction of the way along it, keeping at least two points. */
function tail(curve: readonly number[], from: number): number[] {
  if (from <= 0) return [...curve];
  const n = curve.length - 1;
  const pos = Math.min(n, from * n);
  const i = Math.floor(pos);
  const first = curve[i]! + (curve[Math.min(n, i + 1)]! - curve[i]!) * (pos - i);
  const rest = curve.slice(i + 1);
  return rest.length ? [first, ...rest] : [first, first];
}

/** A rise and fall, for whooshes with no shape of their own. */
const SWELL = [0, 0.5, 0.9, 1, 0.85, 0.55, 0.25, 0];

/**
 * Filtered noise: wind, the road under a wheel, a door opening. `shape` and `pan` are curves over
 * its length; `skip` starts it part-way through (a score joining late stays on time).
 */
export function whoosh(
  bus: Bus,
  t: number,
  dur: number,
  o: VoiceOpts & { from?: number; to?: number; q?: number; shape?: readonly number[]; panCurve?: readonly number[]; skip?: number } = {},
) {
  const { gain = 0.06, from = 300, to = 3000, q = 0.9, send = 0.3, pan = 0, shape = SWELL, panCurve, skip = 0 } = o;
  if (skip >= dur - 0.02) return;
  const c = bus.ctx;
  const t0 = t + skip;
  const left = dur - skip;
  const k = skip / dur;
  const src = c.createBufferSource();
  src.buffer = noise(c);
  src.loop = true;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = q;
  bp.frequency.setValueAtTime(from * (to / from) ** k, t0);
  bp.frequency.exponentialRampToValueAtTime(to, t0 + left);
  const amp = c.createGain();
  amp.gain.setValueCurveAtTime(Float32Array.from(tail(shape, k), (v) => v * gain), t0, left);
  const p = c.createStereoPanner();
  if (panCurve) p.pan.setValueCurveAtTime(Float32Array.from(tail(panCurve, k), (v) => Math.max(-1, Math.min(1, v))), t0, left);
  else p.pan.value = pan;
  src.connect(bp);
  bp.connect(amp);
  amp.connect(p);
  p.connect(bus.out);
  if (send > 0) {
    const s = c.createGain();
    s.gain.value = send;
    p.connect(s);
    s.connect(bus.verb);
  }
  src.start(t0, (t0 * 0.37) % 1.5);
  src.stop(t0 + left + 0.05);
}

/** A short burst of filtered noise: clicks, punches, the hiss of air. */
function burst(
  bus: Bus,
  t: number,
  o: VoiceOpts & { type?: BiquadFilterType; freq?: number; q?: number; attack?: number; decay?: number; sweepTo?: number },
) {
  const { gain = 0.05, send = 0.1, pan = 0, type = 'bandpass', freq = 2000, q = 1, attack = 0.001, decay = 0.02, sweepTo } = o;
  const c = bus.ctx;
  const out = voiceOut(bus, gain, send, pan);
  const src = c.createBufferSource();
  src.buffer = noise(c);
  const f = c.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(freq, t);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + attack + decay);
  const env = c.createGain();
  envelope(env.gain, t, attack, decay);
  src.connect(f);
  f.connect(env);
  env.connect(out);
  src.start(t, (t * 0.61) % 1.5);
  src.stop(t + attack + decay + 0.03);
}

/**
 * The conductor's bell on an Indian bus: a small brass bell pulled by a cord. Two rings mean go,
 * one means stop. Inharmonic partials, the upper ones dying first.
 */
export function busBell(bus: Bus, t: number, o: VoiceOpts & { pitch?: number; decay?: number } = {}) {
  const { gain = 0.08, pitch = 1650, decay = 1.3, send = 0.35, pan = 0 } = o;
  const c = bus.ctx;
  const out = voiceOut(bus, gain, send, pan);
  const partials: [ratio: number, level: number, life: number][] = [
    [1, 1, 1],
    [2.76, 0.5, 0.5],
    [5.4, 0.28, 0.28],
    [8.93, 0.14, 0.16],
  ];
  for (const [ratio, level, life] of partials) {
    const s = osc(c, 'sine', pitch * ratio);
    const g = c.createGain();
    envelope(g.gain, t, 0.0015, decay * life, level);
    s.connect(g);
    g.connect(out);
    s.start(t);
    s.stop(t + decay * life + 0.05);
  }
  // The clapper's strike.
  burst(bus, t, { gain: gain * 0.5, freq: pitch * 3, q: 2, decay: 0.012, pan });
}

/** The key turning: a dry two-stage click. */
export function keyTurn(bus: Bus, t: number, o: VoiceOpts = {}) {
  const { gain = 0.2, pan = 0 } = o;
  burst(bus, t, { gain, freq: 3200, q: 3, decay: 0.012, pan });
  burst(bus, t + 0.05, { gain: gain * 0.8, freq: 2300, q: 3, decay: 0.016, pan });
}

/** The starter motor cranking: a low whirr chopped by the compression strokes. */
export function starter(bus: Bus, t: number, dur: number, o: VoiceOpts & { rate?: number } = {}) {
  const { gain = 0.07, rate = 10, send = 0.08, pan = 0 } = o;
  const c = bus.ctx;
  const out = voiceOut(bus, gain, send, pan);
  const whirr = osc(c, 'sawtooth', 95);
  whirr.frequency.setValueAtTime(70, t);
  whirr.frequency.linearRampToValueAtTime(115, t + dur);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 700;
  const chop = c.createGain();
  chop.gain.value = 0.5;
  const lfo = osc(c, 'square', rate);
  const depth = c.createGain();
  depth.gain.value = 0.5;
  lfo.connect(depth);
  depth.connect(chop.gain);
  const env = c.createGain();
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(1, t + 0.02);
  env.gain.setValueAtTime(1, t + dur - 0.04);
  env.gain.linearRampToValueAtTime(0, t + dur);
  whirr.connect(lp);
  lp.connect(chop);
  chop.connect(env);
  env.connect(out);
  for (const x of [whirr, lfo]) {
    x.start(t);
    x.stop(t + dur + 0.02);
  }
}

/** Soft clipping, for an engine's grit. */
function grit(c: BaseAudioContext): WaveShaperNode {
  const w = c.createWaveShaper();
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(2.2 * x);
  }
  w.curve = curve;
  return w;
}

/**
 * An engine: firing frequency and load follow curves over its length, so it idles, pulls away,
 * cruises and comes off the throttle exactly as the picture moves.
 */
export function engine(
  bus: Bus,
  t: number,
  dur: number,
  o: VoiceOpts & { freq: readonly number[]; level: readonly number[]; panCurve?: readonly number[]; skip?: number },
) {
  const { gain = 0.08, send = 0.12, pan = 0, freq, level, panCurve, skip = 0 } = o;
  if (skip >= dur - 0.02) return;
  const c = bus.ctx;
  const t0 = t + skip;
  const left = dur - skip;
  const k = skip / dur;
  const f = Float32Array.from(tail(freq, k));
  const fire = osc(c, 'sawtooth', f[0]!);
  fire.frequency.setValueCurveAtTime(f, t0, left);
  const rumble = osc(c, 'square', f[0]! / 2);
  rumble.frequency.setValueCurveAtTime(f.map((v) => v / 2), t0, left);
  const rg = c.createGain();
  rg.gain.value = 0.55;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 2.5;
  lp.frequency.setValueCurveAtTime(f.map((v) => v * 7), t0, left);
  const shaper = grit(c);
  const amp = c.createGain();
  amp.gain.setValueCurveAtTime(Float32Array.from(tail(level, k), (v) => v * gain), t0, left);
  const p = c.createStereoPanner();
  if (panCurve) p.pan.setValueCurveAtTime(Float32Array.from(tail(panCurve, k), (v) => Math.max(-1, Math.min(1, v))), t0, left);
  else p.pan.value = pan;
  fire.connect(shaper);
  rumble.connect(rg);
  rg.connect(shaper);
  shaper.connect(lp);
  lp.connect(amp);
  amp.connect(p);
  p.connect(bus.out);
  if (send > 0) {
    const s = c.createGain();
    s.gain.value = send;
    p.connect(s);
    s.connect(bus.verb);
  }
  for (const x of [fire, rumble]) {
    x.start(t0);
    x.stop(t0 + left + 0.05);
  }
}

/** Tyres over a road joint: front axle, then rear, closer together the faster you go. */
export function seam(bus: Bus, t: number, o: VoiceOpts & { gap?: number } = {}) {
  const { gain = 0.07, gap = 0.05, pan = 0 } = o;
  for (const [dt, g] of [
    [0, 1],
    [gap, 0.75],
  ] as const) {
    thump(bus, t + dt, { gain: gain * g, from: 120, to: 70, decay: 0.07, send: 0.04, pan });
    burst(bus, t + dt, { gain: gain * g * 0.6, type: 'lowpass', freq: 900, decay: 0.025, pan });
  }
}

/** The indicator relay: tick, then a lower tock. */
export function relay(bus: Bus, t: number, o: VoiceOpts & { tock?: boolean } = {}) {
  const { gain = 0.18, pan = 0, tock = true } = o;
  burst(bus, t, { gain, freq: 1500, q: 4, decay: 0.02, pan });
  if (tock) burst(bus, t + 0.09, { gain: gain * 0.8, freq: 950, q: 4, decay: 0.024, pan });
}

/** An air brake letting go: a click, then a bright hiss that falls. */
export function airBrake(bus: Bus, t: number, o: VoiceOpts & { decay?: number } = {}) {
  const { gain = 0.055, decay = 0.6, pan = 0, send = 0.2 } = o;
  burst(bus, t, { gain: gain * 0.6, freq: 2600, q: 4, decay: 0.01, pan });
  burst(bus, t + 0.015, { gain, type: 'bandpass', freq: 6200, q: 0.7, attack: 0.008, decay, sweepTo: 2600, pan, send });
}

/** A ticket punch: a metal bite with a little body behind it. */
export function punch(bus: Bus, t: number, o: VoiceOpts = {}) {
  const { gain = 0.06, pan = 0 } = o;
  burst(bus, t, { gain, freq: 2800, q: 2.5, decay: 0.014, pan });
  thump(bus, t, { gain: gain * 0.9, from: 260, to: 160, decay: 0.05, send: 0.03, pan });
}

/** One bird's phrase: quick upward chirps. Deterministic, so a render is repeatable. */
export function birds(bus: Bus, t: number, o: VoiceOpts & { seed?: number; notes?: number } = {}) {
  const { gain = 0.04, send = 0.5, pan = 0, seed = 1, notes = 3 } = o;
  const c = bus.ctx;
  const r = seeded(seed);
  const out = voiceOut(bus, gain, send, pan);
  let at = t;
  for (let i = 0; i < notes; i++) {
    const f0 = 2900 + r() * 500;
    const f1 = f0 * (1.35 + r() * 0.2);
    const len = 0.05 + Math.abs(r()) * 0.03;
    const s = osc(c, 'sine', f0);
    s.frequency.setValueAtTime(f0, at);
    s.frequency.exponentialRampToValueAtTime(f1, at + len);
    const g = c.createGain();
    envelope(g.gain, at, 0.006, len);
    s.connect(g);
    g.connect(out);
    s.start(at);
    s.stop(at + len + 0.03);
    at += len + 0.04 + Math.abs(r()) * 0.05;
  }
}

/** Crickets at night: a high note pulsed in threes. */
export function crickets(bus: Bus, t: number, o: VoiceOpts & { chirps?: number } = {}) {
  const { gain = 0.02, send = 0.4, pan = 0, chirps = 2 } = o;
  const c = bus.ctx;
  const out = voiceOut(bus, gain, send, pan);
  for (let k = 0; k < chirps; k++) {
    for (let i = 0; i < 3; i++) {
      const at = t + k * 0.32 + i * 0.03;
      const s = osc(c, 'sine', 4700);
      const g = c.createGain();
      envelope(g.gain, at, 0.003, 0.018);
      s.connect(g);
      g.connect(out);
      s.start(at);
      s.stop(at + 0.03);
    }
  }
}

/* ---------- The auto rickshaw ---------- */

const pulseCache = new WeakMap<BaseAudioContext, PeriodicWave>();
/** A narrow pulse, one per firing stroke: the "dug" of a single cylinder. */
function pulseWave(c: BaseAudioContext): PeriodicWave {
  let w = pulseCache.get(c);
  if (!w) {
    const n = 40;
    const duty = 0.16;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let k = 1; k < n; k++) real[k] = ((2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty)) * (1 - k / n);
    w = c.createPeriodicWave(real, imag);
    pulseCache.set(c, w);
  }
  return w;
}

/**
 * An auto rickshaw's single cylinder: a thudding pulse at the firing rate, the rasp of the exhaust
 * on each stroke, and the body panels rattling along. Rate (Hz) and load follow curves over its
 * length, so it idles "dug-dug-dug", pulls away and eases off exactly as the picture moves.
 */
export function autoEngine(
  bus: Bus,
  t: number,
  dur: number,
  o: VoiceOpts & { rate: readonly number[]; level: readonly number[]; panCurve?: readonly number[]; skip?: number },
) {
  const { gain = 0.085, send = 0.1, pan = 0, rate, level, panCurve, skip = 0 } = o;
  if (skip >= dur - 0.02) return;
  const c = bus.ctx;
  const t0 = t + skip;
  const left = dur - skip;
  const k = skip / dur;
  const f = Float32Array.from(tail(rate, k));
  const stop = t0 + left + 0.05;

  const pulse = c.createOscillator();
  pulse.setPeriodicWave(pulseWave(c));
  pulse.frequency.setValueCurveAtTime(f, t0, left);

  const amp = c.createGain();
  amp.gain.setValueCurveAtTime(Float32Array.from(tail(level, k), (v) => v * gain), t0, left);
  const p = c.createStereoPanner();
  if (panCurve) p.pan.setValueCurveAtTime(Float32Array.from(tail(panCurve, k), (v) => Math.max(-1, Math.min(1, v))), t0, left);
  else p.pan.value = pan;
  amp.connect(p);
  p.connect(bus.out);
  if (send > 0) {
    const s = c.createGain();
    s.gain.value = send;
    p.connect(s);
    s.connect(bus.verb);
  }

  // The thud: the pulse through a resonant low-pass that opens as it revs.
  const body = c.createBiquadFilter();
  body.type = 'lowpass';
  body.Q.value = 4;
  body.frequency.setValueCurveAtTime(f.map((v) => 120 + v * 9), t0, left);
  const shaper = grit(c);
  pulse.connect(body);
  body.connect(shaper);
  shaper.connect(amp);

  // The exhaust's rasp and the panels' rattle: noise, opened on each stroke.
  const src = c.createBufferSource();
  src.buffer = noise(c);
  src.loop = true;
  for (const [type, freq, q, depth] of [
    ['bandpass', 1100, 1.1, 0.55],
    ['highpass', 3800, 0.7, 0.16],
  ] as const) {
    const flt = c.createBiquadFilter();
    flt.type = type;
    flt.frequency.value = freq;
    flt.Q.value = q;
    const gate = c.createGain();
    gate.gain.value = 0;
    const d = c.createGain();
    d.gain.value = depth;
    pulse.connect(d);
    d.connect(gate.gain);
    src.connect(flt);
    flt.connect(gate);
    gate.connect(amp);
  }
  pulse.start(t0);
  pulse.stop(stop);
  src.start(t0, (t0 * 0.43) % 1.5);
  src.stop(stop);
}

/** The starter lever pulled up: a ratchet, then the cylinder's cough. Twice, and it catches. */
export function lever(bus: Bus, t: number, o: VoiceOpts = {}) {
  const { gain = 0.08, pan = 0 } = o;
  for (const [at, g] of [
    [0, 0.8],
    [0.15, 1],
  ] as const) {
    for (let i = 0; i < 4; i++) burst(bus, t + at + i * 0.022, { gain: gain * g * 0.7, freq: 2600 - i * 180, q: 3, decay: 0.01, pan });
    thump(bus, t + at + 0.09, { gain: gain * g * 1.4, from: 140, to: 60, decay: 0.12, send: 0.05, pan });
    burst(bus, t + at + 0.09, { gain: gain * g * 0.5, type: 'lowpass', freq: 700, decay: 0.05, pan });
  }
}

/** The fare meter's flag pulled down: a tin clack, with a little ring in the metal. */
export function meterFlag(bus: Bus, t: number, o: VoiceOpts = {}) {
  const { gain = 0.12, pan = 0 } = o;
  burst(bus, t, { gain, freq: 1700, q: 2.5, decay: 0.018, pan });
  thump(bus, t, { gain: gain * 0.6, from: 420, to: 230, decay: 0.06, send: 0.05, pan });
  const c = bus.ctx;
  const out = voiceOut(bus, gain * 0.12, 0.2, pan);
  const s = osc(c, 'sine', 2350);
  const g = c.createGain();
  envelope(g.gain, t + 0.004, 0.002, 0.16);
  s.connect(g);
  g.connect(out);
  s.start(t);
  s.stop(t + 0.2);
}

/**
 * The rubber bulb horn: a reed buzzing in a brass trumpet, "pom". The note sags a little as the
 * bulb empties, and a breath of air rides on top.
 */
export function bulbHorn(bus: Bus, t: number, o: VoiceOpts & { pitch?: number; len?: number } = {}) {
  const { gain = 0.15, pitch = 405, len = 0.16, send = 0.16, pan = 0 } = o;
  const c = bus.ctx;
  const out = voiceOut(bus, gain, send, pan);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1150;
  bp.Q.value = 1.3;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 3400;
  const env = c.createGain();
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(1, t + 0.014);
  env.gain.setValueAtTime(1, t + len - 0.05);
  env.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.05);
  bp.connect(lp);
  lp.connect(env);
  env.connect(out);
  for (const [type, mul, level] of [
    ['sawtooth', 1, 0.8],
    ['square', 1.006, 0.45],
  ] as const) {
    const s = osc(c, type, pitch);
    s.frequency.setValueAtTime(pitch * mul * 1.07, t);
    s.frequency.exponentialRampToValueAtTime(pitch * mul, t + 0.03);
    s.frequency.linearRampToValueAtTime(pitch * mul * 0.95, t + len);
    const g = c.createGain();
    g.gain.value = level;
    s.connect(g);
    g.connect(bp);
    s.start(t);
    s.stop(t + len + 0.08);
  }
  burst(bus, t, { gain: gain * 0.18, freq: 2600, q: 0.8, attack: 0.01, decay: len * 0.8, pan });
}

/** Ghungroo: the little brass bells strung across an auto's front, shaken by a bump. */
export function jingle(bus: Bus, t: number, o: VoiceOpts & { seed?: number; bells?: number } = {}) {
  const { gain = 0.03, send = 0.35, pan = 0, seed = 5, bells = 5 } = o;
  const c = bus.ctx;
  const r = seeded(seed);
  const out = voiceOut(bus, gain, send, pan);
  for (let i = 0; i < bells; i++) {
    const at = t + i * 0.016 + Math.abs(r()) * 0.02;
    const f = 4300 + Math.abs(r()) * 2600;
    for (const [mul, lvl] of [
      [1, 1],
      [2.4, 0.35],
    ] as const) {
      const s = osc(c, 'sine', f * mul);
      const g = c.createGain();
      envelope(g.gain, at, 0.001, 0.12 / mul, lvl);
      s.connect(g);
      g.connect(out);
      s.start(at);
      s.stop(at + 0.16);
    }
  }
}

/** A happy "whee" over the speed breaker: a slide whistle with a wobble. */
export function whee(bus: Bus, t: number, o: VoiceOpts & { len?: number } = {}) {
  const { gain = 0.04, send = 0.3, pan = 0, len = 0.3 } = o;
  const c = bus.ctx;
  const out = voiceOut(bus, gain, send, pan);
  const s = osc(c, 'sine', 760);
  s.frequency.setValueAtTime(760, t);
  s.frequency.exponentialRampToValueAtTime(1580, t + len * 0.75);
  s.frequency.exponentialRampToValueAtTime(1380, t + len);
  const lfo = osc(c, 'sine', 8.5);
  const depth = c.createGain();
  depth.gain.value = 28;
  lfo.connect(depth);
  depth.connect(s.frequency);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(1, t + 0.04);
  g.gain.setValueAtTime(1, t + len * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.06);
  s.connect(g);
  g.connect(out);
  for (const x of [s, lfo]) {
    x.start(t);
    x.stop(t + len + 0.1);
  }
}

/** Cloth in the wind: the banner, flapping faster as the auto speeds up. */
export function flutter(
  bus: Bus,
  t: number,
  dur: number,
  o: VoiceOpts & { shape: readonly number[]; panCurve?: readonly number[]; skip?: number; rate?: number },
) {
  const { gain = 0.03, send = 0.12, pan = 0, shape, panCurve, skip = 0, rate = 13 } = o;
  if (skip >= dur - 0.02) return;
  const c = bus.ctx;
  const t0 = t + skip;
  const left = dur - skip;
  const k = skip / dur;
  const src = c.createBufferSource();
  src.buffer = noise(c);
  src.loop = true;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 950;
  bp.Q.value = 0.8;
  const flap = c.createGain();
  flap.gain.value = 0.5;
  const lfo = osc(c, 'triangle', rate);
  const depth = c.createGain();
  depth.gain.value = 0.5;
  lfo.connect(depth);
  depth.connect(flap.gain);
  const amp = c.createGain();
  amp.gain.setValueCurveAtTime(Float32Array.from(tail(shape, k), (v) => v * gain), t0, left);
  const p = c.createStereoPanner();
  if (panCurve) p.pan.setValueCurveAtTime(Float32Array.from(tail(panCurve, k), (v) => Math.max(-1, Math.min(1, v))), t0, left);
  else p.pan.value = pan;
  src.connect(bp);
  bp.connect(flap);
  flap.connect(amp);
  amp.connect(p);
  p.connect(bus.out);
  if (send > 0) {
    const s = c.createGain();
    s.gain.value = send;
    p.connect(s);
    s.connect(bus.verb);
  }
  src.start(t0, (t0 * 0.29) % 1.5);
  lfo.start(t0);
  for (const x of [src, lfo]) x.stop(t0 + left + 0.05);
}

/** Drum brakes biting: a short squeal over a scrub of tyre. */
export function squeak(bus: Bus, t: number, o: VoiceOpts = {}) {
  const { gain = 0.018, pan = 0 } = o;
  const c = bus.ctx;
  const out = voiceOut(bus, gain, 0.15, pan);
  const s = osc(c, 'sine', 2850);
  const lfo = osc(c, 'sine', 31);
  const depth = c.createGain();
  depth.gain.value = 40;
  lfo.connect(depth);
  depth.connect(s.frequency);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(1, t + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
  s.connect(g);
  g.connect(out);
  for (const x of [s, lfo]) {
    x.start(t);
    x.stop(t + 0.25);
  }
  burst(bus, t, { gain: gain * 2.2, type: 'lowpass', freq: 600, attack: 0.02, decay: 0.16, pan });
}
