/**
 * Appearance: follow the system, or pin light or dark. The resolved theme is written to
 * `<html data-theme>` (index.html does it once before paint, so there is no flash), and every token
 * in index.css keys off that attribute. Canvas and Leaflet layers subscribe to repaint.
 */
export type ThemePref = 'auto' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

const KEY = 'payanam.theme';
const query = '(prefers-color-scheme: dark)';
const listeners = new Set<() => void>();

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

let pref: ThemePref = readPref();

export function themePref(): ThemePref {
  return pref;
}

export function resolvedTheme(): Theme {
  if (pref !== 'auto') return pref;
  return window.matchMedia(query).matches ? 'dark' : 'light';
}

function apply() {
  const t = resolvedTheme();
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#0a0c0f' : '#e6e8e3');
  listeners.forEach((l) => l());
}

export function setThemePref(next: ThemePref) {
  pref = next;
  try {
    if (next === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
  } catch {
    /* preference just won't persist */
  }
  apply();
}

export function subscribeTheme(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

window.matchMedia(query).addEventListener('change', () => {
  if (pref === 'auto') apply();
});
apply();
