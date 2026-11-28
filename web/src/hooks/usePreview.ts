/**
 * "Preview the drive": plays the selected departure as a 16 to 24 second journey. The auto runs the
 * route on the map, a clock HUD ticks the real time at each km, strip events become caption
 * chapters, the land takes the sky's tone, and (with sound on) the road ambience follows the
 * forecast at each stretch.
 *
 * Two clocks: the HUD reads every frame from a tiny store (only it re-renders), while the km the
 * map and the strip follow is published as React state a few times a second (the map's auto glides
 * between updates on its own). Reduced motion steps through still chapters instead.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { kmAtTime } from '../domain/playhead';
import type { SkyPhase, StripModel } from '../domain/strip';
import type { Evaluation } from '../domain/window';
import { chapterIndexAt, chapters as toChapters, msAtProgress, previewSeconds, previewTimeline, progressAtMs, roadSoundAt, skyAt, type Chapter } from '../lib/preview';
import { ambience } from '../sound';

export type PreviewStatus = 'idle' | 'playing' | 'paused' | 'done';

export interface PreviewFrame {
  /** Playback progress, 0 to 1. */
  p: number;
  /** The real clock at the auto. */
  ms: number;
  km: number;
}

interface Store {
  get: () => PreviewFrame;
  set: (f: PreviewFrame) => void;
  subscribe: (cb: () => void) => () => void;
}

