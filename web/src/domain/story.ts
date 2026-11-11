/**
 * "Along the way": the journey told as what you'll pass and when. Places come from Wikipedia,
 * borders from OpenStreetMap; sunrise, sunset, the highest point and weather turns come from the plan.
 * Every time is read for the selected departure, so the story re-times itself as you drag the window.
 */
import type { Region } from '../api/regions';
import type { WikiPlace } from '../api/wiki';
import type { Journey } from './journey';
import type { RiskLevel } from './modes';
import type { Factor } from './risk';
import { PASS_BY_ID, passStatus, type MountainPass, type PassStatus } from './passes';
import { sunEventBetween } from './sun';
import type { Gap, Supply } from './supply';
import type { Evaluation } from './window';

export type PlaceKind = 'water' | 'heritage' | 'nature' | 'town' | 'other';

export interface PlaceOnRoute extends WikiPlace {
  kind: PlaceKind;
  /** Distance along the route of the nearest point, km. */
  km: number;
  /** How far off the road it lies, km. */
  offKm: number;
}

const KINDS: [PlaceKind, RegExp][] = [
  ['water', /\b(river|lake|reservoir|dam|waterfalls?|falls|backwaters?|lagoon|estuary|creek|canal|tank|bay)\b/i],
  ['heritage', /\b(temples?|fort|fortress|palace|church|mosque|dargah|monument|ruins|archaeological|heritage|mausoleum|tomb|stupa|caves?|gurudwara|basilica|cathedral|museum|memorial|stepwell|monastery|shrine)\b/i],
  ['nature', /\b(national park|sanctuary|reserve|forest|hills?|mountain|peak|pass|valley|beach|island|ghats?|plateau|wetland|biosphere|gorge|canyon)\b/i],
  ['town', /\b(city|town|municipality|capital|headquarters|metropolis)\b/i],
];
/** Things a traveller doesn't look out of the window for. Water, heritage and nature win over these. */
const DULL = /\b(railway|metro|bus (station|stand)|school|college|university|hospital|constituency|company|airport|ward|neighbourhood|neighborhood|locality|suburb|village|census town|panchayat|road|highway|street|expressway|building|stadium|film|election|bank|mall|hotel|software|business park|industrial)\b/i;

/** A description that says outright what it is, when that's infrastructure ("Road in Navi Mumbai"). */
const DULL_TYPE = /^(road|street|highway|expressway|flyover|junction|railway|metro|bus|school|college|university|hospital|neighbou?rhood|suburb|locality|village|company|building|ward)\b/i;

export function classify(p: Pick<WikiPlace, 'title' | 'description'>): PlaceKind | null {
  if (DULL_TYPE.test(p.description.trim())) return null;
  const text = `${p.title} ${p.description}`;
  const kind = KINDS.find(([, re]) => re.test(text))?.[0] ?? 'other';
  if ((kind === 'town' || kind === 'other') && DULL.test(text)) return null;
  return kind;
}

const KIND_SCORE: Record<PlaceKind, number> = { water: 3, heritage: 3, nature: 3, town: 2, other: 1 };
/** How far off the road each kind is still worth a mention, km. */
const KIND_REACH: Record<PlaceKind, number> = { water: 5, heritage: 6, nature: 8, town: 3, other: 2 };

function metresApprox(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const x = (bLng - aLng) * Math.cos(((aLat + bLat) / 2) * (Math.PI / 180));
  return Math.hypot(x, bLat - aLat) * 111_195;
}

/** The point at `km` along a journey's path. */
export function pointAtKm(j: Pick<Journey, 'path' | 'pathKm'>, km: number): { lat: number; lng: number } {
  let lo = 0;
  let hi = j.pathKm.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (j.pathKm[mid]! < km) lo = mid + 1;
    else hi = mid;
  }
  const [lat, lng] = j.path[lo]!;
  return { lat, lng };
}

