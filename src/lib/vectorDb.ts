export interface StoredVector {
  id: string;
  sig: string;
  version?: string;
  vec: Float32Array;
}

const DB_NAME = 'fact_store_vectors_v1';
const DB_VERSION = 1;
const STORE_NAME = 'embeddings';

let dbPromise: Promise<IDBDatabase> | null = null;

function openVectorDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('Failed to open IndexedDB vector store'));
    };
  });
  return dbPromise;
}

/**
 * Loads cached 384-dim vectors from IndexedDB for the requested fact IDs.
 */
export async function getVectorsByIds(ids: string[]): Promise<Map<string, StoredVector>> {
  const result = new Map<string, StoredVector>();
  if (ids.length === 0 || typeof indexedDB === 'undefined') return result;

  try {
    const db = await openVectorDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);

      let pending = ids.length;
      for (const id of ids) {
        const req = store.get(id);
        req.onsuccess = () => {
          const val = req.result as { id: string; sig: string; version?: string; vec: Float32Array | number[] } | undefined;
          if (val && val.vec) {
            result.set(val.id, {
              id: val.id,
              sig: val.sig,
              version: val.version,
              vec: val.vec instanceof Float32Array ? val.vec : new Float32Array(val.vec),
            });
          }
          if (--pending === 0) resolve();
        };
        req.onerror = () => {
          if (--pending === 0) resolve();
        };
      }
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Gracefully fall back to in-memory computation if IndexedDB is unavailable
  }
  return result;
}

/**
 * Persists a batch of 384-dim embeddings into IndexedDB.
 */
export async function putVectors(items: StoredVector[]): Promise<void> {
  if (items.length === 0 || typeof indexedDB === 'undefined') return;
  try {
    const db = await openVectorDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const item of items) {
        store.put({ id: item.id, sig: item.sig, version: item.version, vec: item.vec });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore storage errors
  }
}

/**
 * Deletes cached vectors for deleted facts.
 */
export async function deleteVectorsByIds(ids: string[]): Promise<void> {
  if (ids.length === 0 || typeof indexedDB === 'undefined') return;
  try {
    const db = await openVectorDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const id of ids) {
        store.delete(id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}