function createStore(): Store {
  let frame: PreviewFrame = { p: 0, ms: 0, km: 0 };
  const subs = new Set<() => void>();
  return {
    get: () => frame,
    set: (f) => {
      frame = f;
      subs.forEach((cb) => cb());
    },
    subscribe: (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
  };
}

/** The map and the strip follow the auto at this rate; the auto smooths the rest. */
const PUBLISH_MS = 90;

export interface Preview {
  status: PreviewStatus;
  active: boolean;
  /** Where the auto is, for the map and the strip (null when idle). */
  km: number | null;
  sky: SkyPhase | null;
  chapters: Chapter[];
  chapterIndex: number;
  /** Seconds the whole preview plays for. */
  seconds: number;
  /** Steps through chapters instead of playing (reduced motion). */
  stepped: boolean;
  start: () => void;
  stop: () => void;
  /** Space: start, pause, resume, or replay after arriving. */
  toggle: () => void;
  seek: (p: number) => void;
  next: () => void;
  prev: () => void;
  /** Per-frame position for the HUD (read it with `usePreviewFrame`). */
  frames: Pick<Store, 'get' | 'subscribe'>;
  totalKm: number;
}

export function usePreview(opts: {
  /** The departure shown (the paused evaluation when a break is on). */
  evaluation: Evaluation | null;
  totalKm: number;
  /** Builds the strip model for chapters and sky; only called while a preview is on. */
  buildModel: () => StripModel | null;
  reduce: boolean;
}): Preview {
  const { evaluation, totalKm, buildModel, reduce } = opts;
  const [status, setStatus] = useState<PreviewStatus>('idle');
  const [store] = useState(createStore);
  const [km, setKm] = useState<number | null>(null);
  const active = status !== 'idle';

  const model = useMemo(() => (active ? buildModel() : null), [active, buildModel]);
  const chapters = useMemo(() => (model ? toChapters(model.rows, model.totalKm) : []), [model]);
  const timeline = useMemo(() => (evaluation ? previewTimeline(evaluation) : null), [evaluation]);
  const seconds = evaluation ? previewSeconds((evaluation.arriveMs - evaluation.departMs) / 1000) : PREVIEW_FALLBACK_S;

  // Everything the frame loop reads, without restarting it.
  const live = useRef({ evaluation, timeline, model, seconds });
  useEffect(() => {
    live.current = { evaluation, timeline, model, seconds };
  }, [evaluation, timeline, model, seconds]);

  /** Put the auto at progress `p`: the HUD at once, the map and strip now too. */
  const place = useCallback(
    (p: number) => {
      const { evaluation: e, timeline: t } = live.current;
      if (!e || !t) return;
      const ms = msAtProgress(t, p);
      const at = kmAtTime(e, ms);
      store.set({ p, ms, km: at });
      setKm(Math.round(at * 100) / 100);
    },
    [store],
  );

  // The departure changed under a running preview: same progress, new clock.
  useEffect(() => {
    if (active) place(store.get().p);
  }, [timeline, active, place, store]);

  // The frame loop: only while playing, and never under reduced motion.
  useEffect(() => {
    if (status !== 'playing' || reduce) return;
    let raf = 0;
    let last = performance.now();
    let published = 0;
    const tick = (now: number) => {
      const { evaluation: e, timeline: t, seconds: s } = live.current;
      if (!e || !t) return;
      const dt = Math.min(100, now - last);
      last = now;
      const p = Math.min(1, store.get().p + dt / 1000 / s);
      const ms = msAtProgress(t, p);
      const at = kmAtTime(e, ms);
      store.set({ p, ms, km: at });
      if (now - published >= PUBLISH_MS || p >= 1) {
        published = now;
        setKm(Math.round(at * 100) / 100);
      }
      if (p >= 1) {
        setStatus('done');
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [status, reduce, store]);

  // The road's sound follows the stretch under the auto, only while playing.
  const sky = model && km !== null ? skyAt(model.sky, km) : null;
  useEffect(() => {
    if (status !== 'playing') return;
    const sound = () => {
      const { evaluation: e, model: m } = live.current;
      if (!e) return null;
      const f = store.get();
      return roadSoundAt(e, f.km, f.ms, (m && skyAt(m.sky, f.km)) === 'night');
    };
    ambience.start(sound() ?? undefined);
    const off = store.subscribe(() => {
      const s = sound();
      if (s) ambience.update(s);
    });
    return () => {
      off();
      ambience.stop(700);
    };
  }, [status, store]);

  const chapterIndex = km === null ? 0 : chapterIndexAt(chapters, km);

  const start = useCallback(() => {
    if (!live.current.evaluation) return;
    place(0);
    setStatus('playing');
  }, [place]);

  const stop = useCallback(() => {
    setStatus('idle');
    setKm(null);
  }, []);

  const statusRef = useRef(status);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);
  const toggle = useCallback(() => {
    const s = statusRef.current;
    if (s === 'idle' || s === 'done') {
      if (!live.current.evaluation) return;
      place(0);
      setStatus('playing');
    } else setStatus(s === 'playing' ? 'paused' : 'playing');
  }, [place]);

  const seek = useCallback(
    (p: number) => {
      place(Math.min(1, Math.max(0, p)));
      setStatus((s) => (s === 'done' && p < 1 ? 'paused' : s));
    },
    [place],
  );

  /** Reduced motion's way through: from one chapter to the next, and back. */
  const stepTo = useCallback(
    (dir: 1 | -1) => {
      const { timeline: t } = live.current;
      if (!t || !chapters.length) return;
      const here = chapterIndexAt(chapters, store.get().km);
      const i = Math.min(chapters.length - 1, Math.max(0, here + dir));
      const p = progressAtMs(t, chapters[i]!.ms);
      place(p);
      setStatus((s) => (i === chapters.length - 1 ? 'done' : s === 'done' ? 'playing' : s));
    },
    [chapters, place, store],
  );
  const next = useCallback(() => stepTo(1), [stepTo]);
  const prev = useCallback(() => stepTo(-1), [stepTo]);

  return {
    status,
    active,
    km: active ? km : null,
    sky: active ? sky : null,
    chapters,
    chapterIndex,
    seconds,
    stepped: reduce,
    start,
    stop,
    toggle,
    seek,
    next,
    prev,
    frames: store,
    totalKm,
  };
}

/** The HUD's per-frame view of a preview: only the component that calls this re-renders each frame. */
export function usePreviewFrame(p: Pick<Preview, 'frames'>): PreviewFrame {
  return useSyncExternalStore(p.frames.subscribe, p.frames.get);
}

const PREVIEW_FALLBACK_S = 20;