/** Pin each article to the nearest point on the road, keep the ones worth a look, spread along the trip. */
export function pickPlaces(raw: WikiPlace[], j: Pick<Journey, 'path' | 'pathKm' | 'distanceKm'>, max = 9): PlaceOnRoute[] {
  const seen = new Set<number>();
  const step = Math.max(1, Math.floor(j.path.length / 1500));
  const scored: { p: PlaceOnRoute; score: number }[] = [];
  for (const w of raw) {
    if (seen.has(w.pageId)) continue;
    seen.add(w.pageId);
    const kind = classify(w);
    if (!kind) continue;
    if (kind === 'other' && !w.thumbnail) continue;
    let best = Infinity;
    let at = 0;
    for (let i = 0; i < j.path.length; i += step) {
      const d = metresApprox(w.lat, w.lng, j.path[i]![0], j.path[i]![1]);
      if (d < best) {
        best = d;
        at = i;
      }
    }
    const offKm = best / 1000;
    const km = j.pathKm[at]!;
    if (offKm > KIND_REACH[kind]) continue;
    // The trip's own ends are already the first and last lines of the story: skip the city sights
    // there (a river or hill at the edge of town still counts).
    const edge = Math.max(2, j.distanceKm * 0.03);
    if (kind !== 'water' && kind !== 'nature' && (km < edge || km > j.distanceKm - edge)) continue;
    scored.push({ p: { ...w, kind, km, offKm }, score: KIND_SCORE[kind] + (w.thumbnail ? 0.6 : 0) - offKm / 4 });
  }
  // One highlight per stretch first, so a long trip isn't all one city.
  const buckets = Math.max(3, Math.min(max, Math.round(j.distanceKm / 30)));
  const bestPer = new Map<number, { p: PlaceOnRoute; score: number }>();
  for (const s of scored) {
    const b = Math.min(buckets - 1, Math.floor((s.p.km / Math.max(j.distanceKm, 0.001)) * buckets));
    const cur = bestPer.get(b);
    if (!cur || s.score > cur.score) bestPer.set(b, s);
  }
  const chosen = [...bestPer.values()];
  const rest = scored.filter((s) => !chosen.includes(s)).sort((a, b) => b.score - a.score);
  for (const s of rest) {
    if (chosen.length >= max) break;
    if (s.score >= 3) chosen.push(s);
  }
  return chosen
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((s) => s.p)
    .sort((a, b) => a.km - b.km);
}

export interface Border {
  km: number;
  from: string;
  to: string;
  /** Crossing into another country, not just another state. */
  international: boolean;
}

/** State and country changes between consecutive samples, placed half-way between them. */
export function bordersFrom(samples: { km: number; region: Region | null }[]): Border[] {
  const known = samples.filter((s): s is { km: number; region: Region } => s.region !== null).sort((a, b) => a.km - b.km);
  const out: Border[] = [];
  for (let i = 1; i < known.length; i++) {
    const a = known[i - 1]!;
    const b = known[i]!;
    const international = a.region.country !== b.region.country;
    if (!international && (a.region.state === b.region.state || !b.region.state)) continue;
    out.push({
      km: (a.km + b.km) / 2,
      from: international ? a.region.country : a.region.state,
      to: international ? b.region.country : b.region.state,
      international,
    });
  }
  return out;
}

export type StoryEvent = { km: number; ms: number } & (
  | { kind: 'depart' | 'arrive' }
  | { kind: 'border'; border: Border }
  | { kind: 'sunrise' | 'sunset' }
  | { kind: 'place'; place: PlaceOnRoute }
  | { kind: 'summit'; elevationM: number }
  | { kind: 'weather'; factor: Factor; level: RiskLevel }
  | { kind: 'supply'; key: Supply['key']; gap: Gap; rangeKm?: number | null }
  | { kind: 'pass'; pass: MountainPass; status: PassStatus }
);

