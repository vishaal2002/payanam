import { ArrowClockwiseIcon, ClockCountdownIcon, InfoIcon } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import type { Plan } from '../../domain/window';
import { clock, duration } from '../../lib/format';
import type { ForecastSource } from '../../weather/types';
import { sfx } from '../../sound';

/** A forecast read this long ago is flagged and offered a refresh: models run every 1 to 6 hours. */
const STALE_MS = 90 * 60_000;

const MISSING_TEXT: Record<ForecastSource['missing'][number], string> = {
  gusts: 'no gust forecast, so wind uses sustained speed',
  visibility: 'no visibility forecast',
  'rain-snow split': 'rain and snow split by weather symbol',
  'feels-like': 'no feels-like temperature',
  'time zone': 'local time estimated',
};

function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(t);
  }, [everyMs]);
  return now;
}

/**
 * Where this plan's weather came from and how old it is. Every plan is a model forecast (not live
 * observations, not climate averages), read at one moment: this line says which, and when, and
 * offers a refresh once it's old enough that a newer model run is likely.
 */
export function ForecastProvenance({ plan, onRefresh }: Readonly<{ plan: Plan; onRefresh: () => void }>) {
  const now = useNow(30_000);
  const sources = new Map<string, ForecastSource>();
  for (const f of plan.forecasts) if (f.source && !sources.has(f.source.provider)) sources.set(f.source.provider, f.source);
  const list = [...sources.values()];
  if (!list.length) return null;

  const readMs = Math.min(...list.map((s) => s.fetchedMs));
  const age = now - readMs;
  const stale = age > STALE_MS;
  const issued = list.map((s) => s.issuedMs).filter((v): v is number => v !== null);
  const coarseFrom = list.map((s) => s.hourlyUntilMs).filter((v): v is number => v !== null);
  const missing = [...new Set(list.flatMap((s) => s.missing))];
  const names = list.map((s) => s.name).join(' and ');

  return (
    <div
      className={`rounded-[16px] px-3.5 py-3 text-[12px] leading-relaxed ${stale ? '' : 'bg-sunken/70 shadow-[inset_0_0_0_1px_var(--line-2)]'}`}
      style={stale ? { background: 'color-mix(in srgb, var(--risk-1) 10%, var(--raised))', boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--risk-1) 35%, transparent)' } : undefined}
    >
      <div className="flex items-start gap-2.5">
        {stale ? (
          <ClockCountdownIcon size={16} weight="fill" className="mt-0.5 shrink-0 text-risk-1" aria-hidden />
        ) : (
          <InfoIcon size={16} weight="fill" className="mt-0.5 shrink-0 text-ink-3" aria-hidden />
        )}
        <div className="min-w-0 flex-1 text-ink-2">
          <p>
            <span className="font-medium text-ink">Model forecast from {names}</span>, read at {clock(readMs, now)}
            {age >= 60_000 && <span className="text-ink-3"> ({duration(age / 1000)} ago)</span>}.
            {issued.length > 0 && <> Model updated {clock(Math.min(...issued), now)}.</>}
          </p>
          {stale && <p className="mt-1 font-medium text-ink">Newer model runs are likely out. Refresh before you rely on it.</p>}
          {coarseFrom.length > 0 && (
            <p className="mt-1 text-ink-3">From {clock(Math.min(...coarseFrom), now)} the source steps every 6 hours, spread across each hour.</p>
          )}
          {missing.length > 0 && <p className="mt-1 text-ink-3">This source has {missing.map((m) => MISSING_TEXT[m]).join('; ')}.</p>}
          <p className="mt-1 text-ink-3">
            {list.map((s, i) => (
              <span key={s.provider}>
                {i > 0 && ' · '}
                <a href={s.attribution.url} target="_blank" rel="noreferrer" className="underline decoration-line underline-offset-2 hover:text-ink">
                  {s.attribution.text}
                </a>
              </span>
            ))}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            sfx.tap();
            onRefresh();
          }}
          className={`press inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium ${stale ? 'bg-ink text-bg' : 'text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:text-ink'}`}
        >
          <ArrowClockwiseIcon size={12} weight="bold" /> Refresh
        </button>
      </div>
    </div>
  );
}
