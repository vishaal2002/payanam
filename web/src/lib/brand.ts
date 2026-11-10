/** Shared-layout ids: the splash's lockup flies into the header under these. */
export const BRAND_IDS = { mark: 'brand-mark', name: 'brand-name' } as const;

const SEEN_KEY = 'payanam.intro.v1';

/** Play the reveal once per browser session (and always with `?intro`), never on every navigation. */
export function shouldPlayIntro(): boolean {
  try {
    if (new URLSearchParams(window.location.search).has('intro')) return true;
    if (sessionStorage.getItem(SEEN_KEY)) return false;
    sessionStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* storage blocked: play it, it's short */
  }
  return true;
}
