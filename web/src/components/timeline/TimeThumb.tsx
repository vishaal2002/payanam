import { ArrowCounterClockwiseIcon, PlayIcon, StopIcon } from '@phosphor-icons/react';
import { useEffect, useId, useRef } from 'react';
import { boardLine } from '../../domain/answer';
import { RISK_LEVELS } from '../../domain/modes';
import type { Evaluation, Plan } from '../../domain/window';
import type { UnitSystem } from '../../lib/format';
import { riskVar } from '../../lib/riskStyle';
import { sfx } from '../../sound';
import { Readout } from './DepartureStrip';

interface TimeThumbProps {
  plan: Plan;
  journeyIndex: number;
  offset: number;
  onOffset: (offset: number) => void;
  /** Back to the recommended departure and route. */
  onBest: () => void;
  units: UnitSystem;
  /** The selected departure as shown (with the break, when one is on). */
  evaluation: Evaluation;
  onPreview: () => void;
  previewing: boolean;
  /** Its height, so the sheet and the map can keep clear of it. */
  onHeight: (px: number) => void;
}

/**
 * Phones: the departure strip folded to one row and pinned to the foot of the screen, under the
 * sheet at every snap, so scrubbing time always re-colours a route you can see. Play previews the
 * drive; "Best" returns to the recommended departure.
 */
export function TimeThumb({ plan, journeyIndex, offset, onOffset, onBest, units, evaluation, onPreview, previewing, onHeight }: Readonly<TimeThumbProps>) {
  const id = useId();
  const el = useRef<HTMLDivElement>(null);
  const row = plan.evaluations[journeyIndex]!;
  const n = row.length;
  const rec = plan.recommended;
  const onBestRow = rec.journeyIndex === journeyIndex;
  const offBest = !onBestRow || rec.offset !== offset;

  const report = useRef(onHeight);
  useEffect(() => {
    report.current = onHeight;
  }, [onHeight]);
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const ro = new ResizeObserver(() => report.current(Math.round(node.getBoundingClientRect().height)));
    ro.observe(node);
    report.current(Math.round(node.getBoundingClientRect().height));
    return () => ro.disconnect();
  }, []);

  const W = 100 / Math.max(1, n);

  return (
    <div
      ref={el}
      role="group"
      aria-labelledby={`${id}-label`}
      className="fixed inset-x-0 bottom-0 z-[25] border-t border-line-2 bg-panel/95 px-3 pb-[max(10px,env(safe-area-inset-bottom))] pt-2 shadow-[0_-12px_30px_-20px_rgb(var(--shadow)/0.6)] backdrop-blur-xl sm:px-5"
    >
      <h2 id={`${id}-label`} className="sr-only">
        When to leave
      </h2>
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onPreview}
          aria-label={previewing ? 'Stop the preview' : 'Preview the drive at this departure'}
          aria-pressed={previewing}
          className="press grid size-11 shrink-0 place-items-center rounded-full bg-ink text-bg shadow-[0_8px_18px_-8px_rgb(var(--shadow)/0.7)]"
        >
          {previewing ? <StopIcon size={15} weight="fill" /> : <PlayIcon size={15} weight="fill" className="translate-x-px" />}
        </button>
        <div className="min-w-0 flex-1">
          <Readout plan={plan} e={evaluation} units={units} className="truncate" />
          {n > 1 && (
            <div className="relative mt-1 h-7">
              <div className="absolute inset-x-0 top-1/2 flex h-2.5 -translate-y-1/2 gap-px overflow-hidden rounded-full" aria-hidden>
                {row.map((e) => (
                  <span
                    key={e.offset}
                    className="block h-full flex-1"
                    style={{ background: riskVar(e.worst), opacity: plan.deadlineMs !== null && e.arriveMs > plan.deadlineMs ? 0.2 : [0.55, 0.7, 0.85, 0.95, 1][e.worst] }}
                  />
                ))}
              </div>
              {onBestRow && (
                <span
                  aria-hidden
                  className="absolute -top-0.5 block size-1.5 -translate-x-1/2 rounded-full bg-brand"
                  style={{ left: `${(rec.offset + 0.5) * W}%` }}
                />
              )}
              {/* The handle rides a full-width layer moved by transform, so it glides without layout work. */}
              <span
                aria-hidden
                className="pointer-events-none absolute inset-0 transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"
                style={{ transform: `translateX(${(offset + 0.5) * W}%)` }}
              >
                <span className="absolute left-0 top-1/2 block h-6 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-raised shadow-[0_0_0_2px_var(--ink),0_4px_10px_-2px_rgb(var(--shadow)/0.5)]" />
              </span>
              <input
                type="range"
                min={0}
                max={n - 1}
                step={1}
                value={offset}
                onChange={(e) => {
                  const o = Number(e.target.value);
                  sfx.detent(row[o]!.worst);
                  onOffset(o);
                }}
                aria-label="Departure time"
                aria-valuetext={`${boardLine(plan, row[offset]!, units)}. Worst conditions: ${RISK_LEVELS[row[offset]!.worst]}.`}
                className="absolute inset-x-0 -top-2 h-11 w-full cursor-ew-resize touch-none opacity-0"
              />
            </div>
          )}
        </div>
        {offBest && (
          <button
            type="button"
            onClick={onBest}
            className="press inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-3 text-[13px] font-semibold text-brand shadow-[inset_0_0_0_1px_var(--line)]"
          >
            <ArrowCounterClockwiseIcon size={13} weight="bold" />
            Best
          </button>
        )}
      </div>
    </div>
  );
}
