import { useEffect, useRef, useState } from 'react';
import { destinationPhoto, type PlacePhoto } from '../api/photos';
import { isAbort } from '../lib/http';

export interface DestinationPlace {
  name: string;
  lat: number;
  lng: number;
  /** State or country, to tell apart places that share a name. */
  region?: string;
}

export type DestinationPhotoState =
  | { status: 'idle' | 'loading' | 'error' }
  /** `photo` is null when the place has no honest photo: show no banner. */
  | { status: 'ready'; photo: PlacePhoto | null };

type Ready = Extract<DestinationPhotoState, { status: 'ready' }>;

const cache = new Map<string, Ready>();

/**
 * A credited photo of the destination itself, for the plan header: usually its Wikivoyage banner
 * (about 7:1), else its own photo. Loads beside the plan and never blocks it. The place object's
 * identity doesn't matter, only its name, point and region.
 */
export function useDestinationPhoto(place: DestinationPlace | null): DestinationPhotoState {
  const key = place ? `${place.name}@${place.lat.toFixed(3)},${place.lng.toFixed(3)}@${place.region ?? ''}` : '';
  const latest = useRef(place);
  const [settled, setSettled] = useState<{ key: string; value: DestinationPhotoState }>({ key: '', value: { status: 'idle' } });

  useEffect(() => {
    latest.current = place;
  });

  useEffect(() => {
    const p = latest.current;
    if (!key || !p || cache.has(key)) return;
    const ctrl = new AbortController();
    destinationPhoto({ name: p.name, lat: p.lat, lng: p.lng, region: p.region }, ctrl.signal)
      .then((photo) => {
        const value: Ready = { status: 'ready', photo };
        cache.set(key, value);
        setSettled({ key, value });
      })
      .catch((err) => {
        if (!isAbort(err) && !ctrl.signal.aborted) setSettled({ key, value: { status: 'error' } });
      });
    return () => ctrl.abort();
  }, [key]);

  if (!key) return { status: 'idle' };
  return cache.get(key) ?? (settled.key === key ? settled.value : { status: 'loading' });
}
