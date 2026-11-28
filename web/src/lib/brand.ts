/** Shared-layout ids: the splash's lockup flies into the header under these. */
export const BRAND_IDS = { mark: 'brand-mark', name: 'brand-name' } as const;

const SEEN_KEY = 'payanam.introSeen';

/**
 * Whether the reveal plays on this load. It is the brand's front door, so it plays once, on the
 * first visit, and never stands between someone and a trip they were sent: a trip link opens
 * straight into its plan. `?intro=off` always skips it (tests, embeds) and `?intro=on` always plays
 * it. The wordmark and Settings replay it on demand.
 */
export function introDecision(search: string, hasTrip: boolean, seen: boolean): boolean {
  const flag = new URLSearchParams(search).get('intro');
  if (flag === 'off') return false;
  if (flag === 'on') return true;
  return !hasTrip && !seen;
}

/** Decide once per page load, and remember that this device has now seen it. */
export function shouldPlayIntro(hasTrip: boolean): boolean {
  let seen = false;
  try {
    seen = localStorage.getItem(SEEN_KEY) !== null;
  } catch {
    // Storage blocked: it can't be remembered, and replaying it on every load would wear thin.
    seen = true;
  }
  const play = introDecision(window.location.search, hasTrip, seen);
  if (play || hasTrip) {
    try {
      localStorage.setItem(SEEN_KEY, '1');
    } catch {
      /* nothing to remember with */
    }
  }
  return play;
}
