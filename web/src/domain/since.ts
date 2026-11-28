/**
 * The plan remembers: what the answer was when you last looked, kept on this device, and one line on
 * what has changed since. Nothing is pushed anywhere, so the line only ever appears when you come
 * back, and it only speaks when something material moved: the best departure by an hour or more, the
 * worst level on the road, or the verdict.
 */
import { clockParts, type UnitSystem } from '../lib/format';
import { roadMark } from './answer';
import { levelWord, worstStretch, type VerdictTone } from './verdict';
import type { RiskLevel } from './modes';
import type { Evaluation, Plan } from './window';

export interface Snapshot {
  v: 1;
  /** When it was read, epoch ms. */
  savedMs: number;
  bestDepartMs: number;
  /** 0 when the best was to leave right away. */
  bestOffset: number;
  arriveMs: number;
  tone: VerdictTone;
  worst: RiskLevel;
  /** The worst condition in words ("heavy rain"); null when the worst is low. */
  worstFactor: string | null;
  /** Where it starts, km; null when the worst is low. */
  worstKm: number | null;
}

/**
 * A snapshot of the answer: the recommended departure (pass null for `evaluation` to read it from
 * the plan) and the tone of `verdictFor`.
 */
export function snapshotOf(plan: Pick<Plan, 'recommended' | 'evaluations'>, evaluation: Evaluation | null, tone: VerdictTone, nowMs: number): Snapshot {
  const best = evaluation ?? plan.evaluations[plan.recommended.journeyIndex]![plan.recommended.offset]!;
  const s = worstStretch(best);
  return {
    v: 1,
    savedMs: nowMs,
    bestDepartMs: best.departMs,
    bestOffset: best.offset,
    arriveMs: best.arriveMs,
    tone,
    worst: best.worst,
    worstFactor: s?.factor ?? null,
    worstKm: s ? s.first.checkpoint.km : null,
  };
}

/** The best departure has to move at least this much to be worth a mention. */
export const MATERIAL_MOVE_MS = 60 * 60_000;

const TONE_WORDS: Record<VerdictTone, string> = { go: 'go', care: 'go with care', wait: 'wait', hold: 'hold' };
const DAY_MS = 86_400_000;
const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

const midnight = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** "9:10 PM", "yesterday 9:10 PM", "Sat 9:10 PM", or "12 Nov" when it's been more than a week. */
export function lookedAt(ms: number, nowMs: number): string {
  const days = Math.round((midnight(nowMs) - midnight(ms)) / DAY_MS);
  const { time, day } = clockParts(ms, nowMs);
  if (days <= 0) return time;
  if (days === 1) return `yesterday ${time}`;
  return days < 7 ? `${day} ${time}` : dateFmt.format(ms);
}

/** "6:30 AM", "tomorrow 6:30 AM", "Sat 6:30 AM". */
function at(ms: number, nowMs: number): string {
  const { time, day } = clockParts(ms, nowMs);
  if (day === 'Today') return time;
  return day === 'Tomorrow' ? `tomorrow ${time}` : `${day} ${time}`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * "Since yesterday 9:10 PM: best departure moved 6:30 AM to 5:30 AM. Heavy rain dropped from high to
 * moderate." Null when nothing material changed. A best departure that has already gone by isn't
 * compared (of course it moved), and leaving now both times isn't a move.
 */
export function sinceLine(prev: Snapshot, now: Snapshot, units: UnitSystem, nowMs: number): string | null {
  const said: string[] = [];

  const bothNow = prev.bestOffset === 0 && now.bestOffset === 0;
  if (!bothNow && prev.bestDepartMs > nowMs && Math.abs(now.bestDepartMs - prev.bestDepartMs) >= MATERIAL_MOVE_MS) {
    said.push(`Best departure moved ${at(prev.bestDepartMs, nowMs)} to ${now.bestOffset === 0 ? 'now' : at(now.bestDepartMs, nowMs)}.`);
  }

  if (prev.worst !== now.worst) {
    const way = now.worst < prev.worst ? 'dropped' : 'rose';
    const levels = `from ${levelWord(prev.worst)} to ${levelWord(now.worst)}`;
    if (prev.worstFactor && prev.worstFactor === now.worstFactor) {
      said.push(`${cap(now.worstFactor)} ${way} ${levels}.`);
    } else if (now.worstFactor) {
      const where = now.worstKm !== null && now.worstKm >= 1 ? ` from ${roadMark(now.worstKm, units)}` : '';
      said.push(`The worst on the road ${way} ${levels}: ${now.worstFactor}${where}.`);
    } else {
      said.push(`The worst on the road ${way} ${levels}.`);
    }
  }

  if (prev.tone !== now.tone) said.push(`The verdict moved from ${TONE_WORDS[prev.tone]} to ${TONE_WORDS[now.tone]}.`);

  if (!said.length) return null;
  const [first, ...rest] = said;
  return [`Since ${lookedAt(prev.savedMs, nowMs)}: ${lower(first!)}`, ...rest].join(' ');
}

/** A stored snapshot that still has the expected shape (storage can hold anything). */
export function isSnapshot(v: unknown): v is Snapshot {
  if (!v || typeof v !== 'object') return false;
  const s = v as Record<string, unknown>;
  const num = (k: string) => typeof s[k] === 'number' && Number.isFinite(s[k]);
  return s.v === 1 && num('savedMs') && num('bestDepartMs') && num('bestOffset') && num('arriveMs') && num('worst')
    && typeof s.tone === 'string' && s.tone in TONE_WORDS;
}
