import {
  ArrowLineUpIcon,
  BankIcon,
  CloudFogIcon,
  CloudLightningIcon,
  CloudRainIcon,
  CoffeeIcon,
  FactoryIcon,
  FlagIcon,
  GasPumpIcon,
  MapPinIcon,
  MoonStarsIcon,
  MountainsIcon,
  PauseIcon,
  PlayIcon,
  SignpostIcon,
  SnowflakeIcon,
  SunHorizonIcon,
  ThermometerColdIcon,
  ThermometerHotIcon,
  TreeIcon,
  WavesIcon,
  WindIcon,
  WarningIcon,
  type Icon,
} from '@phosphor-icons/react';
import { motion } from 'motion/react';
import { createElement, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { PlacePhoto } from '../../api/photos';
import { roadMark } from '../../domain/answer';
import type { Journey } from '../../domain/journey';
import { LENSES, type Lens } from '../../domain/lenses';
import { RISK_LEVELS, type RiskLevel } from '../../domain/modes';
import type { PauseAdvice } from '../../domain/pause';
import type { Factor } from '../../domain/risk';
import type { CrossingReading } from '../../domain/rivers';
import type { Border, PlaceOnRoute } from '../../domain/story';
import { breakLabel, buildStrip, kmAtY, stripLayout, yAtKm, type StripLayout, type StripModel, type StripRow } from '../../domain/strip';
import type { Supply } from '../../domain/supply';
import type { Evaluation, Plan } from '../../domain/window';
import { clockParts, type UnitSystem } from '../../lib/format';
import { SPRING } from '../../lib/motion';
import { riskVar } from '../../lib/riskStyle';
import { sfx } from '../../sound';
import { MiniAuto } from '../brand/MiniAuto';
import type { MapFocus } from '../map/RouteMap';
import { QUIET } from '../trip/buttons';
import { lensSummary, lensWorst } from './lensSummary';
import { RollingText } from './RollingText';
import { RAIN_HATCH_MM, skyColor } from './stripPaint';

export interface RoadStripProps {
  plan: Plan;
  /** The departure shown; with a break on, the paused evaluation. */
  evaluation: Evaluation;
  journey: Journey;
  from: string;
  to: string;
  /** Overrides "Arrive in <to>" when the road doesn't get there. */
  endTitle?: string;
  units: UnitSystem;
  places: PlaceOnRoute[];
  borders: Border[];
  /** Places and borders are still being looked up (and how long it's been). */
  storyLoading: boolean;
  supply: Supply | null;
  rivers: CrossingReading[];
  pause: PauseAdvice | null;
  /** Photos of the story's places, keyed by page id. */
  photos: ReadonlyMap<string, PlacePhoto>;
  lens: Lens;
  onLens: (lens: Lens) => void;
  onFocus: (at: MapFocus | null) => void;
  playheadKm: number | null;
  onReadingKm: (km: number | null) => void;
  onPreview: () => void;
  previewing: boolean;
}

/* Geometry, px. */
const CLOCK_W = 62;
const SKY_X = 0;
const SKY_W = 8;
const PROFILE_X = 12;
const PROFILE_W = 28;
const COND_X = 44;
const COND_W = 8;
const COLS_W = 54;
const RAIL_X = 12;
const PAD_TOP = 30;
const PAD_BOTTOM = 52;
/** A row is at most a one-line title and two lines of detail: rows never sit closer than this. */
const ROW_GAP = 62;
/** Where the reading line sits, as a share of whatever scrolls. */
const READING_LINE = 0.35;

const LENS_LABEL: Record<Lens, string> = { all: 'All', sky: 'Sky', air: 'Air', light: 'Light', heat: 'Heat', land: 'Land' };

const FACTOR_ICON: Partial<Record<Factor, Icon>> = {
  rain: CloudRainIcon,
  thunder: CloudLightningIcon,
  snow: SnowflakeIcon,
  wind: WindIcon,
  visibility: CloudFogIcon,
  heat: ThermometerHotIcon,
  cold: ThermometerColdIcon,
  air: FactoryIcon,
  ghat: MountainsIcon,
};

function iconFor(r: StripRow): Icon {
  switch (r.kind) {
    case 'place':
      return r.place?.kind === 'nature' ? TreeIcon : r.place?.kind === 'water' ? WavesIcon : r.place?.kind === 'heritage' ? BankIcon : MapPinIcon;
    case 'border':
      return FlagIcon;
    case 'river':
      return WavesIcon;
    case 'pass':
      return MountainsIcon;
    case 'summit':
      return ArrowLineUpIcon;
    case 'sunrise':
      return SunHorizonIcon;
    case 'sunset':
      return MoonStarsIcon;
    case 'weather':
      return (r.factor && FACTOR_ICON[r.factor]) || WarningIcon;
    case 'fuel':
      return GasPumpIcon;
    case 'gap':
      return r.level ? WarningIcon : GasPumpIcon;
    case 'break':
      return CoffeeIcon;
    default:
      return SignpostIcon;
  }
}

/** The level a row's marker is tinted by, if any: weather, a shut pass, a rising river, a gap past range. */
function rowLevel(r: StripRow): RiskLevel | null {
  if (r.level !== undefined && r.level !== null) return r.level;
  if (r.kind === 'river' && r.riverStatus === 'rising') return 2;
  return null;
}

/** The pixel scale: short trips get room, long ones lean on the compressed breaks. */
const pxPerKm = (km: number) => Math.max(0.5, Math.min(5, 700 / Math.max(1, km)));

/** The element whose scrolling moves the strip: the desktop panel, or the window on phones. */
function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight + 1) return p;
  }
  return null;
}

