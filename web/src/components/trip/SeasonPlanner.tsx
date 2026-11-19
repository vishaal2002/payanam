import { MapPinIcon } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useId, useState } from 'react';
import { RISK_LEVELS, type RiskLevel } from '../../domain/modes';
import { MONTHS, placeText, reasonText, seasonSummary, type MonthOutlook } from '../../domain/season';
import type { Evaluation, Plan } from '../../domain/window';
import { CLIMATE_CREDIT } from '../../api/climate';
import type { SeasonState } from '../../hooks/useSeason';
import type { UnitSystem } from '../../lib/format';
import { EASE, SPRING } from '../../lib/motion';
import { riskVar } from '../../lib/riskStyle';
import type { MapFocus } from '../map/RouteMap';

interface SeasonPlannerProps {
  plan: Plan;
  evaluation: Evaluation;
  season: SeasonState;
  units: UnitSystem;
  onFocus: (at: MapFocus | null) => void;
}

/** Dots per month: a calm month stands tall, a hard one sinks (the departure strip's grammar). */
const ROWS = 5;

/**
 * The departure window scaled from hours to months: one column of pulli per month, lit in the colour
 * of the hardest stretch that month, from 25 years of averages. Past the forecast horizon this is
 * what "when should I go?" can honestly answer.
 */
export function SeasonPlanner({ plan, evaluation, season, units, onFocus }: Readonly<SeasonPlannerProps>) {
  const id = useId();
  const reduce = useReducedMotion();
  const journey = plan.journeys[evaluation.journeyIndex]!;
  const tripMonth = new Date(evaluation.departMs).getMonth();
  const [picked, setPicked] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  const ready = season.status === 'ready' && season.journeyId === journey.id ? season : null;
  const outlook = ready?.outlook ?? null;
  const shownMonth = hover ?? picked ?? tripMonth;
  const shown = outlook?.months[shownMonth] ?? null;
  const best = new Set(outlook?.best ?? []);
  const hasData = outlook ? outlook.months.some((m) => m.level !== null) : false;

  let status = '25-year averages';
  if (season.status === 'loading' || (season.status === 'ready' && !ready)) status = 'Reading the climate on your road…';
  else if (season.status === 'error') status = 'Climate unavailable';

  if (season.status === 'idle') return null;

  return (
    <section aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="mb-3 flex items-baseline justify-between gap-3">
        <span className="title text-ink">
          Best <em>season</em>
        </span>
        <span className={`truncate text-xs font-normal text-ink-3 ${status.endsWith('…') ? 'animate-pulse' : ''}`}>{status}</span>
      </h3>

      <div className="tile rounded-[20px] p-4">
        {season.status === 'error' ? (
          <p className="text-[13px] leading-relaxed text-ink-2">
            NASA POWER didn’t answer, so the months can’t be compared right now. The forecast above is unaffected.
          </p>
        ) : (
          <>
            <p className="min-h-[2.6em] text-[14px] leading-snug text-ink [text-wrap:pretty]">
              {outlook ? seasonSummary(outlook, journey.distanceKm, units) : ' '}
            </p>

            <div role="group" aria-label="Months of the year" className="mt-4 grid grid-cols-12 gap-0.5" onPointerLeave={() => setHover(null)}>
              {MONTHS.map((name, m) => (
                <MonthColumn
                  key={name}
                  name={name}
                  month={outlook?.months[m] ?? null}
                  loading={!outlook}
                  selected={shownMonth === m}
                  isBest={hasData && best.has(m) && best.size < 12}
                  isTrip={m === tripMonth}
                  reduce={Boolean(reduce)}
                  layoutKey={`${id}-month`}
                  onPick={() => setPicked(m)}
                  onHover={(on) => setHover(on ? m : null)}
                />
              ))}
            </div>

            <AnimatePresence mode="wait" initial={false}>
              {shown && (
                <motion.div
                  key={shownMonth}
                  initial={reduce ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: EASE.glide }}
                  className="mt-4 rounded-[12px] bg-sunken/70 px-3.5 py-3"
                  aria-live="polite"
                >
                  <MonthDetail month={shown} totalKm={journey.distanceKm} units={units} isTrip={shownMonth === tripMonth} onFocus={onFocus} />
                </motion.div>
              )}
            </AnimatePresence>
          </>
        )}

        <p className="mt-3 text-[11.5px] leading-relaxed text-ink-3 [text-wrap:pretty]">
          <a href={CLIMATE_CREDIT.url} target="_blank" rel="noreferrer" className="underline decoration-line underline-offset-2 hover:text-ink-2">
            {CLIMATE_CREDIT.text}
          </a>
          . Averages over squares about 50 km wide; temperatures are adjusted to the road’s height where it’s known. Fog isn’t in this data. Pass seasons are the usual pattern, not an official schedule.
          {ready && ready.outlook.missing > 0 && ` ${ready.outlook.missing} of ${ready.outlook.sampled} places on the road couldn’t be read.`}
        </p>
      </div>
    </section>
  );
}

