import { motion, useReducedMotion } from 'motion/react';
import { useId } from 'react';
import { RISK_LEVELS, type RiskLevel } from '../../domain/modes';
import { bestRouteAt, type Evaluation, type Plan } from '../../domain/window';
import { distance, duration, type UnitSystem } from '../../lib/format';
import { EASE, SPRING } from '../../lib/motion';
import { riskVar } from '../../lib/riskStyle';
import { sfx } from '../../sound';

const routeLetter = (engineRank: number) => String.fromCharCode(65 + engineRank);

interface RouteListProps {
  plan: Plan;
  offset: number;
  journeyIndex: number;
  onSelect: (journeyIndex: number) => void;
  units: UnitSystem;
}

/** "120 km low, 25 km moderate, 4 km without a forecast": a bar, said in words. */
function composition(e: Evaluation, units: UnitSystem): string {
  const parts = e.kmByLevel
    .map((km, level) => (km >= 0.5 ? `${distance(km, units, 0)} ${RISK_LEVELS[level as RiskLevel].toLowerCase()}` : null))
    .filter(Boolean);
  if (e.unknownKm >= 0.5) parts.push(`${distance(e.unknownKm, units, 0)} without a forecast`);
  return parts.join(', ');
}

/**
 * Which way, when there's more than one: each route as a bar of its own length, split by what you'd
 * meet at the selected departure (km at each level, and the km without a forecast hatched grey). A
 * radio group: arrow keys move between routes.
 */
export function RouteList({ plan, offset, journeyIndex, onSelect, units }: Readonly<RouteListProps>) {
  const id = useId();
  const reduce = useReducedMotion();
  if (plan.journeys.length < 2) return null;
  const best = bestRouteAt(plan, offset);
  const fastest = Math.min(...plan.journeys.map((j) => j.totalS));
  const longest = Math.max(...plan.journeys.map((j) => j.distanceKm));

  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="title plan-title text-ink">
        Which <em>way</em>
      </h2>
      <div role="radiogroup" aria-labelledby={`${id}-title`} className="mt-3 space-y-1">
        {plan.journeys.map((j, i) => {
          const e = plan.evaluations[i]![offset]!;
          const selected = i === journeyIndex;
          const extra = j.totalS - fastest;
          const total = e.kmByLevel.reduce((a, b) => a + b, 0) + e.unknownKm || 1;
          const name = j.summary || `Route ${routeLetter(j.engineRank)}`;
          return (
            <button
              key={j.id}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              aria-label={`Route ${routeLetter(j.engineRank)}, ${name}. ${distance(j.distanceKm, units)}, ${duration(j.totalS)}${extra > 120 ? `, ${duration(extra)} slower` : ''}. Worst ${RISK_LEVELS[e.worst].toLowerCase()}: ${composition(e, units)}.${i === best ? ' Best at this departure.' : ''}`}
              onClick={() => {
                sfx.tap();
                onSelect(i);
              }}
              onKeyDown={(ev) => {
                const step = ev.key === 'ArrowDown' || ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowUp' || ev.key === 'ArrowLeft' ? -1 : 0;
                if (!step) return;
                ev.preventDefault();
                const next = (i + step + plan.journeys.length) % plan.journeys.length;
                onSelect(next);
                (ev.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
              }}
              className={`press relative block w-full rounded-[14px] px-3 py-2.5 text-left ${selected ? '' : 'hover:bg-sunken/70'}`}
            >
              {selected && (
                <motion.span
                  layoutId={`${id}-on`}
                  className="absolute inset-0 rounded-[14px] bg-raised shadow-[inset_0_0_0_1.5px_var(--ink)]"
                  transition={reduce ? { duration: 0 } : SPRING.snap}
                  aria-hidden
                />
              )}
              <span className="relative flex items-baseline gap-2.5" aria-hidden>
                <span className={`grid size-6 shrink-0 place-items-center self-center rounded-[7px] font-mono text-[13px] font-semibold ${selected ? 'bg-ink text-bg' : 'bg-line-2 text-ink'}`}>
                  {routeLetter(j.engineRank)}
                </span>
                <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-ink">{name}</span>
                {i === best && <span className="shrink-0 text-[13px] font-semibold text-brand">Best</span>}
              </span>
              <span className="relative mt-1 flex items-baseline justify-between gap-3 pl-[34px] font-mono text-[13px] tnum text-ink-3" aria-hidden>
                <span>
                  {distance(j.distanceKm, units)} · {duration(j.totalS)}
                  {extra > 120 && <> · +{duration(extra)}</>}
                </span>
                <span style={{ color: `var(--risk-${e.worst}-ink)` }}>{RISK_LEVELS[e.worst]}</span>
              </span>
              {/* The bar is as long as the route, against the longest. */}
              <span className="relative mt-2 ml-[34px] block" style={{ width: `calc((100% - 34px) * ${j.distanceKm / longest})` }} aria-hidden>
                <span className="flex h-[8px] gap-[2px] overflow-hidden rounded-full">
                  {e.kmByLevel.map((km, level) =>
                    km > 0 ? (
                      <motion.span
                        key={level}
                        className="h-full first:rounded-l-full last:rounded-r-full"
                        style={{ background: riskVar(level as RiskLevel), transformOrigin: 'left' }}
                        initial={false}
                        animate={{ width: `${(km / total) * 100}%` }}
                        transition={{ duration: reduce ? 0 : 0.35, ease: EASE.glide }}
                      />
                    ) : null,
                  )}
                  {e.unknownKm > 0 && (
                    <span
                      className="h-full rounded-r-full"
                      style={{
                        width: `${(e.unknownKm / total) * 100}%`,
                        background: 'repeating-linear-gradient(45deg, var(--risk-x) 0 3px, color-mix(in srgb, var(--ink-3) 45%, var(--risk-x)) 3px 4.5px)',
                      }}
                    />
                  )}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