/**
 * The strip map, "the road as you'll drive it": the road read top (leave) to bottom (arrive), with
 * the clock you reach each row at, the sky at that hour and place, the land's height, the selected
 * lens's conditions, and what happens along the way. Rows are spaced by distance with a minimum gap,
 * and long empty stretches fold into a labelled break. Scrolling it reports the km under its reading
 * line, so the map's auto follows the story.
 */
export function RoadStrip(p: Readonly<RoadStripProps>) {
  const uid = useId().replace(/:/g, '');
  const { plan, evaluation: e, units } = p;
  const model = useMemo(() => {
    const m = buildStrip({
      plan,
      evaluation: e,
      journey: p.journey,
      from: p.from,
      to: p.to,
      units,
      places: p.places,
      borders: p.borders,
      supply: p.supply,
      rivers: p.rivers,
      pause: p.pause,
    });
    // A change of road number in the last stretch ("Onto NH 60, 0 km to Pune") says nothing.
    return { ...m, rows: m.rows.filter((r) => r.kind !== 'milestone' || m.totalKm - r.km >= 2) };
  }, [plan, e, p.journey, p.from, p.to, units, p.places, p.borders, p.supply, p.rivers, p.pause]);
  const layout = useMemo(() => stripLayout(model, { pxPerKmMin: pxPerKm(model.totalKm), minRowGapPx: ROW_GAP, maxEmptyPx: 150 }), [model]);
  const rows = useMemo(() => new Map(model.rows.map((r) => [r.id, r])), [model]);
  const height = PAD_TOP + layout.height + PAD_BOTTOM;
  const Y = (km: number) => PAD_TOP + yAtKm(layout, km);

  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  useReadingLine(frame, layout, p.onReadingKm, p.previewing, p.playheadKm);

  const [active, setActive] = useState<string | null>(null);
  const near = p.playheadKm === null ? null : nearestRow(layout, p.playheadKm);
  const worst = useMemo(() => Object.fromEntries(LENSES.map((l) => [l.id, lensWorst(e, l.id)])) as Record<Lens, RiskLevel | null>, [e]);

  return (
    <section aria-labelledby={`${uid}-title`}>
      <div className="flex items-end justify-between gap-3">
        <h2 id={`${uid}-title`} className="title plan-title text-ink">
          The road <em>as you’ll drive it</em>
        </h2>
        <button
          type="button"
          aria-pressed={p.previewing}
          onClick={() => {
            sfx.tap();
            p.onPreview();
          }}
          className={`${QUIET} shrink-0 ${p.previewing ? 'bg-ink text-bg shadow-none hover:text-bg' : ''}`}
        >
          {p.previewing ? <PauseIcon size={13} weight="fill" aria-hidden /> : <PlayIcon size={13} weight="fill" aria-hidden />}
          {p.previewing ? 'Previewing' : 'Preview the drive'}
        </button>
      </div>

      <div role="group" aria-label="Colour the road and the map by" className="rail -mx-1 mt-3 flex gap-1 overflow-x-auto px-1 py-0.5">
        {LENSES.map((l) => {
          const on = l.id === p.lens;
          return (
            <button
              key={l.id}
              type="button"
              aria-pressed={on}
              onClick={() => {
                sfx.tap();
                p.onLens(l.id);
              }}
              className={`press relative inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium ${
                on ? 'text-bg' : 'text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:text-ink'
              }`}
            >
              {on && <motion.span layoutId={`${uid}-lens`} className="absolute inset-0 rounded-full bg-ink" transition={SPRING.snap} aria-hidden />}
              <span className="relative size-2 rounded-full" style={{ background: worst[l.id] === null ? 'var(--risk-x)' : riskVar(worst[l.id]!) }} aria-hidden />
              <span className="relative">{LENS_LABEL[l.id]}</span>
              <span className="sr-only">, {worst[l.id] === null ? 'no forecast' : `worst ${RISK_LEVELS[worst[l.id]!].toLowerCase()}`}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-[13px] leading-snug text-ink-2">
        <span className="font-medium text-ink">{LENS_LABEL[p.lens]}:</span> {lensSummary(p.lens, plan, e, units)}
      </p>
      <Legend uid={uid} lens={p.lens} />
      {p.storyLoading && <SlowNote />}

      <div ref={frame} className="relative mt-4 select-none" style={{ height }}>
        {/* Columns: sky, profile, condition. Painted, not read: the rows below carry the words. */}
        <svg className="absolute top-0" style={{ left: CLOCK_W }} width={COLS_W} height={height} aria-hidden>
          <Defs uid={uid} model={model} layout={layout} />
          <rect x={SKY_X} y={PAD_TOP} width={SKY_W} height={layout.height} rx={SKY_W / 2} fill={`url(#${uid}-sky)`} />
          <RainHatch uid={uid} model={model} Y={Y} />
          <Profile model={model} Y={Y} />
          <Conditions uid={uid} model={model} lens={p.lens} Y={Y} />
          {layout.breaks.map((b) => (
            <g key={b.fromKm} transform={`translate(0 ${PAD_TOP + (b.y0 + b.y1) / 2})`}>
              <rect x={-2} y={-5} width={COLS_W + 4} height={10} fill="var(--panel)" />
              <path d={`M-2 -2 L${COLS_W + 2} -6 M-2 6 L${COLS_W + 2} 2`} stroke="var(--line)" strokeWidth={1} />
            </g>
          ))}
        </svg>

        {/* The rail the events hang on, a dotted pulli line. */}
        <div
          className="absolute border-l-2 border-dotted border-line"
          style={{ left: CLOCK_W + COLS_W + RAIL_X - 1, top: PAD_TOP, height: layout.height }}
          aria-hidden
        />
        {layout.breaks.map((b) => (
          <p
            key={b.fromKm}
            className="absolute flex items-center font-mono text-[13px] text-ink-3"
            style={{ left: CLOCK_W + COLS_W + RAIL_X - 6, top: PAD_TOP + (b.y0 + b.y1) / 2 - 10, height: 20 }}
          >
            <span className="bg-panel px-1 py-0.5">{breakLabel(b, units)}</span>
          </p>
        ))}

        {p.playheadKm !== null && <Playhead y={Y(p.playheadKm)} />}

        <ol aria-label="Along the road, in order" className="absolute inset-0">
          {layout.rows.map((lr, i) => {
            const row = rows.get(lr.id)!;
            const prev = i > 0 ? rows.get(layout.rows[i - 1]!.id)! : null;
            return (
              <Row
                key={row.id}
                row={row}
                y={PAD_TOP + lr.y}
                prevMs={prev?.ms ?? null}
                nowMs={plan.createdMs}
                units={units}
                title={row.kind === 'end' && p.endTitle ? p.endTitle : row.title}
                photo={row.place ? p.photos.get(String(row.place.pageId)) ?? null : null}
                highlighted={near === row.id || active === row.id}
                width={width}
                onActive={(on) => setActive(on ? row.id : null)}
                onFocus={p.onFocus}
              />
            );
          })}
        </ol>
      </div>
    </section>
  );
}

function nearestRow(layout: StripLayout, km: number): string | null {
  let best: { id: string; d: number } | null = null;
  for (const r of layout.rows) {
    const d = Math.abs(r.km - km);
    if (!best || d < best.d) best = { id: r.id, d };
  }
  return best?.id ?? null;
}

/**
 * While the strip is in view, report the km under the reading line (rAF-throttled), and null once
 * it leaves. During a preview the strip follows the playhead instead (when it has its own scroller;
 * on phones the map has to stay visible, so the page isn't moved).
 */
function useReadingLine(
  frame: RefObject<HTMLDivElement | null>,
  layout: StripLayout,
  onReadingKm: (km: number | null) => void,
  previewing: boolean,
  playheadKm: number | null,
) {
  const latest = useRef({ layout, onReadingKm, previewing });
  useEffect(() => {
    latest.current = { layout, onReadingKm, previewing };
  });

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const scroller = scrollParent(el);
    const target: HTMLElement | Window = scroller ?? window;
    let raf = 0;
    let last: number | null | undefined;
    const read = () => {
      raf = 0;
      const { layout: l, onReadingKm: report, previewing: busy } = latest.current;
      if (busy) return;
      const top = scroller ? scroller.getBoundingClientRect().top : 0;
      const h = scroller ? scroller.clientHeight : window.innerHeight;
      const stripTop = el.getBoundingClientRect().top + PAD_TOP;
      const line = top + h * READING_LINE;
      // Near the end of the page the last rows can't scroll up to the line, so over the last stretch
      // of scrolling the line walks down to meet them, reaching the arrival as the page stops.
      const left = scroller
        ? scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop
        : document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
      const short = stripTop + l.height - line - 2 * Math.max(0, left);
      const y = line + Math.max(0, short) - stripTop;
      const km = y < 0 || y > l.height ? null : Math.round(kmAtY(l, y) * 10) / 10;
      if (km === last) return;
      last = km;
      report(km);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    target.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      target.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) cancelAnimationFrame(raf);
      if (last !== null && last !== undefined) latest.current.onReadingKm(null);
    };
  }, [frame]);

  // The story scrolls with the preview: keep the playhead on the reading line.
  useEffect(() => {
    const el = frame.current;
    if (!previewing || playheadKm === null || !el) return;
    const scroller = scrollParent(el);
    if (!scroller) return;
    const line = scroller.getBoundingClientRect().top + scroller.clientHeight * READING_LINE;
    const at = el.getBoundingClientRect().top + PAD_TOP + yAtKm(layout, playheadKm);
    scroller.scrollTop += at - line;
  }, [frame, previewing, playheadKm, layout]);
}

function Defs({ uid, model, layout }: Readonly<{ uid: string; model: StripModel; layout: StripLayout }>) {
  const h = Math.max(1, layout.height);
  return (
    <defs>
      <linearGradient id={`${uid}-sky`} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={PAD_TOP} y2={PAD_TOP + h}>
        {model.sky.map((s) => (
          <stop key={s.km} offset={Math.min(1, Math.max(0, yAtKm(layout, s.km) / h))} stopColor={skyColor(s)} />
        ))}
      </linearGradient>
      <pattern id={`${uid}-rain`} width={4} height={4} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <line x1={0} y1={0} x2={0} y2={4} stroke="rgb(255 255 255 / 0.85)" strokeWidth={1.2} />
      </pattern>
      <pattern id={`${uid}-missing`} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width={5} height={5} fill="var(--risk-x)" />
        <line x1={0} y1={0} x2={0} y2={5} stroke="var(--ink-3)" strokeOpacity={0.55} strokeWidth={1.4} />
      </pattern>
    </defs>
  );
}

/** Fine diagonal hatching over the sky where it rains when you're there. */
function RainHatch({ uid, model, Y }: Readonly<{ uid: string; model: StripModel; Y: (km: number) => number }>) {
  const runs: { from: number; to: number }[] = [];
  model.sky.forEach((s, i) => {
    const next = model.sky[i + 1];
    if (!next || (s.rainMm ?? 0) < RAIN_HATCH_MM) return;
    const last = runs[runs.length - 1];
    if (last && last.to === s.km) last.to = next.km;
    else runs.push({ from: s.km, to: next.km });
  });
  return (
    <>
      {runs.map((r) => (
        <rect key={r.from} x={SKY_X} y={Y(r.from)} width={SKY_W} height={Math.max(1, Y(r.to) - Y(r.from))} fill={`url(#${uid}-rain)`} />
      ))}
    </>
  );
}

/** Elevation as a silhouette turned sideways: higher ground reaches further right, so a ghat bulges. */
function Profile({ model, Y }: Readonly<{ model: StripModel; Y: (km: number) => number }>) {
  const pts = model.profile.filter((pt): pt is { km: number; elevationM: number } => pt.elevationM !== null);
  if (pts.length < 2) {
    return <line x1={PROFILE_X} x2={PROFILE_X} y1={PAD_TOP} y2={Y(model.totalKm)} stroke="var(--line)" strokeDasharray="2 4" />;
  }
  const lo = Math.min(...pts.map((pt) => pt.elevationM));
  const hi = Math.max(...pts.map((pt) => pt.elevationM));
  // Flat roads stay flat: the scale never stretches less than 300 m across the column.
  const span = Math.max(300, hi - lo);
  const x = (m: number) => PROFILE_X + 2 + ((m - lo) / span) * (PROFILE_W - 2);
  const edge = pts.map((pt) => `L${x(pt.elevationM).toFixed(1)} ${Y(pt.km).toFixed(1)}`).join(' ');
  const first = Y(pts[0]!.km);
  const last = Y(pts[pts.length - 1]!.km);
  return (
    <path
      d={`M${PROFILE_X} ${first.toFixed(1)} ${edge} L${PROFILE_X} ${last.toFixed(1)} Z`}
      fill="color-mix(in srgb, var(--ink) 13%, transparent)"
      stroke="var(--ink-3)"
      strokeWidth={1}
      strokeLinejoin="round"
    />
  );
}

/** The selected lens's level along the road; stretches without a forecast are hatched grey. */
function Conditions({ uid, model, lens, Y }: Readonly<{ uid: string; model: StripModel; lens: Lens; Y: (km: number) => number }>) {
  return (
    <g>
      {model.conditions[lens].map((r) => (
        <rect
          key={r.fromKm}
          x={COND_X}
          y={Y(r.fromKm)}
          width={COND_W}
          height={Math.max(1.5, Y(r.toKm) - Y(r.fromKm))}
          fill={r.level === null ? `url(#${uid}-missing)` : riskVar(r.level)}
          className="transition-[fill] duration-300"
        />
      ))}
    </g>
  );
}

/** What each part of the strip means, in one line with its swatches. */
function Legend({ uid, lens }: Readonly<{ uid: string; lens: Lens }>) {
  const swatch = (style: CSSProperties) => <span className="inline-block h-3 w-1.5 shrink-0 rounded-full align-[-2px]" style={style} aria-hidden />;
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-3">
      <span className="inline-flex items-center gap-1.5">
        {swatch({ background: 'linear-gradient(rgb(28 36 72), rgb(226 168 190), rgb(152 200 236))' })} Sky at that hour, hatched for rain
      </span>
      <span className="inline-flex items-center gap-1.5">
        <svg width={12} height={12} aria-hidden>
          <path d="M1 1 L7 4 L10 8 L5 11 L1 11 Z" fill="color-mix(in srgb, var(--ink) 13%, transparent)" stroke="var(--ink-3)" />
        </svg>
        Height
      </span>
      <span className="inline-flex items-center gap-1.5">
        {swatch({ background: 'linear-gradient(var(--risk-0), var(--risk-2), var(--risk-4))' })}
        {LENS_LABEL[lens]} conditions
      </span>
      <span className="inline-flex items-center gap-1.5">
        <svg width={6} height={12} aria-hidden>
          <rect width={6} height={12} rx={3} fill={`url(#${uid}-missing)`} />
        </svg>
        No forecast
      </span>
    </p>
  );
}

