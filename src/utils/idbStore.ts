/**
 * IndexedDB-backed storage for the working dataset.
 *
 * WHY THIS EXISTS
 * The pool (leads + mentions) was persisted to localStorage. Measured cost is
 * ~1,146 bytes per video, so a 2,000-video pool is ~2.3 MB and a report that
 * embeds a second copy of those arrays pushes the total past the browser's
 * ~5 MB localStorage cap. At that point `setItem` throws QuotaExceededError,
 * the report write fails, and every subsequent pool write fails with it.
 *
 * IndexedDB has no such per-origin cap in practice (it is bounded by disk
 * quota, not a fixed 5 MB), so moving the dataset there removes the ceiling
 * rather than shuffling the bytes around inside it.
 *
 * NO NEW DEPENDENCY
 * A tiny promise wrapper over the raw API. The schema is a single object store
 * of key -> JSON value, which is all persistence.ts needs.
 *
 * FAILURE MODE
 * Every function rejects on error. Callers must distinguish "empty" from
 * "could not read": returning an empty array on a failed read is exactly the
 * bug that destroyed data in the localStorage version, so readValue() returns
 * `undefined` for absent and throws for failed.
 */

const DB_NAME = 'evergreen_v1';
const DB_VERSION = 1;
const STORE = 'kv';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this browser'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open IndexedDB'));
    req.onblocked = () => reject(new Error('IndexedDB open blocked by another tab'));
  });
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(STORE, mode);
        const store = transaction.objectStore(STORE);
        let result: T;
        const request = fn(store);
        request.onsuccess = () => {
          result = request.result;
        };
        request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
        transaction.oncomplete = () => resolve(result);
        transaction.onerror = () => reject(transaction.error || new Error('IndexedDB transaction failed'));
        transaction.onabort = () => reject(transaction.error || new Error('IndexedDB transaction aborted'));
      })
  );
}

/** Reads a value. `undefined` means the key is absent; a rejection means the read failed. */
export async function idbGet<T>(key: string): Promise<T | undefined> {
  const value = await tx<T | undefined>('readonly', (store) => store.get(key) as IDBRequest<T | undefined>);
  return value;
}

export async function idbSet(key: string, value: unknown): Promise<void> {
  await tx('readwrite', (store) => store.put(value, key) as IDBRequest<unknown>);
}

export async function idbDelete(key: string): Promise<void> {
  await tx('readwrite', (store) => store.delete(key) as IDBRequest<undefined>);
}

/** True when IndexedDB can actually be opened. Used to decide fallback behaviour. */
export async function idbAvailable(): Promise<boolean> {
  try {
    await openDb();
    return true;
  } catch {
    return false;
  }
}

/** Rough byte size of a value once serialised, for the storage meter in Settings. */
export function estimateBytes(value: unknown): number {
  try {
    return JSON.stringify(value)?.length ?? 0;
  } catch {
    return 0;
  }
}