function MonthColumn({
  name,
  month,
  loading,
  selected,
  isBest,
  isTrip,
  reduce,
  layoutKey,
  onPick,
  onHover,
}: Readonly<{
  name: string;
  month: MonthOutlook | null;
  loading: boolean;
  selected: boolean;
  isBest: boolean;
  isTrip: boolean;
  reduce: boolean;
  layoutKey: string;
  onPick: () => void;
  onHover: (on: boolean) => void;
}>) {
  const level = month?.level ?? null;
  const lit = level === null ? 0 : ROWS - level;
  const label = loading
    ? `${name}: loading`
    : `${name}: ${level === null ? 'no data' : RISK_LEVELS[level]}${isBest ? ', one of the best months' : ''}${isTrip ? ', your trip' : ''}`;

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      disabled={loading}
      onClick={onPick}
      onPointerEnter={() => onHover(true)}
      onFocus={() => onHover(true)}
      onBlur={() => onHover(false)}
      className="press group relative flex min-h-11 flex-col items-center gap-1 rounded-[8px] pb-1 pt-2 disabled:cursor-default"
    >
      {selected && (
        <motion.span
          layoutId={layoutKey}
          className="absolute inset-0 rounded-[8px] bg-ink/8 shadow-[inset_0_0_0_1.5px_var(--ink)]"
          transition={reduce ? { duration: 0 } : SPRING.snap}
          aria-hidden
        />
      )}
      <span className="relative flex flex-col-reverse items-center gap-[3px]" aria-hidden>
        {Array.from({ length: ROWS }, (_, k) => (
          <span
            key={k}
            className={`block size-[5px] rounded-full transition-[background-color] duration-300 ${loading ? 'animate-pulse' : ''}`}
            style={{
              background: k < lit && level !== null ? riskVar(level as RiskLevel) : 'var(--line)',
              transitionDelay: reduce ? '0ms' : `${k * 30}ms`,
            }}
          />
        ))}
      </span>
      <span className={`relative font-mono text-[10.5px] leading-none ${selected ? 'text-ink' : 'text-ink-3 group-hover:text-ink-2'}`} aria-hidden>
        {name.charAt(0)}
      </span>
      {/* Best months carry the accent; the trip's own month gets a milestone dot. */}
      <span className="relative flex h-1 items-center gap-0.5" aria-hidden>
        {isBest && <span className="block h-1 w-2.5 rounded-full bg-brand" />}
        {isTrip && <span className="block size-1 rounded-full bg-[var(--milestone)]" />}
      </span>
    </button>
  );
}

function MonthDetail({
  month,
  totalKm,
  units,
  isTrip,
  onFocus,
}: Readonly<{ month: MonthOutlook; totalKm: number; units: UnitSystem; isTrip: boolean; onFocus: (at: MapFocus | null) => void }>) {
  const name = MONTHS[month.month]!;
  const level = month.level;
  const w = month.worst;
  const focus = w ? { lat: w.lat, lng: w.lng } : null;

  return (
    <>
      <p className="flex items-baseline justify-between gap-3">
        <span className="text-[14px] font-semibold text-ink">
          {name}
          {isTrip && <span className="ml-1.5 font-normal text-ink-3">(your trip)</span>}
        </span>
        <span className="font-mono text-[11px] uppercase tracking-[0.12em]" style={{ color: riskVar(level) }}>
          {level === null ? 'No data' : RISK_LEVELS[level]}
        </span>
      </p>
      {level === null ? (
        <p className="mt-1 text-[13px] leading-relaxed text-ink-2">No averages could be read for this month.</p>
      ) : !w ? (
        <p className="mt-1 text-[13px] leading-relaxed text-ink-2">Usually mild along the whole road: no heavy rain, heat, frost or snow on average.</p>
      ) : (
        <>
          <ul className="mt-1.5 space-y-1 text-[13px] leading-relaxed text-ink-2">
            {w.reasons.slice(0, 3).map((r) => (
              <li key={r.factor} className="flex gap-2">
                <span className="mt-[0.55em] block size-1.5 shrink-0 rounded-full" style={{ background: riskVar(r.level) }} aria-hidden />
                <span className="[text-wrap:pretty]">{reasonText(r, units).replace(/^./, (c) => c.toUpperCase())}</span>
              </li>
            ))}
          </ul>
          {focus && (
            <button
              type="button"
              onClick={() => onFocus(focus)}
              onMouseEnter={() => onFocus(focus)}
              onMouseLeave={() => onFocus(null)}
              className="press mt-2 inline-flex min-h-8 items-center gap-1.5 rounded-full bg-raised px-3 text-[12px] font-medium text-ink shadow-[inset_0_0_0_1px_var(--line-2)] hover:text-brand"
            >
              <MapPinIcon size={13} weight="bold" aria-hidden />
              Hardest {placeText(w, totalKm, units)}
            </button>
          )}
        </>
      )}
    </>
  );
}
