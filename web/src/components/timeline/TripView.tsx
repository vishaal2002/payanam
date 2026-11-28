import { CubeIcon, SquareHalfIcon } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import type { Pause, Plan } from '../../domain/window';
import type { UnitSystem } from '../../lib/format';
import { zoomWorthwhile, type ChartZoom } from '../../lib/timeAxis';
import { JourneyChart } from './JourneyChart';
import { sfx } from '../../sound';

// three.js only downloads when someone opens the 3D view.
const RiskTerrain3D = lazy(() => import('./RiskTerrain3D'));

type View = '2d' | '3d';
const KEY = 'payanam.tripView';
const HOUR = 3_600_000;

const supportsWebGL = (() => {
  try {
    return Boolean(document.createElement('canvas').getContext('webgl2'));
  } catch {
    return false;
  }
})();

/** Orbit controls capture touch, which would trap scrolling: the landscape is offered to fine pointers only. */
const canOrbit = () => supportsWebGL && !window.matchMedia('(pointer: coarse)').matches;

function initialView(): View {
  // The chart reads at a glance, so it's the default; the landscape is there for anyone who chose it.
  if (!canOrbit()) return '2d';
  try {
    return localStorage.getItem(KEY) === '3d' ? '3d' : '2d';
  } catch {
    return '2d';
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
  /** The km under the pointer on the selected departure's line, for the map's playhead. */
  onHoverKm?: (km: number | null) => void;
}

export function TripView(props: Readonly<TripViewProps>) {
  const [view, setView] = useState<View>(initialView);
  const [zoom, setZoom] = useState<ChartZoom>('trip');
  const choose = (v: View) => {
    setView(v);
    try {
      localStorage.setItem(KEY, v);
    } catch {
      /* preference just won't persist */
    }
  };

  const { plan, journeyIndex, offset } = props;
  const e = plan.evaluations[journeyIndex]?.[offset];
  const tripH = e ? (e.arriveMs - e.departMs) / HOUR + (props.pause?.durationS ?? 0) / 3600 : 0;
  const totalH = plan.maxOffset + Math.ceil((plan.journeys[journeyIndex]?.totalS ?? 0) / 3600) + 2;
  const canZoom = view === '2d' && zoomWorthwhile(tripH, totalH);

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-2 pb-1">
        <h3 className="title text-ink">
          Your trip <em>through the forecast</em>
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          {canZoom && (
            <Segmented
              label="Hours shown"
              value={zoom}
              onChange={(z) => {
                if (z !== zoom) sfx.tap();
                setZoom(z);
              }}
              options={[
                ['trip', 'Around the trip'],
                ['all', 'All 48 h'],
              ]}
              pill="zoom-pill"
            />
          )}
          {canOrbit() && (
            <Segmented
              label="Chart view"
              value={view}
              onChange={(v) => {
                if (v !== view) sfx.tap();
                choose(v);
              }}
              options={[
                ['2d', 'Chart', <SquareHalfIcon key="2d" size={13} weight={view === '2d' ? 'fill' : 'regular'} className="relative" />],
                ['3d', 'Landscape', <CubeIcon key="3d" size={13} weight={view === '3d' ? 'fill' : 'regular'} className="relative" />],
              ]}
              pill="view-pill"
            />
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1">
        {view === '3d' ? (
          <Suspense fallback={<div className="shimmer m-2 h-[calc(100%-1rem)] rounded-2xl" />}>
            <RiskTerrain3D {...props} />
          </Suspense>
        ) : (
          <JourneyChart {...props} zoom={canZoom ? zoom : 'all'} />
        )}
      </div>
    </div>
  );
}

function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
  pill,
}: Readonly<{ label: string; value: T; onChange: (v: T) => void; options: readonly (readonly [T, string, ReactNode?])[]; pill: string }>) {
  return (
    <div className="relative flex rounded-full bg-bg/70 p-0.5 text-[12px] shadow-[inset_0_0_0_1px_var(--line-2)]" role="radiogroup" aria-label={label}>
      {options.map(([id, text, icon]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          onClick={() => onChange(id)}
          className={`press relative flex min-h-8 items-center gap-1 rounded-full px-2.5 font-medium ${value === id ? 'text-bg' : 'text-ink-2 hover:text-ink'}`}
        >
          {value === id && <motion.span layoutId={pill} className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 480, damping: 36 }} aria-hidden />}
          {icon}
          <span className="relative">{text}</span>
        </button>
      ))}
    </div>
  );
}
