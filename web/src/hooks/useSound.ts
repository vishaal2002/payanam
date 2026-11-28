import { useSyncExternalStore } from 'react';
import { DEFAULT_VOLUME, soundSettings, soundState, subscribeSound, type SoundSettings, type SoundState } from '../sound';

/** Whether sound is off, chosen but waiting for a press to let the browser start it, or on. */
export function useSound(): SoundState {
  return useSyncExternalStore(subscribeSound, soundState, () => 'off');
}

const SERVER: SoundSettings = { pref: 'unset', state: 'off', volume: DEFAULT_VOLUME, ambience: true };

/** The whole sound preference: choice, state, master volume and the ambience setting. */
export function useSoundSettings(): SoundSettings {
  return useSyncExternalStore(subscribeSound, soundSettings, () => SERVER);
}
