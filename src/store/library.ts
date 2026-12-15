import type { LibraryItem, LibraryItems } from '@excalidraw/excalidraw/types';

const name = 'diaflex.library.v1';
let db: Promise<IDBDatabase> | undefined;
function database() {
  return db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('library');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readLocalLibrary(): Promise<LibraryItems> {
  const store = await database();
  return new Promise((resolve, reject) => {
    const req = store.transaction('library').objectStore('library').get('items');
    req.onsuccess = () => resolve(req.result ?? []);
    req.onerror = () => reject(req.error);
  });
}

export const sharedLibraryEnabled = !!import.meta.env?.DIAFLEX_SHARED_LIBRARY;
const endpoint = '/__diaflex/storage/library';
type Collection = { collection?: string; revision: number; libraryItems: LibraryItems };

async function getCollection(): Promise<Collection> {
  const response = await fetch(endpoint);
  if (!response.ok) throw new Error('Cannot read shared library');
  return response.json();
}

async function changeCollection(current: Collection, merge: (items: LibraryItems) => LibraryItems) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const libraryItems = merge(current.libraryItems);
    if (libraryItems === current.libraryItems) return { ...current, added: 0 };
    const response = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: current.revision, libraryItems }),
    });
    if (response.status === 409) {
      current = await response.json();
      continue;
    }
    if (!response.ok) throw new Error('Cannot save shared library');
    const { collection } = await response.json();
    return { collection, libraryItems, revision: current.revision + 1, added: libraryItems.length - current.libraryItems.length };
  }
  throw new Error('Library busy, try again');
}

// Preserve the old browser copy. Once migrated to this collection, do not
// resurrect intentionally deleted items when another tab opens.
let migrated: Promise<void> | undefined;
async function migrate() {
  const local = await readLocalLibrary();
  if (!local.length) return;
  const current = await getCollection();
  const marker = name + '.migrated';
  if (current.collection && localStorage.getItem(marker) === current.collection) return;
  const result = await changeCollection(current, items => {
    const ids = new Set(items.map(item => item.id));
    const extra = local.filter(item => !ids.has(item.id));
    return extra.length ? [...items, ...extra] : items;
  });
  if (result.collection) localStorage.setItem(marker, result.collection);
}

async function shared() {
  await (migrated ??= migrate().catch(error => { migrated = undefined; throw error; }));
  return getCollection();
}

export async function readLibrary(): Promise<LibraryItems> {
  return sharedLibraryEnabled ? (await shared()).libraryItems : readLocalLibrary();
}

