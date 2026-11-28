/**
 * Road ambience for the drive preview: the hum of the road, rain, wind and night crickets, made
 * from noise and oscillators (no recordings, no network). It is mood, scaled from the forecast at
 * each stretch, and it plays only when sound is on and "Road ambience during previews" is too.
 *
 *   ambience.start();                      // the preview begins
 *   ambience.update({ speedKmh, rainMmH, gustKmh, night });   // as often as every frame
 *   ambience.stop(800);                    // fades out over 800 ms
 *
 * Every change glides (no clicks), and it goes quiet while the tab is hidden.
 */
import { live, soundSettings, subscribeSound } from './engine';
import { noise, seeded, type Bus } from './voices';

export interface AmbienceInput {
  /** The vehicle's speed on this stretch. */
  speedKmh: number;
  /** Forecast precipitation at this stretch and hour. */
  rainMmH: number;
  /** Forecast gusts. */
  gustKmh: number;
  /** After sunset at this stretch and hour. */
  night: boolean;
}

/** Gains are linear amplitudes under the master volume; frequencies are in Hz. */
export interface AmbienceLevels {
  hum: { gain: number; cutoffHz: number };
  engine: { gain: number; freqHz: number };
  /** `hiss` is the wash of steady rain, `drops` the patter of single drops. */
  rain: { hiss: number; drops: number; cutoffHz: number };
  /** Gusts swell at `swellHz` around `gain`, by `depth` of it. */
  wind: { gain: number; centerHz: number; swellHz: number; depth: number };
  crickets: { gain: number };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));

/** Rain is heard on a log scale: 1 mm/h is clearly rain, 20 mm/h is a downpour, more is the same. */
const RAIN_FULL_MMH = 20;
/** Gusts under this are a breeze you don't hear inside a vehicle. */
const WIND_FROM_KMH = 15;
const WIND_FULL_KMH = 70;

/** The forecast at one stretch, as the mixer's settings. Pure, so it can be checked without audio. */
export function ambienceLevels(input: AmbienceInput): AmbienceLevels {
  const speed = clamp(input.speedKmh, 0, 140);
  const rain = clamp(input.rainMmH, 0, 200);
  const gust = clamp(input.gustKmh, 0, 200);
  const pace = Math.min(1, speed / 100);

  const wet = rain > 0 ? Math.min(1, Math.log1p(rain) / Math.log1p(RAIN_FULL_MMH)) : 0;
  const rainGain = rain > 0 ? 0.01 + 0.04 * wet : 0;

  const blow = Math.min(1, Math.max(0, (gust - WIND_FROM_KMH) / (WIND_FULL_KMH - WIND_FROM_KMH)));

  // Crickets are drowned out by heavy rain and by a fast, loud road.
  const cricketMask = (1 - 0.8 * wet) * (1 - 0.5 * pace);

  return {
    hum: { gain: 0.045 * Math.sqrt(pace), cutoffHz: 160 + 540 * pace },
    engine: { gain: speed > 0 ? 0.008 + 0.014 * pace : 0.005, freqHz: 36 + 0.55 * speed },
    rain: { hiss: rainGain * wet, drops: rainGain * (1 - 0.5 * wet), cutoffHz: 2400 + 3600 * wet },
    wind: { gain: 0.04 * blow, centerHz: 320 + 560 * blow, swellHz: 0.08 + 0.22 * blow, depth: 0.65 },
    crickets: { gain: input.night ? 0.01 * cricketMask : 0 },
  };
}

/** How quickly a change glides into place (time constant, seconds). */
const GLIDE = 0.35;

interface Graph {
  ctx: BaseAudioContext;
  out: GainNode;
  sources: AudioScheduledSourceNode[];
  humLp: BiquadFilterNode;
  hum: GainNode;
  engineOsc: OscillatorNode;
  engineSub: OscillatorNode;
  engine: GainNode;
  rainLp: BiquadFilterNode;
  hiss: GainNode;
  drops: GainNode;
  windBp: BiquadFilterNode;
  wind: GainNode;
  windLfo: OscillatorNode;
  windDepth: GainNode;
  crickets: GainNode;
}

