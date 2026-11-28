/**
 * A road's traits, for its kolam and the plain-words legend under it: "285 km · 2 ghats · 610 m
 * climb · 1 river · best Nov to Feb". Every trait is computed from the plan or from data that has
 * loaded; one that hasn't loaded (rivers, borders, season, stops) is null and simply not drawn.
 */
import { distance, type UnitSystem } from '../lib/format';
import type { Checkpoint, Journey } from './journey';
import { MONTHS, monthRuns, type SeasonOutlook } from './season';
import { sunPosition } from './sun';
import type { Evaluation, Reading } from './window';

export interface RoadTraits {
  km: number;
  /** Total height gained, m. Null without elevations. */
  climbM: number | null;
  /** Ghat sections (see `ghatsOf`). Null without elevations. */
  ghats: number | null;
  /** Rivers crossed; null until they load. */
  rivers: number | null;
  /** State or country borders crossed; null until they load. */
  borders: number | null;
  /** Seasonal mountain passes crossed. */
  passes: number;
  /** Share of the road (by km) driven after dark at the departure read, 0 to 1. Null without one. */
  nightShare: number | null;
  /** The longest stretch with nothing open, km; null until stops load. */
  supplyGapKm: number | null;
  /** "Nov to Feb"; null until the season loads, or when no month stands out. */
  bestMonths: string | null;
}

export interface TraitExtras {
  /** The departure the night share is read for (normally the recommended one). */
  evaluation?: Pick<Evaluation, 'readings'>;
  rivers?: number | null;
  borders?: number | null;
  bestMonths?: string | null;
  supplyGapKm?: number | null;
}

/** A ghat climbs or drops at least this much... */
export const GHAT_MIN_RISE_M = 300;
/** ...within this much road (or one checkpoint gap, where checkpoints sit further apart). */
export const GHAT_WINDOW_KM = 15;
/** A climb carries on through dips smaller than this, m. */
const REVERSAL_M = 40;

export interface Ghat {
  fromKm: number;
  toKm: number;
  /** Height gained (positive) or lost (negative) across the whole climb or descent, m. */
  riseM: number;
}

function elevations(cps: readonly Checkpoint[]): number[] | null {
  if (cps.length < 2 || cps.some((c) => c.elevationM === undefined)) return null;
  return cps.map((c) => c.elevationM!);
}

/** Total height gained along the road, m; null until elevations load. */
export function climbOf(cps: readonly Checkpoint[]): number | null {
  const h = elevations(cps);
  if (!h) return null;
  let up = 0;
  for (let i = 1; i < h.length; i++) up += Math.max(0, h[i]! - h[i - 1]!);
  return up;
}

/** Turning points of the profile, ignoring wiggles under `REVERSAL_M`. */
function pivots(h: number[]): number[] {
  const out = [0];
  let dir = 0;
  let ext = 0;
  for (let i = 1; i < h.length; i++) {
    if (dir === 0) {
      if (Math.abs(h[i]! - h[0]!) >= REVERSAL_M) {
        dir = Math.sign(h[i]! - h[0]!);
        ext = i;
      }
    } else if ((h[i]! - h[ext]!) * dir >= 0) {
      ext = i;
    } else if ((h[ext]! - h[i]!) * dir >= REVERSAL_M) {
      out.push(ext);
      dir = -dir;
      ext = i;
    }
  }
  if (dir !== 0) out.push(ext);
  return out;
}

/**
 * Ghat sections: each unbroken climb or descent (dips under 40 m don't break it) that somewhere
 * gains or loses `GHAT_MIN_RISE_M` within `GHAT_WINDOW_KM` of road. A long gentle rise across a
 * plateau isn't a ghat; the Bhor ghat's 500 m in about 14 km is. Checkpoints on long trips can sit
 * 25 km apart, so the window is never shorter than the gap between them. Null until elevations load.
 */
