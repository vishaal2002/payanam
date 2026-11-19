/**
 * Forecast cells kept on the device for half an hour, the same window the in-memory cache uses.
 * Planning a road again, or a road that shares it, then spends no Open-Meteo calls on those cells.
 */
import type { ForecastShelf, ShelfEntry } from '../weather/engine';
import { idbClear, idbDelete, idbGetAllKeys, idbGetMany, idbPutMany } from './idb';

const STORE = 'cells';
/** A few long trips. Older cells are dropped; the forecast is fetched again when they're needed. */
const MAX_CELLS = 500;

interface Row extends ShelfEntry {
  savedAt: number;
}

export const forecastShelf: ForecastShelf = {
  async read(keys) {
    try {
      const rows = await idbGetMany<Row>(STORE, keys);
      const out = new Map<string, ShelfEntry>();
      for (const [key, row] of rows) out.set(key, { value: row.value, days: row.days, expiresMs: row.expiresMs });
      return out;
    } catch {
      return new Map();
    }
  },
  write(entries) {
    const savedAt = Date.now();
    const rows = Object.entries(entries).map(([key, entry]) => [key, { ...entry, savedAt } satisfies Row] as const);
    void idbPutMany(STORE, rows)
      .then(trim)
      .catch(() => undefined);
  },
  clear() {
    void idbClear(STORE).catch(() => undefined);
  },
};

async function trim(): Promise<void> {
  const keys = await idbGetAllKeys(STORE);
  if (keys.length <= MAX_CELLS) return;
  const rows = await idbGetMany<Row>(STORE, keys);
  const oldest = [...rows.entries()].sort((a, b) => a[1].savedAt - b[1].savedAt).slice(0, rows.size - MAX_CELLS);
  await Promise.all(oldest.map(([key]) => idbDelete(STORE, key)));
}
