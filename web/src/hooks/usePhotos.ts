import { useEffect, useRef, useState } from 'react';
import { photosForPlaces, type PhotoPlace, type PlacePhoto } from '../api/photos';
import { isAbort } from '../lib/http';

export type PhotosState =
  | { status: 'idle' | 'loading' | 'error' }
  | { status: 'ready'; photos: ReadonlyMap<string, PlacePhoto> };

type Ready = Extract<PhotosState, { status: 'ready' }>;

const cache = new Map<string, Ready>();

/** What decides the answer: the places and what's known about each. */
const keyOf = (places: readonly PhotoPlace[]) =>
  places.map((p) => `${p.key}:${p.title ?? ''}:${p.image ?? ''}:${p.wikidata ?? ''}:${p.lat.toFixed(3)},${p.lng.toFixed(3)}`).join('|');

/**
 * Credited photos for a list of places (the story's places, say), keyed by `PhotoPlace.key`.
 * Loads only while `enabled`, after whatever produced the places; never blocks the plan. The list's
 * identity doesn't matter, only its contents, so passing a fresh array each render is fine.
 * Places without an honest photo are simply missing from the map.
 */
export function usePhotos(places: readonly PhotoPlace[] | null, enabled = true): PhotosState {
  const key = places?.length ? keyOf(places) : '';
  const latest = useRef(places);
  const [settled, setSettled] = useState<{ key: string; value: PhotosState }>({ key: '', value: { status: 'idle' } });

  useEffect(() => {
    latest.current = places;
  });

  useEffect(() => {
    const list = latest.current;
    if (!enabled || !key || !list || cache.has(key)) return;
    const ctrl = new AbortController();
    photosForPlaces(list, ctrl.signal)
      .then((photos) => {
        const value: Ready = { status: 'ready', photos };
        cache.set(key, value);
        setSettled({ key, value });
      })
      .catch((err) => {
        if (!isAbort(err) && !ctrl.signal.aborted) setSettled({ key, value: { status: 'error' } });
      });
    return () => ctrl.abort();
  }, [key, enabled]);

  if (!key) return { status: 'idle' };
  const hit = cache.get(key);
  if (hit) return hit;
  if (!enabled) return { status: 'idle' };
  return settled.key === key ? settled.value : { status: 'loading' };
}