const dropsCache = new WeakMap<BaseAudioContext, AudioBuffer>();
/** Two seconds of single raindrops: short ticks of noise at random strengths, scattered in time. */
function dropsBuffer(c: BaseAudioContext): AudioBuffer {
  let b = dropsCache.get(c);
  if (b) return b;
  b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const d = b.getChannelData(0);
  const r = seeded(23);
  const drops = 900;
  for (let k = 0; k < drops; k++) {
    const at = Math.floor(((r() + 1) / 2) * (d.length - 400));
    const amp = 0.25 + 0.75 * Math.abs(r());
    const len = Math.floor(c.sampleRate * (0.002 + 0.004 * Math.abs(r())));
    for (let i = 0; i < len; i++) d[at + i]! += r() * amp * Math.exp((-5 * i) / len);
  }
  dropsCache.set(c, b);
  return b;
}

function loop(c: BaseAudioContext, buffer: AudioBuffer, sources: AudioScheduledSourceNode[], offset: number) {
  const s = c.createBufferSource();
  s.buffer = buffer;
  s.loop = true;
  s.start(c.currentTime, offset % buffer.duration);
  sources.push(s);
  return s;
}

function osc(c: BaseAudioContext, type: OscillatorType, freq: number, sources: AudioScheduledSourceNode[]) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.start();
  sources.push(o);
  return o;
}

function gain(c: BaseAudioContext, value = 0) {
  const g = c.createGain();
  g.gain.value = value;
  return g;
}