// Excalidraw serializes load(source=save) and save. Only apply the delta
// from that pair when another profile adds or removes items in between.
let base: Collection | undefined;
// Keep library packs out of workspace snapshots, undo history and page saves.
export const libraryAdapter = {
  async load({ source }: { source: string }) {
    if (!sharedLibraryEnabled) return { libraryItems: await readLocalLibrary() };
    const current = await shared();
    if (source === 'save') base = current;
    return { libraryItems: current.libraryItems };
  },
  async save({ libraryItems }: { libraryItems: LibraryItems }) {
    if (sharedLibraryEnabled) {
      if (!base) throw new Error('Missing library snapshot');
      const before = new Set(base.libraryItems.map(i => i.id));
      const after = new Set(libraryItems.map(i => i.id));
      const added = libraryItems.filter(i => !before.has(i.id));
      const removed = new Set([...before].filter(id => !after.has(id)));
      if (added.length || removed.size) await changeCollection(base, current => {
        const ids = new Set(current.map(i => i.id));
        return [...added.filter(i => !ids.has(i.id)), ...current.filter(i => !removed.has(i.id))];
      });
      return;
    }
    const store = await database();
    await new Promise<void>((resolve, reject) => {
      const tx = store.transaction('library', 'readwrite');
      tx.objectStore('library').put(libraryItems, 'items');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    notifyLibrary();
  },
};

function notifyLibrary() {
  const channel = new BroadcastChannel(name);
  channel.postMessage('refresh');
  channel.close();
}

// Read and merge in one transaction, including when the catalog returns in another tab.
export async function importLibrary(file: Blob) {
  const { loadLibraryFromBlob, mergeLibraryItems } = await import('@excalidraw/excalidraw');
  const incoming = await loadLibraryFromBlob(file, 'published');
  if (!incoming.length) throw new Error('Empty library');
  const merge = (current: LibraryItems) => {
    const ids = new Set(current.map(item => item.id));
    const fresh = incoming.filter(item => {
      if (ids.has(item.id)) return false;
      ids.add(item.id);
      return true;
    });
    const merged = mergeLibraryItems(current, fresh);
    return merged.length === current.length ? current : merged;
  };
  if (sharedLibraryEnabled) return (await changeCollection(await shared(), merge)).added;
  const store = await database();
  const added = await new Promise<number>((resolve, reject) => {
    const tx = store.transaction('library', 'readwrite');
    const table = tx.objectStore('library');
    const req = table.get('items');
    let count = 0;
    req.onsuccess = () => {
      const current: LibraryItems = req.result ?? [];
      const merged = merge(current);
      count = merged.length - current.length;
      if (count) table.put(merged, 'items');
    };
    tx.oncomplete = () => resolve(count);
    tx.onabort = () => reject(tx.error);
  });
  if (added) notifyLibrary();
  return added;
}

export function watchLibrary(refresh: (items: LibraryItems) => void) {
  if (sharedLibraryEnabled) {
    const sync = () => void readLibrary().then(refresh).catch(console.error);
    import.meta.hot?.on('diaflex:library', sync);
    import.meta.hot?.on('vite:ws:connect', sync);
    window.addEventListener('focus', sync);
    return () => {
      import.meta.hot?.off('diaflex:library', sync);
      import.meta.hot?.off('vite:ws:connect', sync);
      window.removeEventListener('focus', sync);
    };
  }
  const channel = new BroadcastChannel(name);
  channel.onmessage = () => void readLibrary().then(refresh);
  return () => channel.close();
}

export function searchLibrary(items: LibraryItems, query: string) {
  const terms = query.toLowerCase().split(/\s+/);
  return items.flatMap(item => {
    const labels = item.elements.flatMap(el => el.type === 'text' ? [el.text] : []);
    const kinds = [...new Set(item.elements.map(el => el.type))];
    const title = item.name || labels.join(' ') || kinds.join(', ');
    const catalog = (item as LibraryItem & { catalog?: { name: string } }).catalog;
    const text = [item.id, title, catalog?.name, ...labels, ...kinds].join(' ').toLowerCase();
    return terms.every(t => text.includes(t)) ? [{ id: item.id, title, count: item.elements.length }] : [];
  });
}

/** Preserve native geometry, including rotated groups, points and bound labels.
 * Drop references to elements outside the saved item and regenerate z-order. */
export function copyItem(item: LibraryItem, dx: number, dy: number) {
  const ids = new Map(item.elements.map(el => [el.id, crypto.randomUUID()]));
  const groups = new Map<string, string>();
  return item.elements.map(el => {
    const copy = structuredClone(el) as Record<string, unknown>;
    delete copy.index;
    copy.id = ids.get(el.id);
    copy.x = el.x + dx;
    copy.y = el.y + dy;
    copy.frameId = el.frameId && ids.get(el.frameId) || null;
    copy.groupIds = el.groupIds.map(id => {
      if (!groups.has(id)) groups.set(id, crypto.randomUUID());
      return groups.get(id);
    });
    if (el.type === 'text') copy.containerId = el.containerId && ids.get(el.containerId) || null;
    copy.boundElements = el.boundElements?.filter(b => ids.has(b.id)).map(b => ({ ...b, id: ids.get(b.id) })) ?? null;
    if (el.type === 'arrow') {
      for (const key of ['startBinding', 'endBinding'] as const) {
        const binding = el[key];
        const elementId = binding && ids.get(binding.elementId);
        copy[key] = elementId ? { ...binding, elementId } : null;
      }
    }
    return copy;
  });
}
