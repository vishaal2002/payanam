import { ArrowClockwiseIcon, ClockCountdownIcon } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import type { Plan } from '../../domain/window';
import { clock, clockLater, duration } from '../../lib/format';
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
 * Where this plan's weather came from and how old it is, as one line under the answer: a model
 * forecast (not live observations, not climate averages), read at one moment. Once it's old enough
 * that a newer model run is likely, the line says so and the refresh steps forward. The source's
 * gaps (no gusts, coarse steps later on) are behind "Details".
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
  const notes = [
    issued.length > 0 ? `Model updated ${clock(Math.min(...issued), now)}.` : null,
    coarseFrom.length > 0 ? `From ${clockLater(Math.min(...coarseFrom), now)} the source steps every 6 hours, spread across each hour.` : null,
    missing.length > 0 ? `This source has ${missing.map((m) => MISSING_TEXT[m]).join('; ')}.` : null,
  ].filter((n): n is string => n !== null);

  return (
    <div className="mt-3 px-1 text-[13px] leading-relaxed text-ink-3">
      <p className="flex flex-wrap items-center gap-x-1.5">
        {stale && <ClockCountdownIcon size={14} weight="fill" className="shrink-0 text-risk-1-ink" aria-hidden />}
        <span className={stale ? 'font-medium text-ink-2' : ''}>
          Model forecast from{' '}
          {list.map((s, i) => (
            <span key={s.provider}>
              {i > 0 && ' and '}
              <a href={s.attribution.url} target="_blank" rel="noreferrer" title={s.attribution.text} className="underline decoration-line underline-offset-2 hover:text-ink">
                {s.name}
              </a>
            </span>
          ))}
          , read {clock(readMs, now)}
          {age >= 60_000 && <> ({duration(age / 1000)} ago)</>}.{stale && ' Newer model runs are likely out.'}
        </span>
        <button
          type="button"
          onClick={() => {
            sfx.tap();
            onRefresh();
          }}
          className={`press -my-2 inline-flex min-h-11 items-center gap-1 rounded-full px-2 font-medium ${stale ? 'text-brand' : 'text-ink-2 hover:text-ink'}`}
        >
          <ArrowClockwiseIcon size={12} weight="bold" aria-hidden /> Refresh
        </button>
      </p>
      {notes.length > 0 && (
        <details className="group">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center font-medium text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
            Details
          </summary>
          <p className="-mt-1 max-w-[62ch] pb-1">{notes.join(' ')}</p>
        </details>
      )}
    </div>
  );
}
