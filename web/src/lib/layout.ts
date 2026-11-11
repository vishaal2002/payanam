/** Shared layout numbers: the map pads for these so the route always lands in the clear. */

/** Desktop: the planner floats left, time docks along the bottom, the map is everything else. */
export const PANEL_W = 420;
export const GAP = 16;
/** Heights of the desktop time dock. */
export const DOCK_H = { collapsed: 170, expanded: 440 } as const;
/** Phones: the map is fixed behind; the sheet starts this far down (a fraction of the viewport). */
export const SHEET_TOP = 0.44;

/** The hero's composer and the plan's journey header share this layout id, so one becomes the other. */
export const JOURNEY_SURFACE = 'journey-surface';
