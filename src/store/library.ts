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
  return updateLibrary(merge);
}

async function updateLibrary(merge: (items: LibraryItems) => LibraryItems) {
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
      if (merged !== current) table.put(merged, 'items');
    };
    tx.oncomplete = () => resolve(count);
    tx.onabort = () => reject(tx.error);
  });
  notifyLibrary();
  return added;
}

/** The chosen shapes with everything that belongs to them: labels, and the rest of their group. */
export function shapesToSave(elements: readonly Shape[], ids?: string[]) {
  const live = elements.filter(el => !el.isDeleted);
  if (!ids?.length) return live;
  const missing = ids.filter(id => !live.some(el => el.id === id));
  if (missing.length) throw new Error(`No shape with ID ${missing.join(', ')} in this sketch. Read the IDs with: pnpm diaflex tab.`);
  const wanted = new Set(ids);
  const groups = new Set(live.flatMap(el => wanted.has(el.id) ? el.groupIds.slice(-1) : []));
  for (const el of live) if (el.groupIds.some(id => groups.has(id))) wanted.add(el.id);
  return live.filter(el => wanted.has(el.id) || (el.type === 'text' && el.containerId && wanted.has(el.containerId)));
}

/** Save shapes from a sketch as a named item, which the reader sees in the editor's library too. */
export async function saveItem(title: string, elements: readonly Shape[], replace = false) {
  if (!elements.length) throw new Error('There are no shapes to save.');
  if (elements.some(el => el.type === 'image')) throw new Error('Library items cannot hold images. Choose the drawn shapes with --ids.');
  const item = {
    id: crypto.randomUUID(), status: 'unpublished' as const, created: Date.now(), name: title,
    // A page link belongs to the sketch it came from.
    elements: elements.map(el => ({ ...structuredClone(el), link: null })),
  } as LibraryItem;
  const own = (other: LibraryItem) => !('catalog' in other) && other.name?.trim().toLowerCase() === title.toLowerCase();
  let replaced = 0;
  await updateLibrary(items => {
    const same = items.filter(own);
    if (same.length && !replace) throw new Error(`"${title}" is already saved (${same[0].id}). Use another name, or --replace to update it.`);
    replaced = same.length;
    return [item, ...items.filter(other => !own(other))];
  });
  return { id: item.id, title, count: elements.length, ...(replaced ? { replaced: true } : {}) };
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
    return terms.every(t => text.includes(t))
      ? [{ id: item.id, title, count: item.elements.length, ...(catalog ? { pack: catalog.name } : {}), ...(labels.length ? { labels: labels.join(' ') } : {}) }] : [];
  });
}

/** Preserve native geometry, including rotated groups, points and bound labels.
 * Drop references to elements outside the saved item and regenerate z-order.
 * Scaling keeps the proportions of strokes, text, corners and bindings. */
export function copyItem(item: Pick<LibraryItem, 'elements'>, dx: number, dy: number, scale = 1) {
  const ids = new Map(item.elements.map(el => [el.id, crypto.randomUUID()]));
  const groups = new Map<string, string>();
  return item.elements.map(el => {
    const copy = structuredClone(el) as Record<string, unknown>;
    delete copy.index;
    copy.id = ids.get(el.id);
    copy.x = el.x * scale + dx;
    copy.y = el.y * scale + dy;
    if (scale !== 1) {
      copy.width = el.width * scale;
      copy.height = el.height * scale;
      // Hatching vanishes unless its gap, four stroke widths, is a whole number.
      copy.strokeWidth = Math.max(1, Math.round(el.strokeWidth * scale * 4)) / 4;
      if (el.roundness?.type === 3) copy.roundness = { ...el.roundness, value: (el.roundness.value ?? 32) * scale };
      if (el.type === 'text') copy.fontSize = el.fontSize * scale;
      if ('points' in el) copy.points = el.points.map(([px, py, ...rest]) => [px * scale, py * scale, ...rest]);
    }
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
        copy[key] = elementId ? { ...binding, elementId, ...(scale !== 1 ? { gap: binding.gap * scale } : {}) } : null;
      }
    }
    return copy;
  });
}

type Kit = Pick<typeof import('@excalidraw/excalidraw'), 'getCommonBounds' | 'convertToExcalidrawElements' | 'restoreElements'>;
type Shape = LibraryItem['elements'][number];
export interface Placement { title: string; elements: LibraryItem['elements']; label?: string; from?: string }

/** Text is measured once, when it is created. Before the first sketch opens the hand-drawn font
 * is not loaded yet, so the box would come out too narrow and clip the label. An export loads it. */
