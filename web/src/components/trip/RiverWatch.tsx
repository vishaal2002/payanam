import { CaretDownIcon, WavesIcon } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useState } from 'react';
import { readCrossings, riverName, summarizeRivers, type CrossingReading, type RiverStatus } from '../../domain/rivers';
import type { Evaluation, Plan } from '../../domain/window';
import type { RiversState } from '../../hooks/useRivers';
import { clockParts, distance, type UnitSystem } from '../../lib/format';
import { EASE, SPRING } from '../../lib/motion';
import { riskVar } from '../../lib/riskStyle';
import type { MapFocus } from '../map/RouteMap';

interface RiverWatchProps {
  plan: Plan;
  evaluation: Evaluation;
  rivers: RiversState;
  units: UnitSystem;
  /** Ring the crossing on the map. */
  onFocus: (at: MapFocus | null) => void;
}

const STATUS_WORD: Record<RiverStatus, string> = {
  rising: 'Rising',
  falling: 'Falling',
  steady: 'Steady',
  beyond: 'Past forecast',
  unknown: 'No forecast',
};

function statusColor(r: CrossingReading): string {
  if (r.status === 'rising') return riskVar(r.ratio === null || r.ratio >= 3 ? 3 : 2);
  if (r.status === 'falling') return riskVar(0);
  if (r.status === 'steady') return 'var(--ink-3)';
  return riskVar(null);
}

/** m³/s, or ft³/s in imperial. */
function flowText(m3s: number, units: UnitSystem): string {
  const v = units === 'imperial' ? m3s * 35.3147 : m3s;
  const digits = v < 10 ? 1 : 0;
  return `${v.toLocaleString(undefined, { maximumFractionDigits: digits })} ${units === 'imperial' ? 'ft³/s' : 'm³/s'}`;
}

/** What one row says about the flow on the day you cross. */
function rowDetail(r: CrossingReading, units: UnitSystem, km: string): string {
  const parts = [km];
  if (r.flowAt !== null) parts.push(flowText(r.flowAt, units));
  if (r.status === 'rising') parts.push(r.ratio === null ? 'up from almost nothing today' : `${r.ratio.toFixed(1)} times today’s`);
  else if (r.status === 'falling' && r.ratio !== null) parts.push(`down to ${Math.round(r.ratio * 100)}% of today’s`);
  else if (r.status === 'beyond') parts.push('the river forecast doesn’t reach that day');
  else if (r.status === 'unknown') parts.push('no flow forecast here');
  return parts.join(' · ');
}

/**
 * Rivers the road crosses, read at the hour you cross them: the forecast flow on that day against
 * today's. A rising river leads; when every river is steady, the section folds to one line.
 */
