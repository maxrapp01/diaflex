/**
 * IndexedDB storage for binary PDF files and extracted per-page text caches.
 * Keeps large research papers out of localStorage while persisting seamlessly
 * across refreshes and sharing instant in-memory copies across split panes.
 */

export interface StoredPdfFile {
  id: string;
  fileName: string;
  data: ArrayBuffer;
  sizeBytes: number;
  createdAt: number;
  pageCount?: number;
  pageTexts?: string[];
}

const DB_NAME = 'diaflex-pdf-files';
const DB_VERSION = 1;
const STORE_NAME = 'pdfs';

const memoryCache = new Map<string, StoredPdfFile>();
let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open PDF IndexedDB'));
  });
  return dbPromise;
}

export async function savePdfFile(record: StoredPdfFile): Promise<void> {
  memoryCache.set(record.id, record);
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save PDF'));
    });
  } catch {
    // Keep in-memory copy available even if IndexedDB is restricted
  }
}

export async function loadPdfFile(id: string): Promise<StoredPdfFile | null> {
  const cached = memoryCache.get(id);
  if (cached) return cached;

  try {
    const db = await openDb();
    const record = await new Promise<StoredPdfFile | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as StoredPdfFile | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('Failed to read PDF'));
    });
    if (record) {
      memoryCache.set(id, record);
      return record;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function updatePdfTextCache(
  id: string,
  pageCount: number,
  pageTexts: string[]
): Promise<void> {
  const existing = await loadPdfFile(id);
  if (!existing) return;
  const updated: StoredPdfFile = {
    ...existing,
    pageCount,
    pageTexts,
  };
  await savePdfFile(updated);
}

export async function deletePdfFile(id: string): Promise<void> {
  memoryCache.delete(id);
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete PDF'));
    });
  } catch {
    // ignore
  }
}
