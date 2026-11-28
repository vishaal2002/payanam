import { WindIcon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import type { WindStatus } from '../../hooks/useWindLayer';
import { sfx } from '../../sound';

export function MapButton({ label, onClick, children, className = 'grid' }: Readonly<{ label: string; onClick: () => void; children: ReactNode; className?: string }>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => {
        sfx.tap();
        onClick();
      }}
      className={`press size-11 place-items-center text-ink-2 hover:bg-line-2/70 hover:text-ink [&+&]:border-t [&+&]:border-line-2 ${className}`}
    >
      {children}
    </button>
  );
}

const WIND_TEXT: Record<WindStatus, string> = {
  off: 'Show wind',
  loading: 'Reading wind',
  live: 'Wind now',
  error: 'Wind unavailable',
};

/**
 * Wind particles are opt-in: a quiet icon button whose name shows on hover or focus. The legend
 * appears only while the layer is on and live.
 */
export function WindToggle({ on, status, onToggle }: Readonly<{ on: boolean; status: WindStatus; onToggle: () => void }>) {
  const text = WIND_TEXT[on ? status : 'off'];
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="group relative">
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={on ? `Wind: ${text.toLowerCase()}` : text}
          onClick={() => {
            sfx.tap();
            onToggle();
          }}
          className={`press glass grid size-11 place-items-center rounded-full ${on ? 'text-brand' : 'text-ink-2 hover:text-ink'}`}
        >
          <WindIcon size={17} weight={on ? 'bold' : 'regular'} className={on && status === 'loading' ? 'animate-pulse' : undefined} />
          {on && status === 'live' && <span className="absolute right-2.5 top-2.5 size-1.5 rounded-full bg-risk-0" aria-hidden />}
          {on && status === 'error' && <span className="absolute right-2.5 top-2.5 size-1.5 rounded-full bg-ink-3" aria-hidden />}
        </button>
        <span
          aria-hidden
          className="pointer-events-none absolute right-full top-1/2 mr-2 -translate-y-1/2 whitespace-nowrap rounded-full bg-ink px-2.5 py-1 text-xs font-medium text-bg opacity-0 shadow-[0_8px_20px_-8px_rgb(var(--shadow)/0.7)] transition-opacity duration-150 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100"
        >
          {text}
          {!on && <span className="font-normal opacity-70"> · model analysis</span>}
        </span>
      </div>
      {on && status === 'live' && (
        <div className="glass hidden items-center gap-1.5 rounded-full px-2.5 py-1.5 sm:flex" role="img" aria-label="Wind speed legend: calm to gale">
          <span className="font-mono text-[11px] text-ink-3">calm</span>
          <span
            className="h-1.5 w-14 rounded-full"
            style={{ background: 'linear-gradient(90deg, var(--ink-3), var(--risk-0), var(--risk-1), var(--risk-2), var(--risk-3))' }}
          />
          <span className="font-mono text-[11px] text-ink-3">gale</span>
        </div>
      )}
    </div>
  );
}
