/**
 * "Preview the drive": the trip at the selected departure, played in about 16 to 24 seconds. This is
 * the pure part: how long it plays, how playback progress maps onto the real clock (a break holds the
 * auto still for a beat, not for half the preview), which strip event is the current chapter, and
 * what the road sounds like at a km. The hook drives it; the HUD shows it.
 */
import type { SkyPhase, StripRow, StripRowKind } from '../domain/strip';
import type { Evaluation } from '../domain/window';

/** Short trips still get time to read; long ones never drag. */
export const PREVIEW_MIN_S = 16;
export const PREVIEW_MAX_S = 24;

/** How long the preview plays for a trip of `tripS` seconds on the road. */
export function previewSeconds(tripS: number): number {
  const h = Math.max(0, tripS) / 3600;
  // 16 s for a short hop, growing with the trip, 24 s from about 12 hours.
  return Math.round((PREVIEW_MIN_S + (PREVIEW_MAX_S - PREVIEW_MIN_S) * Math.min(1, h / 12)) * 10) / 10;
}

export interface Segment {
  /** Real clock, ms. */
  fromMs: number;
  toMs: number;
  kind: 'drive' | 'hold';
  /** Share of playback, 0 to 1, where this segment starts and ends. */
  p0: number;
  p1: number;
}

/** A break gets at most this share of the playback, however long it really is. */
const HOLD_SHARE_MAX = 0.1;
/** And at least this, so it reads as a stop at all. */
const HOLD_SHARE_MIN = 0.05;

type Timed = Pick<Evaluation, 'departMs' | 'arriveMs' | 'readings' | 'pause'>;

/**
 * The trip as playback segments: driving runs at the real clock's pace, and a break (when the
 * evaluation has one) is squeezed to a short hold, so the auto visibly waits and then moves on.
 */