/** Seconds after departure that the traveller reaches `km`, from the timed checkpoints. */
export function elapsedAtKm(j: Pick<Journey, 'checkpoints'>, km: number): number {
  const cps = j.checkpoints;
  if (km <= cps[0]!.km) return cps[0]!.elapsedS;
  for (let i = 1; i < cps.length; i++) {
    const a = cps[i - 1]!;
    const b = cps[i]!;
    if (km <= b.km) return a.elapsedS + ((km - a.km) / Math.max(b.km - a.km, 1e-9)) * (b.elapsedS - a.elapsedS);
  }
  return cps[cps.length - 1]!.elapsedS;
}

/** Most weather turns worth narrating; the ledger and chart carry the rest. */
const MAX_WEATHER = 3;

export function buildStory(
  j: Journey,
  e: Evaluation,
  places: PlaceOnRoute[],
  borders: Border[],
  /** A long stretch with nothing open: told where it starts ("last open fuel for 84 km"). */
  supplyGap: { key: Supply['key']; gap: Gap; rangeKm?: number | null } | null = null,
): StoryEvent[] {
  const at = (km: number) => e.departMs + elapsedAtKm(j, km) * 1000;
  const events: StoryEvent[] = [{ kind: 'depart', km: 0, ms: e.departMs }];
  if (supplyGap) {
    const km = supplyGap.gap.fromKm;
    events.push({ kind: 'supply', km, ms: at(km), ...supplyGap });
  }

  for (const b of borders) events.push({ kind: 'border', km: b.km, ms: at(b.km), border: b });
  for (const p of j.passes) {
    const pass = PASS_BY_ID[p.id]!;
    const ms = at(p.km);
    events.push({ kind: 'pass', km: p.km, ms, pass, status: passStatus(pass, ms) });
  }
  for (const p of places) events.push({ kind: 'place', km: p.km, ms: at(p.km), place: p });

  for (let i = 1; i < e.readings.length; i++) {
    const a = e.readings[i - 1]!;
    const b = e.readings[i]!;
    const sun = sunEventBetween(
      { lat: a.checkpoint.lat, lng: a.checkpoint.lng, ms: a.etaMs },
      { lat: b.checkpoint.lat, lng: b.checkpoint.lng, ms: b.etaMs },
    );
    if (sun) events.push({ kind: sun.kind, km: a.checkpoint.km + sun.t * (b.checkpoint.km - a.checkpoint.km), ms: sun.ms });
  }

  const elevations = j.checkpoints.map((c) => c.elevationM).filter((v): v is number => v !== undefined);
  if (elevations.length === j.checkpoints.length) {
    const top = j.checkpoints.reduce((m, c) => (c.elevationM! > m.elevationM! ? c : m));
    const nearPass = j.passes.some((p) => Math.abs(p.km - top.km) < 8);
    if (!nearPass && top.elevationM! - Math.min(...elevations) >= 250 && top.km > 0.5 && top.km < j.distanceKm - 0.5) {
      events.push({ kind: 'summit', km: top.km, ms: at(top.km), elevationM: top.elevationM! });
    }
  }

  // Where conditions turn High or worse: the start of each such stretch.
  let weather = 0;
  let prev = 0;
  for (const r of e.readings) {
    const level = r.assessment?.level ?? 0;
    const factor = r.assessment?.factor;
    // Darkness has sunset; a shut pass has its own line.
    if (level >= 2 && prev < 2 && factor && factor !== 'dark' && factor !== 'closure' && weather < MAX_WEATHER) {
      events.push({ kind: 'weather', km: r.checkpoint.km, ms: r.etaMs, factor, level: level as RiskLevel });
      weather++;
    }
    prev = level;
  }

  events.push({ kind: 'arrive', km: j.distanceKm, ms: e.arriveMs });
  return events.sort((a, b) => a.km - b.km || a.ms - b.ms);
}