function filter(c: BaseAudioContext, type: BiquadFilterType, freq: number, q = 0.7) {
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

function build(b: Bus): Graph {
  const c = b.ctx;
  const sources: AudioScheduledSourceNode[] = [];
  const out = gain(c);
  out.connect(b.out);
  const hiss = noise(c);

  // The road: low, filtered noise that opens up with speed, and the engine under it.
  const humLp = filter(c, 'lowpass', 200);
  const hum = gain(c);
  loop(c, hiss, sources, 0).connect(humLp);
  humLp.connect(hum).connect(out);

  const engineLp = filter(c, 'lowpass', 240);
  const engine = gain(c);
  const engineOsc = osc(c, 'sawtooth', 40, sources);
  const engineSub = osc(c, 'sine', 20, sources);
  engineOsc.connect(engineLp);
  engineSub.connect(engineLp);
  engineLp.connect(engine).connect(out);

  // Rain: a bright wash, and single drops over it.
  const rainLp = filter(c, 'lowpass', 3000);
  const rainHp = filter(c, 'highpass', 900);
  rainHp.connect(rainLp).connect(out);
  const hissG = gain(c);
  loop(c, hiss, sources, 0.7).connect(hissG).connect(rainHp);
  const dropsG = gain(c);
  loop(c, dropsBuffer(c), sources, 0).connect(dropsG).connect(rainHp);

  // Wind: band-passed noise that swells and falls with the gusts.
  const windBp = filter(c, 'bandpass', 400, 1.3);
  const wind = gain(c);
  const windPan = c.createStereoPanner();
  windPan.pan.value = -0.3;
  loop(c, hiss, sources, 1.3).connect(windBp);
  windBp.connect(wind).connect(windPan).connect(out);
  const windLfo = osc(c, 'sine', 0.1, sources);
  const windDepth = gain(c);
  windLfo.connect(windDepth).connect(wind.gain);

  // Crickets: a high note pulsed fast, in groups, off to one side.
  const carrier = osc(c, 'sine', 4700, sources);
  const pulse = gain(c, 0.5);
  const pulseLfo = osc(c, 'square', 30, sources);
  const pulseDepth = gain(c, 0.5);
  pulseLfo.connect(pulseDepth).connect(pulse.gain);
  const group = gain(c, 0.5);
  const groupLfo = osc(c, 'square', 2.3, sources);
  const groupDepth = gain(c, 0.5);
  groupLfo.connect(groupDepth).connect(group.gain);
  const crickets = gain(c);
  const cricketPan = c.createStereoPanner();
  cricketPan.pan.value = 0.45;
  carrier.connect(pulse).connect(group).connect(crickets).connect(cricketPan).connect(out);

  return { ctx: c, out, sources, humLp, hum, engineOsc, engineSub, engine, rainLp, hiss: hissG, drops: dropsG, windBp, wind, windLfo, windDepth, crickets };
}

function glide(param: AudioParam, value: number, t: number) {
  param.setTargetAtTime(value, t, GLIDE);
}

function apply(g: Graph, l: AmbienceLevels) {
  const t = g.ctx.currentTime;
  glide(g.hum.gain, l.hum.gain, t);
  glide(g.humLp.frequency, l.hum.cutoffHz, t);
  glide(g.engine.gain, l.engine.gain, t);
  glide(g.engineOsc.frequency, l.engine.freqHz, t);
  glide(g.engineSub.frequency, l.engine.freqHz / 2, t);
  glide(g.hiss.gain, l.rain.hiss, t);
  glide(g.drops.gain, l.rain.drops, t);
  glide(g.rainLp.frequency, l.rain.cutoffHz, t);
  glide(g.wind.gain, l.wind.gain, t);
  glide(g.windDepth.gain, l.wind.gain * l.wind.depth, t);
  glide(g.windBp.frequency, l.wind.centerHz, t);
  glide(g.windLfo.frequency, l.wind.swellHz, t);
  glide(g.crickets.gain, l.crickets.gain, t);
}

function teardown(g: Graph, fadeMs: number) {
  const t = g.ctx.currentTime;
  const p = g.out.gain;
  p.cancelScheduledValues(t);
  p.setValueAtTime(p.value, t);
  p.linearRampToValueAtTime(0, t + Math.max(0.02, fadeMs / 1000));
  window.setTimeout(() => {
    for (const s of g.sources) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    g.out.disconnect();
  }, fadeMs + 80);
}

const CALM: AmbienceInput = { speedKmh: 0, rainMmH: 0, gustKmh: 0, night: false };

let graph: Graph | null = null;
let wanted = false;
let input: AmbienceInput = CALM;
let watching = false;
/** Updates can arrive every frame; the mixer only needs a new target every so often (it glides). */
const APPLY_EVERY_MS = 100;
let lastApply = -Infinity;
let pendingApply: number | null = null;

function applyNow() {
  pendingApply = null;
  lastApply = performance.now();
  if (graph) apply(graph, ambienceLevels(input));
}

function allowed(): boolean {
  const s = soundSettings();
  return wanted && s.pref === 'on' && s.ambience && !document.hidden;
}

/** Build or tear down to match what's wanted and allowed right now. */
function reconcile(fadeMs = 250) {
  if (allowed()) {
    if (graph) return;
    const b = live();
    if (!b) return;
    graph = build(b);
    apply(graph, ambienceLevels(input));
    const t = graph.ctx.currentTime;
    graph.out.gain.setValueAtTime(0, t);
    graph.out.gain.linearRampToValueAtTime(1, t + 0.6);
  } else if (graph) {
    teardown(graph, fadeMs);
    graph = null;
  }
}

function watch() {
  if (watching) return;
  watching = true;
  subscribeSound(() => reconcile());
  document.addEventListener('visibilitychange', () => reconcile(120));
}

export const ambience = {
  /** The preview began. Silent unless sound and the ambience setting are both on. */
  start(initial?: AmbienceInput) {
    watch();
    wanted = true;
    if (initial) input = initial;
    reconcile();
  },
  /** The stretch under the playhead changed. Cheap to call every frame. */
  update(next: AmbienceInput) {
    input = next;
    if (!graph || pendingApply !== null) return;
    const wait = APPLY_EVERY_MS - (performance.now() - lastApply);
    if (wait <= 0) applyNow();
    else pendingApply = window.setTimeout(applyNow, wait);
  },
  /** The preview ended: fade out over `fadeMs`. */
  stop(fadeMs = 800) {
    wanted = false;
    input = CALM;
    reconcile(fadeMs);
  },
  /** Whether it is audible right now (sound on, setting on, a preview running, tab visible). */
  playing(): boolean {
    return graph !== null;
  },
};