/** The thin "still looking" line, which owns up after 20 s instead of promising forever. */
function SlowNote() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setSlow(true), 20_000);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <p className={`mt-2 text-[13px] text-ink-3 ${slow ? '' : 'animate-pulse'}`} role="status">
      {slow
        ? 'Places and borders are taking longer than usual. The road, its weather and its times are complete; places appear here if they arrive.'
        : 'Finding places and borders along the road…'}
    </p>
  );
}

/** Where the playhead is: a brand line across the strip and the auto on the rail. */
function Playhead({ y }: Readonly<{ y: number }>) {
  return (
    <div className="pointer-events-none absolute inset-x-0 z-10 transition-[top] duration-150 ease-out" style={{ top: y }} aria-hidden>
      <div className="absolute h-px bg-brand/70" style={{ left: CLOCK_W - 4, width: COLS_W + RAIL_X + 8 }} />
      <span className="absolute -translate-y-1/2" style={{ left: CLOCK_W + COLS_W + RAIL_X - 4 }}>
        <span className="block size-2 rounded-full bg-brand shadow-[0_0_0_2px_var(--panel)]" />
      </span>
      {/* The auto rides the line over the columns, clear of the rows' words and photos. */}
      <span className="absolute -translate-y-[92%]" style={{ left: CLOCK_W + COLS_W / 2 - 15 }}>
        <MiniAuto width={30} />
      </span>
    </div>
  );
}

