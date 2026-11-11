import { CubeIcon, SquareHalfIcon } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import { lazy, Suspense, useState } from 'react';
import type { Pause, Plan } from '../../domain/window';
import type { UnitSystem } from '../../lib/format';
import { JourneyChart } from './JourneyChart';
import { sfx } from '../../sound';

// three.js only downloads when someone opens the 3D view.
const RiskTerrain3D = lazy(() => import('./RiskTerrain3D'));

type View = '2d' | '3d';
const KEY = 'payanam.tripView';

const supportsWebGL = (() => {
  try {
    return Boolean(document.createElement('canvas').getContext('webgl2'));
  } catch {
    return false;
  }
})();

function initialView(): View {
  // Orbit controls capture touch, which would trap page scrolling on phones: start those on the 2D chart.
  if (!supportsWebGL || window.matchMedia('(pointer: coarse)').matches) return '2d';
  try {
    return localStorage.getItem(KEY) === '2d' ? '2d' : '3d';
  } catch {
    return '3d';
  }
}

interface TripViewProps {
  plan: Plan;
  journeyIndex: number;
  offset: number;
  onOffset: (offset: number) => void;
  units: UnitSystem;
  /** A suggested break being shown on the timeline. */
  pause?: Pause | null;
}

export function TripView(props: Readonly<TripViewProps>) {
  const [view, setView] = useState<View>(initialView);
  const choose = (v: View) => {
    setView(v);
    try {
      localStorage.setItem(KEY, v);
    } catch {
      /* preference just won't persist */
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-2 pb-1">
        <h3 className="title text-ink">
          Your trip <em>through the forecast</em>
        </h3>
        {supportsWebGL && (
          <div className="relative flex rounded-full bg-bg/70 p-0.5 text-[11px] shadow-[inset_0_0_0_1px_var(--line-2)]" role="radiogroup" aria-label="Chart view">
            {(
              [
                ['2d', 'Chart', SquareHalfIcon],
                ['3d', 'Landscape', CubeIcon],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={view === id}
                onClick={() => {
                  if (view !== id) sfx.tap();
                  choose(id);
                }}
                className={`press relative flex items-center gap-1 rounded-full px-2.5 py-1 font-medium ${view === id ? 'text-bg' : 'text-ink-2 hover:text-ink'}`}
              >
                {view === id && (
                  <motion.span layoutId="view-pill" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 480, damping: 36 }} aria-hidden />
                )}
                <Icon size={13} weight={view === id ? 'fill' : 'regular'} className="relative" />
                <span className="relative">{label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1">
        {view === '3d' ? (
          <Suspense fallback={<div className="shimmer m-2 h-[calc(100%-1rem)] rounded-2xl" />}>
            <RiskTerrain3D {...props} />
          </Suspense>
        ) : (
          <JourneyChart {...props} />
        )}
      </div>
    </div>
  );
}
