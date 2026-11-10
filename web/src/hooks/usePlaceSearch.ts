import { useEffect, useState } from 'react';
import { searchPlaces, type Place } from '../api/places';
import { isAbort } from '../lib/http';

export type SearchStatus = 'idle' | 'loading' | 'done' | 'error';

/** Debounced, cancellable place search: only the latest query's results are ever shown. */
export function usePlaceSearch(query: string, enabled: boolean, near?: { lat: number; lng: number }) {
  const [results, setResults] = useState<Place[]>([]);
  const [status, setStatus] = useState<SearchStatus>('idle');
  const nearKey = near ? `${near.lat.toFixed(1)},${near.lng.toFixed(1)}` : '';

  useEffect(() => {
    const q = query.trim();
    if (!enabled || q.length < 2) {
      setResults([]);
      setStatus('idle');
      return;
    }
    const ctrl = new AbortController();
    setStatus('loading');
    const id = setTimeout(() => {
      searchPlaces(q, { signal: ctrl.signal, near })
        .then((r) => {
          setResults(r);
          setStatus('done');
        })
        .catch((err) => {
          if (isAbort(err)) return;
          setResults([]);
          setStatus('error');
        });
    }, 220);
    return () => {
      clearTimeout(id);
      ctrl.abort();
    };
    // `near` is keyed by nearKey so a new object with the same position doesn't refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, enabled, nearKey]);

  return { results, status };
}