function Row({
  row,
  y,
  prevMs,
  nowMs,
  units,
  title,
  photo,
  highlighted,
  width,
  onActive,
  onFocus,
}: Readonly<{
  row: StripRow;
  y: number;
  prevMs: number | null;
  nowMs: number;
  units: UnitSystem;
  title: string;
  photo: PlacePhoto | null;
  highlighted: boolean;
  /** The strip's width, px (0 until measured). */
  width: number;
  onActive: (on: boolean) => void;
  onFocus: (at: MapFocus | null) => void;
}>) {
  const level = rowLevel(row);
  const t = clockParts(row.ms, nowMs);
  const newDay = prevMs === null || clockParts(prevMs, nowMs).day !== t.day;
  const at = row.km < 0.5 ? 'start' : roadMark(row.km, units);
  const detail = [row.script, row.detail].filter(Boolean).join(' · ');
  const label = `${t.time}${newDay && t.day !== 'Today' ? ` ${t.day.toLowerCase()}` : ''}, ${at}: ${title}${detail ? `. ${detail}` : ''}`;
  const focus = { lat: row.lat, lng: row.lng };
  const ends = row.kind === 'start' || row.kind === 'end';
  // About 7.8 px a character at 14 px semibold: does the title need a second line?
  const textW = width - (CLOCK_W + COLS_W + RAIL_X + 16) - 16 - (photo ? 50 : 0);
  const longTitle = width > 0 && title.length * 7.8 > textW;

  return (
    <li className="group absolute inset-x-0 transition-[top] duration-300 ease-[var(--ease-glide)]" style={{ top: y - 11 }}>
      {/* Clock: when you reach it, and where. */}
      <div className="absolute left-0 text-right" style={{ width: CLOCK_W - 10 }} aria-hidden>
        {newDay && (prevMs !== null || t.day !== 'Today') && (
          <span className="absolute -top-[18px] right-0 whitespace-nowrap text-[13px] font-medium text-ink-2">{t.day}</span>
        )}
        <RollingText text={t.time} value={row.ms} className="font-mono text-[13px] font-medium leading-[22px] text-ink" />
        <span className="block font-mono text-[13px] leading-[18px] text-ink-3">{row.km < 0.5 ? '0' : Math.round(units === 'imperial' ? row.km * 0.621371 : row.km)}</span>
      </div>

      {/* The marker on the rail. */}
      <span
        className={`absolute grid place-items-center rounded-full ${ends ? 'size-[14px]' : 'size-[22px]'}`}
        style={{
          left: CLOCK_W + COLS_W + RAIL_X - (ends ? 7 : 11),
          top: ends ? 4 : 0,
          background: ends ? 'var(--raised)' : level !== null ? `color-mix(in srgb, ${riskVar(level)} 22%, var(--raised))` : 'var(--raised)',
          boxShadow: ends ? 'inset 0 0 0 3px var(--ink)' : `inset 0 0 0 1px ${level !== null ? riskVar(level) : 'var(--line)'}`,
          color: level !== null ? `var(--risk-${level}-ink)` : 'var(--ink-2)',
        }}
        aria-hidden
      >
        {/* Icons are module constants; picking one per row creates no component. */}
        {!ends && createElement(iconFor(row), { size: 12, weight: 'bold' })}
      </span>

      <div
        className={`absolute right-0 min-h-11 rounded-[12px] transition-colors duration-200 ${highlighted ? 'bg-sunken' : ''}`}
        style={{ left: CLOCK_W + COLS_W + RAIL_X + 16, top: -4 }}
        onMouseEnter={() => {
          onActive(true);
          onFocus(focus);
        }}
        onMouseLeave={() => onActive(false)}
      >
        <button
          type="button"
          aria-label={label}
          onClick={() => {
            sfx.tap();
            onActive(true);
            onFocus(focus);
          }}
          onFocus={() => onActive(true)}
          onBlur={() => onActive(false)}
          className="absolute inset-0 z-[1] min-h-11 rounded-[12px]"
        />
        <div className="pointer-events-none flex gap-2.5 py-1 pl-1.5 pr-2" aria-hidden>
          {photo && (
            <span className="relative mt-0.5 block size-10 shrink-0 overflow-hidden rounded-[9px] bg-sunken shadow-[inset_0_0_0_1px_var(--line-2)]">
              <img src={photo.src} srcSet={photo.srcset} sizes="40px" alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="size-full object-cover" />
            </span>
          )}
          <span className="min-w-0 flex-1">
            {/* Three lines at most, so rows never collide: a long title takes two of them. */}
            <span className={`text-[14px] font-semibold leading-[20px] text-ink ${longTitle ? 'line-clamp-2' : 'block truncate'}`}>{title}</span>
            {detail && <span className={`text-[13px] leading-[18px] text-ink-2 ${longTitle ? 'line-clamp-1' : 'line-clamp-2'}`}>{detail}</span>}
          </span>
        </div>
        {photo && <PhotoCredit photo={photo} units={units} />}
      </div>
    </li>
  );
}

