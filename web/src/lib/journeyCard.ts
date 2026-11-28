/**
 * The journey card: one picture of a planned trip to send to whoever is coming along or waiting at
 * the other end. Where from and to, when to leave and arrive, the road drawn in the colours of what
 * you'll meet, and a few moments on the way (a river, a border, sunrise), each at its hour.
 *
 * This file only decides what goes on the card; `paintCard` draws it. The card is painted in the sky
 * of the departure: a night start gets the night card. Everything on it describes the departure on
 * screen (`verdictAt`), so it can't print "Go" beside a moderate worst stretch it would meet.
 */
import { config } from '../config/env';
import { verdictAt } from '../domain/answer';
import { traitsLegend, type RoadTraits } from '../domain/fingerprint';
import { MODES, RISK_LEVELS, type ModeId, type RiskLevel } from '../domain/modes';
import type { Journey } from '../domain/journey';
import { lensLevel } from '../domain/lenses';
import { buildStory, type Border, type PlaceOnRoute, type StoryEvent } from '../domain/story';
import { sunPosition } from '../domain/sun';
import { FACTOR_LABEL, type Verdict, type VerdictTone } from '../domain/verdict';
import type { Evaluation, Plan } from '../domain/window';
import { clockHero, clockParts, distance, duration, type UnitSystem } from './format';

export interface CardStop {
  time: string;
  label: string;
  kind: StoryEvent['kind'];
}

export interface CardModel {
  from: string;
  to: string;
  via: string[];
  mode: ModeId;
  modeLabel: string;
  /** "Thu 20 Nov". */
  date: string;
  leave: string;
  arrive: string;
  /** The same times split for display: the figures large, "am"/"pm" small, as the app shows them. */
  leaveHero: { main: string; period: string };
  arriveHero: { main: string; period: string };
  /** "Tomorrow", "Sat"... when the arrival isn't on the departure's day. */
  arriveDay: string | null;
  trip: string;
  distance: string;
  tone: VerdictTone;
  toneLabel: string;
  worst: RiskLevel;
  worstLabel: string;
  /** What you'd meet along the way, as fractions of the trip. */
  ribbon: { from: number; to: number; level: RiskLevel | null }[];
  /**
   * The road, thinned to a few hundred points: where it is (`lat`, `lng`, for the map), fitted into a
   * unit box (`x` right, `y` down, shape kept, for when there's no map), and how far along (`t`).
   */
  route: { x: number; y: number; t: number; lat: number; lng: number }[];
  stops: CardStop[];
  night: boolean;
  /** The link to the live plan, shown on the card. */
  link: string;
  /** The live plan's address, on the public site, for sharing and copying. */
  url: string;
  /** The road's kolam, drawn large, with the plain-words legend it's drawn from. */
  kolam: { traits: RoadTraits; seed: string; legend: string } | null;
}

const TONE_LABEL: Record<VerdictTone, string> = { go: 'Go', care: 'Go with care', wait: 'Worth the wait', hold: 'Hold off' };

/** Which story moments make the card, best first. The worst weather comes before the scenery. */
const PRIORITY: Partial<Record<StoryEvent['kind'], number>> = { weather: 0, pass: 1, sunrise: 2, sunset: 2, border: 3, place: 4, summit: 5 };
const MAX_STOPS = 4;
const ROUTE_POINTS = 360;

const dateFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

function stopLabel(e: StoryEvent): string | null {
  switch (e.kind) {
    case 'weather':
      return `${RISK_LEVELS[e.level]} ${FACTOR_LABEL[e.factor]}`;
    case 'pass':
      return e.pass.name;
    case 'sunrise':
      return 'Sunrise on the road';
    case 'sunset':
      return 'Sunset on the road';
    case 'border':
      return `Into ${borderName(e.border)}`;
    case 'place':
      return e.place.title;
    case 'summit':
      return `Highest point, ${Math.round(e.elevationM).toLocaleString()} m`;
    default:
      return null;
  }
}

const borderName = (b: Border) => b.to;

