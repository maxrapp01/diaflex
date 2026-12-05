/**
 * IndexedDB-backed store for Excalidraw binary image files (pasted/inserted images).
 * Keeps binary dataURL payloads out of localStorage's ~5 MB quota while pairing seamlessly
 * with SketchData.fileIds stored in WorkspaceState.
 */

export interface StoredSketchFile {
  id: string;
  mimeType: string;
  dataURL: string;
  created: number;
  lastRetrieved?: number;
  version?: number;
}

const DB_NAME = 'diaflex.sketch-files.v1';
const STORE_NAME = 'files';

const memoryCache = new Map<string, StoredSketchFile>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

/** Saves any new or updated binary image files into IndexedDB + memory cache. */
export async function saveSketchFiles(files: Record<string, StoredSketchFile>): Promise<void> {
  const toWrite: StoredSketchFile[] = [];
  for (const [id, file] of Object.entries(files)) {
    if (!file || !file.dataURL) continue;
    const cached = memoryCache.get(id);
    if (cached && cached.dataURL === file.dataURL && cached.version === file.version) {
      continue;
    }
    const normalized: StoredSketchFile = {
      id: file.id || id,
      mimeType: file.mimeType,
      dataURL: file.dataURL,
      created: file.created ?? Date.now(),
      lastRetrieved: Date.now(),
      version: file.version,
    };
    memoryCache.set(normalized.id, normalized);
    toWrite.push(normalized);
  }

  if (toWrite.length === 0) return;

  const db = await openDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const item of toWrite) {
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** Loads the requested file IDs from memory cache / IndexedDB. */
export async function loadSketchFiles(fileIds: string[]): Promise<Record<string, StoredSketchFile>> {
  const unique = Array.from(new Set(fileIds.filter(Boolean)));
  const result: Record<string, StoredSketchFile> = {};
  if (unique.length === 0) return result;

  const missing: string[] = [];
  for (const id of unique) {
    const cached = memoryCache.get(id);
    if (cached) {
      result[id] = cached;
    } else {
      missing.push(id);
    }
  }

  if (missing.length === 0) return result;

  const db = await openDb();
  if (!db) return result;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      let remaining = missing.length;
      for (const id of missing) {
        const req = store.get(id);
        req.onsuccess = () => {
          const item = req.result as StoredSketchFile | undefined;
          if (item && item.dataURL) {
            memoryCache.set(item.id, item);
            result[item.id] = item;
          }
          remaining--;
          if (remaining === 0) resolve();
        };
        req.onerror = () => {
          remaining--;
          if (remaining === 0) resolve();
        };
      }
    } catch {
      resolve();
    }
  });

  return result;
}

/** Loads every stored sketch image file (for full workspace JSON backups). */
export async function loadAllSketchFiles(): Promise<Record<string, StoredSketchFile>> {
  const result: Record<string, StoredSketchFile> = {};
  for (const [id, file] of memoryCache.entries()) {
    result[id] = file;
  }

  const db = await openDb();
  if (!db) return result;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as StoredSketchFile[]) ?? [];
        for (const item of items) {
          if (item && item.id && item.dataURL) {
            memoryCache.set(item.id, item);
            result[item.id] = item;
          }
        }
        resolve();
      };
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });

  return result;
}
