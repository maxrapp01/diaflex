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

export async function readLibrary(): Promise<LibraryItems> {
  const store = await database();
  return new Promise((resolve, reject) => {
    const req = store.transaction('library').objectStore('library').get('items');
    req.onsuccess = () => resolve(req.result ?? []);
    req.onerror = () => reject(req.error);
  });
}

// Keep library packs out of workspace snapshots, undo history and page saves.
export const libraryAdapter = {
  async load() { return { libraryItems: await readLibrary() }; },
  async save({ libraryItems }: { libraryItems: LibraryItems }) {
    const store = await database();
    await new Promise<void>((resolve, reject) => {
      const tx = store.transaction('library', 'readwrite');
      tx.objectStore('library').put(libraryItems, 'items');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    const channel = new BroadcastChannel(name);
    channel.postMessage('refresh');
    channel.close();
  },
};

export function watchLibrary(refresh: (items: LibraryItems) => void) {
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
    const text = [item.id, title, ...labels, ...kinds].join(' ').toLowerCase();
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
