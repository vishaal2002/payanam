/** Shared-layout ids: the splash's lockup flies into the header under these. */
export const BRAND_IDS = { mark: 'brand-mark', name: 'brand-name' } as const;

/**
 * The reveal plays on every page load, refreshes included: it's three seconds and the brand's
 * front door. `?intro=off` skips it (handy for tests and for embedding).
 */
export function shouldPlayIntro(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('intro') !== 'off';
  } catch {
    return true;
  }
}