/** The road, thinned to a few hundred points and fitted into a unit box (longitude scaled for latitude). */
export function fitRoute(j: Pick<Journey, 'path' | 'pathKm' | 'distanceKm'>): CardModel['route'] {
  const step = Math.max(1, Math.floor(j.path.length / ROUTE_POINTS));
  const idx = j.path.map((_, i) => i).filter((i) => i % step === 0 || i === j.path.length - 1);
  const midLat = (j.path[0]![0] + j.path[j.path.length - 1]![0]) / 2;
  const k = Math.cos((midLat * Math.PI) / 180);
  const xs = idx.map((i) => j.path[i]![1] * k);
  const ys = idx.map((i) => -j.path[i]![0]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const span = Math.max(x1 - x0, y1 - y0) || 1;
  const total = j.distanceKm || 1;
  return idx.map((i, n) => ({
    x: (xs[n]! - x0) / span,
    y: (ys[n]! - y0) / span,
    t: (j.pathKm[i] ?? 0) / total,
    lat: j.path[i]![0],
    lng: j.path[i]![1],
  }));
}

export function cardModel(input: {
  plan: Plan;
  evaluation: Evaluation;
  /**
   * Ignored, kept so older callers still type-check: the card reads the verdict for the selected
   * departure itself, so tone and worst stretch always agree.
   */
  verdict?: Verdict;
  trip: { from: { name: string }; to: { name: string }; via?: { name: string }[]; mode: ModeId };
  places: PlaceOnRoute[];
  borders: Border[];
  units: UnitSystem;
  link: string;
  /** The live plan on the public site; the site's home when absent. */
  url?: string;
  /** The road's traits and its kolam seed (`tripKey`); no kolam is drawn without them. */
  traits?: RoadTraits | null;
  seed?: string;
}): CardModel {
  const { plan, evaluation: e, trip, units } = input;
  const verdict = verdictAt(plan, e, units);
  const j = plan.journeys[e.journeyIndex]!;
  const total = j.distanceKm || 1;
  const leave = clockParts(e.departMs, e.departMs);
  const arrive = clockParts(e.arriveMs, e.departMs);

  // Each checkpoint stands for the road half-way to its neighbours: laid end to end, they cover it.
  let run = 0;
  const ribbon = e.readings.map((r) => {
    const from = run / total;
    run += r.checkpoint.spanKm;
    return { from, to: Math.min(1, run / total), level: lensLevel(r.assessment, 'all') };
  });

  const events = buildStory(j, e, input.places, input.borders);
  const stops = events
    .filter((ev) => PRIORITY[ev.kind] !== undefined)
    .map((ev) => ({ ev, label: stopLabel(ev) }))
    .filter((s): s is { ev: StoryEvent; label: string } => Boolean(s.label))
    .sort((a, b) => PRIORITY[a.ev.kind]! - PRIORITY[b.ev.kind]! || a.ev.km - b.ev.km)
    .slice(0, MAX_STOPS)
    .sort((a, b) => a.ev.km - b.ev.km)
    .map(({ ev, label }) => ({ time: clockParts(ev.ms, e.departMs).time, label, kind: ev.kind }));

  const start = j.path[0]!;
  const route = fitRoute(j);
  return {
    from: trip.from.name,
    to: trip.to.name,
    via: (trip.via ?? []).map((v) => v.name),
    mode: trip.mode,
    modeLabel: MODES[trip.mode].label,
    date: dateFmt.format(e.departMs),
    leave: leave.time,
    arrive: arrive.time,
    leaveHero: clockHero(e.departMs),
    arriveHero: clockHero(e.arriveMs),
    arriveDay: arrive.day === 'Today' ? null : arrive.day,
    trip: duration(j.totalS),
    distance: distance(j.distanceKm, units),
    tone: verdict.tone,
    toneLabel: TONE_LABEL[verdict.tone],
    worst: e.worst,
    worstLabel: RISK_LEVELS[e.worst],
    ribbon,
    route,
    stops,
    night: sunPosition(e.departMs, start[0], start[1]).altitudeDeg < -6,
    link: input.link,
    url: input.url ?? config.appUrl,
    kolam: input.traits ? { traits: input.traits, seed: input.seed ?? `${trip.from.name}|${trip.to.name}`, legend: traitsLegend(input.traits, units) } : null,
  };
}
