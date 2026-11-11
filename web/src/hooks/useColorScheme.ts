import { useSyncExternalStore } from 'react';
import { resolvedTheme, subscribeTheme, themePref, type Theme, type ThemePref } from '../lib/theme';

/** The theme actually on screen (system preference unless the person pinned one). */
export function useColorScheme(): Theme {
  return useSyncExternalStore(subscribeTheme, resolvedTheme, () => 'light');
}

export function useThemePref(): ThemePref {
  return useSyncExternalStore(subscribeTheme, themePref, () => 'auto');
}
