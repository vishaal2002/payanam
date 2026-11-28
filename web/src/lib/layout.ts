/** Shared layout numbers: the map pads for these so the route always lands in the clear. */

/** Desktop: the planner floats left, time docks along the bottom, the map is everything else. */
export const PANEL_W = 420;
export const GAP = 16;
/** Heights of the desktop time dock. */
export const DOCK_H = { collapsed: 222, expanded: 492 } as const;
/** The drive preview's clock, above the dock on desktop and above the time thumb on phones. */
export const HUD_H = 112;

/** The hero's composer and the plan's journey header share this layout id, so one becomes the other. */
export const JOURNEY_SURFACE = 'journey-surface';

/* ---------- Phones and tablets: the plan is a bottom sheet over the live map ---------- */

export type SheetSnap = 'peek' | 'half' | 'full';
export const SNAP_ORDER: readonly SheetSnap[] = ['peek', 'half', 'full'];

/** How much of the viewport the sheet shows at each snap (peek also has to clear the time thumb). */
const SNAP_SHARE = { peek: 0.24, half: 0.5, full: 0.92 } as const;
/** Peek always shows the handle and the answer's two lines above the thumb, whatever the screen. */
const PEEK_MIN_CONTENT = 128;

/**
 * Visible height of the sheet, px from the bottom of the viewport, at each snap. The time thumb is
 * pinned over the sheet's foot, so every snap includes it.
 */
export function sheetSnaps(viewportH: number, thumbH: number): Record<SheetSnap, number> {
  const full = Math.round(viewportH * SNAP_SHARE.full);
  const peek = Math.min(full, Math.max(Math.round(viewportH * SNAP_SHARE.peek), thumbH + PEEK_MIN_CONTENT));
  const half = Math.min(full, Math.max(peek + 80, Math.round(viewportH * SNAP_SHARE.half)));
  return { peek, half, full };
}

/** A release faster than this (px/s) flings to the next snap in its direction instead of the nearest. */
export const FLING_PX_S = 450;

/**
 * Where a released sheet comes to rest. `visible` is its height now, `velocity` is px/s with
 * positive meaning it was moving down (closing). A fling goes one snap past where it is, in the
 * direction it was thrown; a slow release settles on the nearest snap.
 */
export function pickSnap(visible: number, velocity: number, snaps: Record<SheetSnap, number>): SheetSnap {
  const order = [...SNAP_ORDER].sort((a, b) => snaps[a] - snaps[b]);
  if (Math.abs(velocity) >= FLING_PX_S) {
    if (velocity > 0) {
      // Closing: the highest snap below where it is now (or the lowest).
      const below = order.filter((s) => snaps[s] < visible - 1);
      return below[below.length - 1] ?? order[0]!;
    }
    const above = order.filter((s) => snaps[s] > visible + 1);
    return above[0] ?? order[order.length - 1]!;
  }
  // A slower release still carries some momentum: settle on the snap nearest where it was heading.
  const heading = visible - velocity * PROJECT_S;
  return order.reduce((best, s) => (Math.abs(snaps[s] - heading) < Math.abs(snaps[best] - heading) ? s : best), order[0]!);
}

/** How far ahead (seconds of travel) a slow release is projected before picking the nearest snap. */
const PROJECT_S = 0.15;

/** The handle as a button: peek to half to full, then back down to peek. */
export function nextSnap(s: SheetSnap): SheetSnap {
  return s === 'peek' ? 'half' : s === 'half' ? 'full' : 'peek';
}

/** Escape lowers the sheet one step; null when it's already as low as it goes. */
export function lowerSnap(s: SheetSnap): SheetSnap | null {
  return s === 'full' ? 'half' : s === 'half' ? 'peek' : null;
}

/** Dragging past either end gives way less and less, like a sheet on a spring. */
export function rubberBand(visible: number, min: number, max: number): number {
  const give = (over: number) => (over * 0.5) / (1 + over / 240);
  if (visible > max) return max + give(visible - max);
  if (visible < min) return min - give(min - visible);
  return visible;
}
