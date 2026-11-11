import type { PointerEvent } from 'react';
import { RISK_LEVELS } from '../../domain/modes';
import { bestRouteAt, type Plan } from '../../domain/window';
import { distance, duration, type UnitSystem } from '../../lib/format';
import { riskVar } from '../../lib/riskStyle';
import { sfx } from '../../sound';

const routeLetter = (engineRank: number) => String.fromCharCode(65 + engineRank);

/** Feed the pointer position to the card's CSS so its edge lights up under the cursor (no re-render). */
function spotlight(e: PointerEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
}

interface RouteListProps {
  plan: Plan;
  offset: number;
  journeyIndex: number;
  onSelect: (journeyIndex: number) => void;
  units: UnitSystem;
}

export function RouteList({ plan, offset, journeyIndex, onSelect, units }: Readonly<RouteListProps>) {
  const best = bestRouteAt(plan, offset);
  const fastest = Math.min(...plan.journeys.map((j) => j.totalS));

  return (
    <section>
      <h3 className="title mb-3 text-ink">
        Which <em>way</em>
      </h3>
      <ul className="space-y-2" role="radiogroup" aria-label="Routes">
        {plan.journeys.map((j, i) => {
          const e = plan.evaluations[i]![offset]!;
          const selected = i === journeyIndex;
          const extra = j.totalS - fastest;
          return (
            <li key={j.id}>
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  sfx.tap();
                  onSelect(i);
                }}
                onPointerMove={spotlight}
                className={`spotlight press w-full rounded-[18px] p-3.5 text-left hover:-translate-y-px ${
                  selected
                    ? 'bg-raised shadow-[inset_0_0_0_2px_var(--ink),0_16px_30px_-22px_rgb(var(--shadow)/0.7)]'
                    : 'bg-raised/55 shadow-[inset_0_0_0_1px_var(--line-2)] hover:bg-raised'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className={`grid size-8 shrink-0 place-items-center rounded-[10px] font-mono text-xs font-semibold ${selected ? 'bg-ink text-bg' : 'bg-line-2 text-ink'}`}>
                    {routeLetter(j.engineRank)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-ink">{j.summary || `Route ${routeLetter(j.engineRank)}`}</span>
                      {i === best && (
                        <span className="shrink-0 rounded-[5px] bg-brand px-1.5 py-[1px] text-[9px] font-bold uppercase tracking-wider text-brand-ink">Best</span>
                      )}
                    </div>
                    <div className="font-mono text-xs tnum text-ink-3">
                      {distance(j.distanceKm, units)} · {duration(j.totalS)}
                      {extra > 120 && <span> · +{duration(extra)}</span>}
                      {j.stops.length > 0 && <span> · {j.stops.length} stop{j.stops.length > 1 ? 's' : ''}</span>}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-xl font-medium leading-none tnum" style={{ color: riskVar(e.worst) }}>
                      {e.margin}
                    </div>
                    <div className="mt-0.5 text-[10px] text-ink-3">{RISK_LEVELS[e.worst]}</div>
                  </div>
                </div>
                <RiskBar kmByLevel={e.kmByLevel} unknownKm={e.unknownKm} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RiskBar({ kmByLevel, unknownKm }: { kmByLevel: readonly number[]; unknownKm: number }) {
  const total = kmByLevel.reduce((a, b) => a + b, 0) + unknownKm || 1;
  return (
    <div className="mt-3 flex h-[6px] gap-[2px] overflow-hidden rounded-full" aria-hidden>
      {kmByLevel.map((km, level) =>
        km > 0 ? (
          <div key={level} className="rounded-full" style={{ width: `${(km / total) * 100}%`, background: riskVar(level as 0) }} />
        ) : null,
      )}
      {unknownKm > 0 && <div style={{ width: `${(unknownKm / total) * 100}%`, background: riskVar(null) }} />}
    </div>
  );
}