export function RiverWatch({ plan, evaluation, rivers, units, onFocus }: Readonly<RiverWatchProps>) {
  const reduce = useReducedMotion();
  const ready = rivers.status === 'ready';
  // Cheap (a handful of crossings), so it's simply recomputed as the departure moves.
  const readings = ready ? readCrossings(rivers.crossings, evaluation, plan.createdMs) : [];
  const anyRising = readings.some((r) => r.status === 'rising');
  const [openFor, setOpenFor] = useState<string | null>(null);
  const key = `${plan.createdMs}:${evaluation.journeyIndex}`;
  const open = anyRising || openFor === key;

  if (rivers.status === 'idle') return null;

  const note =
    rivers.status === 'loading'
      ? 'Finding rivers on your road…'
      : rivers.status === 'error'
        ? rivers.reason === 'rivers'
          ? 'River map unavailable right now'
          : 'River forecast unavailable right now'
        : 'Timed for your departure';

  return (
    <section aria-labelledby="rivers-heading">
      <h3 id="rivers-heading" className="mb-3 flex items-baseline justify-between gap-3">
        <span className="title text-ink">
          Rivers <em>on the road</em>
        </span>
        <span className={`truncate text-xs font-normal text-ink-3 ${rivers.status === 'loading' ? 'animate-pulse' : ''}`} aria-live="polite">
          {note}
        </span>
      </h3>

      {ready && (
        <div className="tile rounded-[20px] p-3">
          <div className="flex items-start gap-3 px-1">
            <span
              className="grid size-9 shrink-0 place-items-center rounded-[12px]"
              style={{
                color: anyRising ? riskVar(2) : 'var(--brand)',
                background: `color-mix(in srgb, ${anyRising ? riskVar(2) : 'var(--brand)'} 12%, transparent)`,
              }}
            >
              <WavesIcon size={18} weight="duotone" aria-hidden />
            </span>
            <p className="min-w-0 flex-1 pt-1.5 text-[13px] leading-relaxed text-ink-2 [text-wrap:pretty]">{summarizeRivers(readings, plan.createdMs)}</p>
            {!anyRising && readings.length > 0 && (
              <button
                type="button"
                aria-expanded={open}
                aria-controls="rivers-list"
                onClick={() => setOpenFor(open ? null : key)}
                className="press mt-0.5 inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full bg-sunken px-3 text-[12px] font-medium text-ink-2 hover:text-ink"
              >
                {open ? 'Hide' : 'Show'}
                <CaretDownIcon size={12} weight="bold" aria-hidden className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
              </button>
            )}
          </div>

          <AnimatePresence initial={false}>
            {open && readings.length > 0 && (
              <motion.ol
                id="rivers-list"
                key="list"
                initial={reduce ? false : { height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
                transition={{ duration: 0.32, ease: EASE.glide }}
                className="mt-2 overflow-hidden"
              >
                {readings.map((r, i) => (
                  <Row key={r.crossing.id} reading={r} index={i} plan={plan} units={units} onFocus={onFocus} reduce={Boolean(reduce)} />
                ))}
              </motion.ol>
            )}
          </AnimatePresence>
        </div>
      )}

      <p className="mt-2 text-[11px] leading-relaxed text-ink-3 [text-wrap:pretty]">
        Forecast river flow from a global 5 km model, compared with today’s. It isn’t a flood level or a warning: follow the
        Central Water Commission and local advisories. River flow:{' '}
        <a className="underline decoration-line underline-offset-2 hover:text-ink" href="https://open-meteo.com/en/docs/flood-api" target="_blank" rel="noreferrer">
          GloFAS via Open-Meteo
        </a>{' '}
        (CC BY 4.0). Rivers: OpenStreetMap.
      </p>
    </section>
  );
}

function Row({
  reading: r,
  index,
  plan,
  units,
  onFocus,
  reduce,
}: Readonly<{ reading: CrossingReading; index: number; plan: Plan; units: UnitSystem; onFocus: (at: MapFocus | null) => void; reduce: boolean }>) {
  const c = r.crossing;
  const at = clockParts(r.etaMs, plan.createdMs);
  const color = statusColor(r);
  const name = c.name ? riverName(c.name) : 'Unnamed river';
  const here = { lat: c.lat, lng: c.lng };
  const rising = r.status === 'rising';

  return (
    <motion.li
      initial={reduce ? false : { opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0, transition: { ...SPRING.settle, delay: Math.min(index, 8) * 0.04 } }}
    >
      <button
        type="button"
        onClick={() => onFocus(here)}
        onMouseEnter={() => onFocus(here)}
        onMouseLeave={() => onFocus(null)}
        onFocus={() => onFocus(here)}
        onBlur={() => onFocus(null)}
        aria-label={`${name}, crossed ${at.day === 'Today' ? '' : `${at.day} `}${at.time}. ${STATUS_WORD[r.status]}. ${rowDetail(r, units, distance(c.km, units))}. Show on the map.`}
        className="grid w-full grid-cols-[56px_1fr_auto] items-center gap-x-3 rounded-[14px] px-1 py-2 text-left transition-colors duration-200 hover:bg-sunken"
        style={rising ? { background: `color-mix(in srgb, ${color} 8%, transparent)` } : undefined}
      >
        <div className="text-right">
          <div className="font-mono text-[12.5px] font-medium tnum text-ink">{at.time}</div>
          <div className="font-mono text-[10px] text-ink-3 tnum">{at.day}</div>
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-[13px] font-semibold leading-snug text-ink">{name}</span>
            <span
              className="shrink-0 rounded-[8px] px-1.5 py-px font-mono text-[10px] uppercase tracking-[0.12em]"
              style={{ color, background: `color-mix(in srgb, ${color} 12%, transparent)` }}
            >
              {STATUS_WORD[r.status]}
            </span>
          </div>
          <div className="mt-0.5 truncate text-[11.5px] leading-snug text-ink-3 tnum">{rowDetail(r, units, distance(c.km, units))}</div>
        </div>
        <Sparkline reading={r} nowMs={plan.createdMs} color={color} />
      </button>
    </motion.li>
  );
}

/** Daily flow over the forecast: the wettest run as a faint band, the crossing day as a dot. */
function Sparkline({ reading: r, nowMs, color }: Readonly<{ reading: CrossingReading; nowMs: number; color: string }>) {
  const f = r.crossing.flow;
  if (!f || f.flow.every((v) => v === null)) return <span className="w-[72px]" aria-hidden />;
  const W = 72;
  const H = 24;
  const top = Math.max(1, ...f.max.map((v) => v ?? 0), ...f.flow.map((v) => v ?? 0));
  const x = (i: number) => (f.flow.length > 1 ? (i / (f.flow.length - 1)) * (W - 4) + 2 : W / 2);
  const y = (v: number) => H - 2 - (v / top) * (H - 4);
  const line = (vals: (number | null)[]) =>
    vals.map((v, i) => (v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean).join(' ');
  const todayX = (() => {
    const i = f.dayStartMs.findIndex((d, k) => nowMs >= d && (k === f.dayStartMs.length - 1 || nowMs < f.dayStartMs[k + 1]!));
    return i >= 0 ? x(i) : null;
  })();
  const dot = r.dayIndex >= 0 && r.flowAt !== null ? { cx: x(r.dayIndex), cy: y(r.flowAt) } : null;

  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden className="shrink-0 overflow-visible">
      {todayX !== null && <line x1={todayX} x2={todayX} y1={1} y2={H - 1} stroke="var(--line)" strokeWidth={1} strokeDasharray="1.5 2" />}
      <polyline points={line(f.max)} fill="none" stroke={color} strokeOpacity={0.25} strokeWidth={1} strokeLinejoin="round" />
      <polyline points={line(f.flow)} fill="none" stroke={color} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
      {dot && <circle cx={dot.cx} cy={dot.cy} r={2.8} fill={color} stroke="var(--raised)" strokeWidth={1.2} />}
    </svg>
  );
}