export function ghatsOf(cps: readonly Checkpoint[]): Ghat[] | null {
  const h = elevations(cps);
  if (!h) return null;
  let spacing = 0;
  for (let i = 1; i < cps.length; i++) spacing = Math.max(spacing, cps[i]!.km - cps[i - 1]!.km);
  const window = Math.max(GHAT_WINDOW_KM, spacing);
  const p = pivots(h);
  const out: Ghat[] = [];
  for (let k = 1; k < p.length; k++) {
    const a = p[k - 1]!;
    const b = p[k]!;
    const dir = Math.sign(h[b]! - h[a]!);
    let steep = false;
    for (let i = a; i < b && !steep; i++) {
      for (let j = i + 1; j <= b && cps[j]!.km - cps[i]!.km <= window + 1e-9; j++) {
        if ((h[j]! - h[i]!) * dir >= GHAT_MIN_RISE_M) {
          steep = true;
          break;
        }
      }
    }
    if (steep) out.push({ fromKm: cps[a]!.km, toKm: cps[b]!.km, riseM: h[b]! - h[a]! });
  }
  return out;
}

/** Below this altitude the sun has set (upper limb on the horizon, refraction included). */
const SUNSET_ALT = -0.833;

/** Share of the road, by km, that this departure drives with the sun down. */
export function nightShareOf(readings: readonly Pick<Reading, 'checkpoint' | 'etaMs'>[]): number | null {
  let night = 0;
  let total = 0;
  for (const r of readings) {
    total += r.checkpoint.spanKm;
    if (sunPosition(r.etaMs, r.checkpoint.lat, r.checkpoint.lng).altitudeDeg < SUNSET_ALT) night += r.checkpoint.spanKm;
  }
  return total > 0 ? night / total : null;
}

export function roadTraits(journey: Pick<Journey, 'distanceKm' | 'checkpoints' | 'passes'>, extras: TraitExtras = {}): RoadTraits {
  return {
    km: journey.distanceKm,
    climbM: climbOf(journey.checkpoints),
    ghats: ghatsOf(journey.checkpoints)?.length ?? null,
    rivers: extras.rivers ?? null,
    borders: extras.borders ?? null,
    passes: journey.passes.length,
    nightShare: extras.evaluation ? nightShareOf(extras.evaluation.readings) : null,
    supplyGapKm: extras.supplyGapKm ?? null,
    bestMonths: extras.bestMonths ?? null,
  };
}

const short = (m: number) => MONTHS[m]!.slice(0, 3);

/**
 * The calmest stretch of months, "Nov to Feb" (or "Mar", "Mar and Apr"). Null when every month is
 * the same, or no month could be read.
 */
export function bestMonthsText(o: Pick<SeasonOutlook, 'best' | 'months'>): string | null {
  const known = o.months.filter((m) => m.level !== null).length;
  if (!o.best.length || o.best.length >= known) return null;
  const run = monthRuns(o.best).find((r) => r.includes(o.best[0]!))!;
  const first = short(run[0]!);
  const last = short(run[run.length - 1]!);
  if (run.length === 1) return first;
  return run.length === 2 ? `${first} and ${last}` : `${first} to ${last}`;
}

const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
/** A stretch with nothing open only makes the legend when it's long enough to plan around, km. */
export const LEGEND_GAP_KM = 60;

/** "285 km · 2 ghats · 610 m climb · 1 river · best Nov to Feb". Unknown or zero traits are left out. */
export function traitsLegend(t: RoadTraits, units: UnitSystem): string {
  const parts = [distance(t.km, units, 0)];
  if (t.ghats) parts.push(plural(t.ghats, 'ghat'));
  if (t.climbM !== null && t.climbM >= 50) {
    const v = units === 'imperial' ? t.climbM * 3.28084 : t.climbM;
    parts.push(`${(Math.round(v / 10) * 10).toLocaleString()} ${units === 'imperial' ? 'ft' : 'm'} climb`);
  }
  if (t.passes) parts.push(plural(t.passes, 'pass', 'passes'));
  if (t.rivers) parts.push(plural(t.rivers, 'river'));
  if (t.borders) parts.push(plural(t.borders, 'border'));
  if (t.supplyGapKm !== null && t.supplyGapKm >= LEGEND_GAP_KM) parts.push(`${distance(t.supplyGapKm, units, 0)} without a stop`);
  if (t.bestMonths) parts.push(`best ${t.bestMonths}`);
  return parts.join(' · ');
}