/** A thumbnail's credit: shown when its row is hovered, focused or tapped, and always a real link. */
function PhotoCredit({ photo, units }: Readonly<{ photo: PlacePhoto; units: UnitSystem }>) {
  const near = photo.kind === 'near' ? `Taken ${(Math.max(0.1, (photo.distanceM ?? 0) / 1000) * (units === 'imperial' ? 0.621371 : 1)).toFixed(1)} ${units === 'imperial' ? 'mi' : 'km'} away. ` : '';
  return (
    <a
      href={photo.credit.sourceUrl}
      target="_blank"
      rel="noreferrer"
      className="absolute left-1 top-[calc(100%-2px)] z-[2] max-w-[calc(100%-8px)] translate-y-1 truncate rounded-full bg-black/70 px-2.5 py-1 text-[13px] leading-[18px] pointer-events-none text-white opacity-0 backdrop-blur-sm group-focus-within:pointer-events-auto group-hover:pointer-events-auto transition-[opacity,transform] duration-200 group-focus-within:translate-y-0 group-focus-within:opacity-100 group-hover:translate-y-0 group-hover:opacity-100"
    >
      {near}Photo: {photo.credit.artist} · {photo.credit.license}
    </a>
  );
}

/** An element's width, px, kept current as it resizes (0 until measured). */
function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setW(Math.round(entry!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}
