import { useSyncExternalStore } from 'react';
import { soundState, subscribeSound, type SoundState } from '../sound';

/** Whether sound is off, waiting for the browser to allow it, or on. */
export function useSound(): SoundState {
  return useSyncExternalStore(subscribeSound, soundState, () => 'off');
}
