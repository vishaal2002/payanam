/**
 * One database for everything kept on the device: saved trips, forecast cells, and routes.
 * Storage can be missing or blocked, so callers treat a rejection as "ask the service".
 */
const DB_NAME = 'payanam';
const VERSION = 2;

export function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('trips')) db.createObjectStore('trips', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('cells')) db.createObjectStore('cells');
      if (!db.objectStoreNames.contains('routes')) db.createObjectStore('routes');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

function finish<T>(db: IDBDatabase, tx: IDBTransaction, result: () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => {
      db.close();
      resolve(result());
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('IndexedDB request failed'));
    };
  });
}

export async function idbRequest<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  const tx = db.transaction(store, mode);
  const req = fn(tx.objectStore(store));
  return finish(db, tx, () => req.result);
}

export async function idbGetMany<T>(store: string, keys: readonly string[]): Promise<Map<string, T>> {
  if (!keys.length) return new Map();
  const db = await openDb();
  const tx = db.transaction(store, 'readonly');
  const objectStore = tx.objectStore(store);
  const out = new Map<string, T>();
  for (const key of keys) {
    const req = objectStore.get(key);
    req.onsuccess = () => {
      if (req.result !== undefined) out.set(key, req.result as T);
    };
  }
  return finish(db, tx, () => out);
}

export async function idbClear(store: string): Promise<void> {
  await idbRequest(store, 'readwrite', (s) => s.clear());
}

export async function idbDelete(store: string, key: string): Promise<void> {
  await idbRequest(store, 'readwrite', (s) => s.delete(key));
}

export async function idbGetAllKeys(store: string): Promise<string[]> {
  const keys = await idbRequest<IDBValidKey[]>(store, 'readonly', (s) => s.getAllKeys());
  return keys.map(String);
}

export async function idbPutMany(store: string, entries: readonly (readonly [string, unknown])[]): Promise<void> {
  if (!entries.length) return;
  const db = await openDb();
  const tx = db.transaction(store, 'readwrite');
  const objectStore = tx.objectStore(store);
  for (const [key, value] of entries) objectStore.put(value, key);
  await finish(db, tx, () => undefined);
}
