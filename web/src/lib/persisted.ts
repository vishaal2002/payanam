/**
 * A small cache kept on the device, for answers that hardly change (which state a point is in, what's
 * on Wikipedia nearby). Planning the same road again, or a road nearby, then asks the free public
 * services nothing, which keeps Payanam well inside their fair-use limits.
 *
 * Storage can be blocked, full or cleared at any time, so every read and write is best effort: a miss
 * just means asking the service.
 */
export interface Persisted<T> {
  get(key: string): { value: T } | undefined;
  set(key: string, value: T): void;
}

interface Entry<T> {
  v: T;
  /** Saved at, epoch ms. */
  t: number;
}

export function persisted<T>(name: string, ttlMs: number, max = 300, now: () => number = Date.now): Persisted<T> {
  const storageKey = `payanam.cache.${name}`;
  let entries: Record<string, Entry<T>> | null = null;

  const load = (): Record<string, Entry<T>> => {
    if (entries) return entries;
    try {
      entries = JSON.parse(localStorage.getItem(storageKey) ?? '{}') as Record<string, Entry<T>>;
    } catch {
      entries = {};
    }
    return entries;
  };

  return {
    get(key) {
      const e = load()[key];
      if (!e || now() - e.t > ttlMs) return undefined;
      return { value: e.v };
    },
    set(key, value) {
      const all = load();
      all[key] = { v: value, t: now() };
      const keys = Object.keys(all);
      // Over the cap: drop the oldest.
      if (keys.length > max) {
        keys.sort((a, b) => all[a]!.t - all[b]!.t);
        for (const k of keys.slice(0, keys.length - max)) delete all[k];
      }
      try {
        localStorage.setItem(storageKey, JSON.stringify(all));
      } catch {
        /* storage blocked or full: kept for this visit only */
      }
    },
  };
}