export async function loadLabelFont(kit: Pick<typeof import('@excalidraw/excalidraw'), 'convertToExcalidrawElements' | 'exportToCanvas'>, labels: string[]) {
  if (labels.length) await kit.exportToCanvas({ elements: kit.convertToExcalidrawElements([{ type: 'text', x: 0, y: 0, text: labels.join(' ') }]), files: null });
}

/** Lay library items out left to right. Each gets one invisible frame with a readable ID,
 * grouped with its shapes, so an arrow or a link attaches to the whole picture. */
export function placeItems(kit: Kit, items: Placement[], existing: readonly Record<string, unknown>[], opts: { size?: number; x?: number; y?: number } = {}) {
  const taken = new Set(existing.map(el => el.id));
  const parts = items.map(({ title, elements, label, from }) => {
    let shapes = kit.restoreElements(elements, null) as readonly Shape[];
    if (label) {
      // Many icons carry their own caption above or below. The new label takes its place.
      const art = shapes.filter(el => el.type !== 'text');
      if (art.length) {
        const [, top, , bottom] = kit.getCommonBounds(art);
        const inside = (el: Shape) => el.y + el.height / 2 > top && el.y + el.height / 2 < bottom;
        shapes = shapes.filter(el => el.type !== 'text' || inside(el));
      }
    }
    const [left, top, right, bottom] = kit.getCommonBounds(shapes);
    const scale = opts.size ? opts.size / Math.max(1, right - left, bottom - top) : 1;
    const base = (label || title).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'item';
    let id = base;
    for (let n = 2; taken.has(id); n++) id = base + '-' + n;
    taken.add(id);
    const caption = label ? kit.convertToExcalidrawElements(
      [{ type: 'text', id: id + '-label', text: label, x: 0, y: 0, fontSize: 20, textAlign: 'center' }], { regenerateIds: false })[0] : undefined;
    const art = { left, top, scale, width: (right - left) * scale, height: (bottom - top) * scale };
    return { id, title, from, shapes, art, caption,
      width: Math.max(art.width, caption?.width ?? 0), height: art.height + (caption ? caption.height + 8 : 0) };
  });
  const gap = 140; // room for a labelled arrow
  const old = existing.filter(el => !el.isDeleted) as unknown as Shape[];
  const bounds = old.length ? kit.getCommonBounds(old) : undefined;
  const tallest = Math.max(...parts.map(part => part.height));
  let x = opts.x ?? (bounds ? bounds[2] + gap : 0);
  const y = opts.y ?? (bounds ? (bounds[1] + bounds[3] - tallest) / 2 : 0);
  const round = (n: number) => Math.round(n * 10) / 10;
  const elements: Record<string, unknown>[] = [];
  const placed = parts.map(({ id, title, from, shapes, art, caption, width, height }) => {
    const boxTop = y + (tallest - height) / 2;
    const group = crypto.randomUUID();
    const [frame] = kit.convertToExcalidrawElements([{ type: 'rectangle', id, x, y: boxTop, width, height,
      strokeColor: 'transparent', backgroundColor: 'transparent', roughness: 0 }], { regenerateIds: false });
    const copies = copyItem({ elements: shapes }, x + (width - art.width) / 2 - art.left * art.scale, boxTop - art.top * art.scale, art.scale);
    const text = caption && { ...caption, x: x + (width - caption.width) / 2, y: boxTop + art.height + 8 };
    for (const el of [frame, ...copies, ...(text ? [text] : [])] as Record<string, unknown>[]) {
      elements.push({ ...el, groupIds: [...(el.groupIds as string[] ?? []), group] });
    }
    const spot = { id, title, ...(from ? { from } : {}), x: round(x), y: round(boxTop), width: round(width), height: round(height) };
    x += width + gap;
    return spot;
  });
  return { elements, items: placed };
}

/** One numbered picture of several items, for choosing by eye. */
export function contactSheet(kit: Kit, items: Placement[]) {
  const cell = 190, art = 120, columns = Math.min(5, items.length);
  return items.flatMap(({ title, elements }, i) => {
    const shapes = kit.restoreElements(elements, null) as readonly Shape[];
    const [left, top, right, bottom] = kit.getCommonBounds(shapes);
    const scale = art / Math.max(1, right - left, bottom - top);
    const x = i % columns * cell, y = Math.floor(i / columns) * cell;
    const name = title.length > 20 ? title.slice(0, 19) + '…' : title;
    const [text] = kit.convertToExcalidrawElements([{ type: 'text', x, y: y + art + 12, fontSize: 14, text: i + 1 + '. ' + name }]);
    return [...copyItem({ elements: shapes }, x + (art - (right - left) * scale) / 2 - left * scale,
      y + (art - (bottom - top) * scale) / 2 - top * scale, scale), text] as Record<string, unknown>[];
  });
}
