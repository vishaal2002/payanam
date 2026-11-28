import { describe, expect, it } from 'vitest';
import { calmRuns, chartWindow, hourAxis, thinLabels, tripSpan, zoomWorthwhile } from './timeAxis';

const pad = (n: number) => String(n).padStart(2, '0');
const hourName = (ms: number) => pad(new Date(ms).getHours());
const dayName = () => 'Tomorrow';

describe('thinLabels', () => {
  it('drops labels that would touch a higher-priority one', () => {
    // The "18Tomorrow06" collision: three labels 30 px apart.
    const kept = thinLabels(
      [
        { x: 100, text: '18', priority: 1 },
        { x: 130, text: 'Tomorrow', priority: 2 },
        { x: 160, text: '06', priority: 1 },
      ],
      400,
    );
    expect(kept.map((l) => l.text)).toEqual(['Tomorrow']);
  });

  it('keeps everything when there is room, in axis order', () => {
    const kept = thinLabels(
      [
        { x: 300, text: '06', priority: 1 },
        { x: 0, text: 'Now', priority: 3 },
        { x: 150, text: 'Tomorrow', priority: 2 },
      ],
      400,
    );
    expect(kept.map((l) => l.text)).toEqual(['Now', 'Tomorrow', '06']);
  });

  it('never lets a kept label run off either end', () => {
    const kept = thinLabels([{ x: 398, text: 'Tomorrow', priority: 2 }], 400);
    expect(kept).toHaveLength(1);
  });
});

describe('hourAxis', () => {
  // Midnight local time, so hour h after the anchor reads as h o'clock.
  const anchor = new Date(2026, 10, 28, 0, 0, 0).getTime();

  it('labels every few hours on a wide axis, with the day at midnight and no collisions', () => {
    const labels = hourAxis({ anchorMs: anchor + 14 * 3_600_000, t0: 0, t1: 48, axisW: 900, dayName, hourName, startLabel: 'Now' });
    expect(labels[0]!.text).toBe('Now');
    expect(labels.some((l) => l.text === 'Tomorrow')).toBe(true);
    for (let i = 1; i < labels.length; i++) {
      const a = labels[i - 1]!;
      const b = labels[i]!;
      expect(b.x - a.x).toBeGreaterThan((a.text.length + b.text.length) * 3.6);
    }
  });

  it('thins to a coarser step on a narrow axis', () => {
    const wide = hourAxis({ anchorMs: anchor, t0: 0, t1: 48, axisW: 1200, dayName, hourName });
    const narrow = hourAxis({ anchorMs: anchor, t0: 0, t1: 48, axisW: 300, dayName, hourName });
    expect(narrow.length).toBeLessThan(wide.length);
    expect(narrow.length).toBeGreaterThan(1);
  });
});

describe('calmRuns', () => {
  const row = [1, 0, 0, 0, 2, 0, 0, 1, 0].map((worst, offset) => ({ offset, worst }));

  it('finds runs at the calmest level, two departures or longer, and marks the best', () => {
    expect(calmRuns(row, 2)).toEqual([
      { from: 1, to: 3, level: 0, best: true },
      { from: 5, to: 6, level: 0, best: false },
    ]);
  });

  it('keeps a lone best departure as a run of one', () => {
    expect(calmRuns(row, 8).find((r) => r.best)).toEqual({ from: 8, to: 8, level: 0, best: true });
  });

  it('skips late departures and ones with missing forecast', () => {
    const r = row.map((d) => (d.offset === 2 ? { ...d, late: true } : d.offset === 6 ? { ...d, unknownKm: 12 } : d));
    // Every calm stretch is now broken into single departures, too short to draw as a run.
    expect(calmRuns(r, null)).toEqual([]);
    expect(calmRuns(r, 3)).toEqual([{ from: 3, to: 3, level: 0, best: true }]);
  });

  it('draws nothing when the whole window is rough', () => {
    expect(calmRuns([2, 3, 2, 2].map((worst, offset) => ({ offset, worst })), 0)).toEqual([]);
  });
});

describe('chartWindow', () => {
  it('shows the whole window for a long trip', () => {
    expect(zoomWorthwhile(20, 70)).toBe(false);
    expect(chartWindow(10, 20, 70, 'trip')).toEqual({ t0: 0, t1: 70 });
  });

  it('zooms around the departure for a short trip, with the trip inside the window', () => {
    const w = chartWindow(31, 2, 51, 'trip');
    expect(w.t1 - w.t0).toBe(tripSpan(2));
    expect(w.t0).toBeLessThanOrEqual(31);
    expect(w.t1).toBeGreaterThanOrEqual(33);
  });

  it('stays put while the departure moves within a step, and clamps at the end', () => {
    expect(chartWindow(31, 2, 51, 'trip')).toEqual(chartWindow(30, 2, 51, 'trip'));
    const end = chartWindow(47, 2, 51, 'trip');
    expect(end.t1).toBe(51);
  });

  it('honours the whole-window choice', () => {
    expect(chartWindow(31, 2, 51, 'all')).toEqual({ t0: 0, t1: 51 });
  });
});