export function previewTimeline(e: Timed): Segment[] {
  const total = Math.max(1, e.arriveMs - e.departMs);
  const at = e.pause ? e.readings[e.pause.atIndex] : undefined;
  if (!e.pause || !at || e.pause.durationS <= 0) {
    return [{ fromMs: e.departMs, toMs: e.departMs + total, kind: 'drive', p0: 0, p1: 1 }];
  }
  const holdFrom = at.etaMs;
  const holdTo = Math.min(e.arriveMs, holdFrom + e.pause.durationS * 1000);
  const driveMs = Math.max(1, total - (holdTo - holdFrom));
  const holdShare = Math.min(HOLD_SHARE_MAX, Math.max(HOLD_SHARE_MIN, (holdTo - holdFrom) / total));
  const driveShare = 1 - holdShare;
  const beforeShare = ((holdFrom - e.departMs) / driveMs) * driveShare;
  return [
    { fromMs: e.departMs, toMs: holdFrom, kind: 'drive', p0: 0, p1: beforeShare },
    { fromMs: holdFrom, toMs: holdTo, kind: 'hold', p0: beforeShare, p1: beforeShare + holdShare },
    { fromMs: holdTo, toMs: e.arriveMs, kind: 'drive', p0: beforeShare + holdShare, p1: 1 },
  ];
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** The real clock at playback progress `p` (0 to 1). */
export function msAtProgress(segments: readonly Segment[], p: number): number {
  const q = clamp01(p);
  const s = segments.find((seg) => q <= seg.p1) ?? segments[segments.length - 1]!;
  const f = s.p1 > s.p0 ? (q - s.p0) / (s.p1 - s.p0) : 1;
  return s.fromMs + clamp01(f) * (s.toMs - s.fromMs);
}

/** Playback progress at a real clock time: the inverse of `msAtProgress`. */
export function progressAtMs(segments: readonly Segment[], ms: number): number {
  const first = segments[0]!;
  const last = segments[segments.length - 1]!;
  if (ms <= first.fromMs) return 0;
  if (ms >= last.toMs) return 1;
  const s = segments.find((seg) => ms <= seg.toMs) ?? last;
  const f = s.toMs > s.fromMs ? (ms - s.fromMs) / (s.toMs - s.fromMs) : 1;
  return s.p0 + clamp01(f) * (s.p1 - s.p0);
}

/* ---------- Chapters ---------- */

/** Strip events that make a caption. Fuel and milestone rows are detail for the strip, not the story. */
const CHAPTER_KINDS: ReadonlySet<StripRowKind> = new Set(['start', 'end', 'place', 'border', 'river', 'pass', 'summit', 'sunrise', 'sunset', 'weather', 'gap', 'break']);

/** Chapters closer than this share of the trip merge into one (the more telling one wins). */
const MIN_CHAPTER_GAP = 0.03;
const KIND_WEIGHT: Partial<Record<StripRowKind, number>> = { start: 9, end: 9, break: 8, pass: 7, weather: 6, border: 5, river: 4, sunset: 4, sunrise: 4, summit: 3, gap: 3, place: 2 };

export type Chapter = Pick<StripRow, 'id' | 'km' | 'ms' | 'kind' | 'title' | 'detail' | 'level'>;

/** The captions for a preview, in road order, spaced so each one has time to be read. */
export function chapters(rows: readonly StripRow[], totalKm: number): Chapter[] {
  const sorted = rows.filter((r) => CHAPTER_KINDS.has(r.kind)).sort((a, b) => a.km - b.km || a.ms - b.ms);
  const out: Chapter[] = [];
  const gap = Math.max(0.5, totalKm * MIN_CHAPTER_GAP);
  for (const r of sorted) {
    const c: Chapter = { id: r.id, km: r.km, ms: r.ms, kind: r.kind, title: r.title, detail: r.detail, level: r.level };
    const prev = out[out.length - 1];
    if (prev && c.km - prev.km < gap && c.kind !== 'end') {
      if ((KIND_WEIGHT[c.kind] ?? 1) > (KIND_WEIGHT[prev.kind] ?? 1) && prev.kind !== 'start') out[out.length - 1] = c;
      continue;
    }
    out.push(c);
  }
  return out;
}

/** The chapter you're in at `km`: the last one reached (the first before anything is reached). */
export function chapterIndexAt(list: readonly Pick<Chapter, 'km'>[], km: number): number {
  let i = 0;
  for (let k = 0; k < list.length; k++) if (list[k]!.km <= km + 1e-6) i = k;
  return i;
}

/** The sky at `km`, from the strip's samples (nearest sample). */
export function skyAt(sky: readonly { km: number; phase: SkyPhase }[], km: number): SkyPhase | null {
  if (!sky.length) return null;
  let best = sky[0]!;
  for (const s of sky) if (Math.abs(s.km - km) < Math.abs(best.km - km)) best = s;
  return best.phase;
}

/* ---------- Sound ---------- */

export interface RoadSound {
  speedKmh: number;
  rainMmH: number;
  gustKmh: number;
  night: boolean;
}

/**
 * What the road is like at `ms` on this evaluation: the speed between the checkpoints either side
 * (zero during the break), and the rain and gusts forecast at the checkpoint nearest by distance.
 */
export function roadSoundAt(e: Pick<Evaluation, 'readings' | 'pause'>, km: number, ms: number, night: boolean): RoadSound {
  const r = e.readings;
  if (!r.length) return { speedKmh: 0, rainMmH: 0, gustKmh: 0, night };
  const brk = e.pause ? r[e.pause.atIndex] : undefined;
  const onBreak = Boolean(brk && e.pause && ms >= brk.etaMs && ms < brk.etaMs + e.pause.durationS * 1000);
  let i = r.findIndex((x) => x.checkpoint.km > km);
  if (i < 0) i = r.length - 1;
  const bi = Math.max(1, i);
  const b = r[bi] ?? r[0]!;
  const a = r[bi - 1] ?? r[0]!;
  const leave = a.etaMs + (e.pause?.atIndex === bi - 1 ? e.pause.durationS * 1000 : 0);
  const hours = (b.etaMs - leave) / 3_600_000;
  const speedKmh = onBreak || hours <= 0 ? 0 : Math.min(140, (b.checkpoint.km - a.checkpoint.km) / hours);
  const near = Math.abs(a.checkpoint.km - km) <= Math.abs(b.checkpoint.km - km) ? a : b;
  const c = near.conditions;
  return { speedKmh, rainMmH: c?.rainMm ?? 0, gustKmh: c?.gustKmh ?? c?.windKmh ?? 0, night };
}
