import { useSyncExternalStore } from 'react';

function subscribe(cb: () => void) {
  window.addEventListener('resize', cb);
  return () => window.removeEventListener('resize', cb);
}

/** Viewport size, for map padding that has to clear panels sized in viewport units. */
export function useViewport(): { w: number; h: number } {
  const key = useSyncExternalStore(subscribe, () => `${window.innerWidth}x${window.innerHeight}`, () => '1280x800');
  const [w, h] = key.split('x').map(Number);
  return { w: w!, h: h! };
}
