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

function isDevServerAvailable(): boolean {
  return Boolean(import.meta.env.DEV && typeof fetch !== 'undefined');
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function putPdfToServer(record: StoredPdfFile): Promise<void> {
  if (!isDevServerAvailable()) return;
  try {
    await fetch(`/__diaflex/storage/pdf-files/${encodeURIComponent(record.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: record.id,
        fileName: record.fileName,
        sizeBytes: record.sizeBytes,
        createdAt: record.createdAt,
        pageCount: record.pageCount,
        pageTexts: record.pageTexts,
        dataBase64: arrayBufferToBase64(record.data),
      }),
    });
  } catch {
    // ignore network errors in offline/static mode
  }
}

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
  void putPdfToServer(record);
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
  if (isDevServerAvailable()) {
    try {
      const res = await fetch(`/__diaflex/storage/pdf-files/${encodeURIComponent(id)}`);
      if (res.ok) {
        const data = (await res.json()) as {
          ok?: boolean;
          exists?: boolean;
          record?: {
            id: string;
            fileName: string;
            sizeBytes: number;
            createdAt: number;
            pageCount?: number;
            pageTexts?: string[];
            dataBase64: string;
          };
        };
        if (data?.ok && data.exists && data.record?.dataBase64) {
          const hydrated: StoredPdfFile = {
            id: data.record.id || id,
            fileName: data.record.fileName,
            data: base64ToArrayBuffer(data.record.dataBase64),
            sizeBytes: data.record.sizeBytes,
            createdAt: data.record.createdAt,
            pageCount: data.record.pageCount,
            pageTexts: data.record.pageTexts,
          };
          memoryCache.set(hydrated.id, hydrated);
          try {
            const db = await openDb();
            await new Promise<void>((resolve) => {
              const tx = db.transaction(STORE_NAME, 'readwrite');
              tx.objectStore(STORE_NAME).put(hydrated);
              tx.oncomplete = () => resolve();
              tx.onerror = () => resolve();
            });
          } catch {
            // ignore
          }
          return hydrated;
        }
      }
    } catch {
      // ignore
    }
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
  if (isDevServerAvailable()) {
    void fetch(`/__diaflex/storage/pdf-files/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }).catch(() => {});
  }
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

/** Pushes any locally cached IndexedDB PDFs up to the shared dev server store. */
export async function syncLocalPdfFilesToServer(): Promise<void> {
  if (!isDevServerAvailable()) return;
  try {
    const db = await openDb();
    const items = await new Promise<StoredPdfFile[]>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredPdfFile[]) ?? []);
      req.onerror = () => resolve([]);
    });
    for (const item of items) {
      if (item && item.id && item.data) {
        await putPdfToServer(item);
      }
    }
  } catch {
    // ignore
  }
}
