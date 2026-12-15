import { readScene, type Shape, type Scene } from './scene.ts';

export const components: Shape[] = [
  { id: 'Box', type: 'box', size: [1.6, 1.2, 1.2] },
  { id: 'Sphere', type: 'sphere', size: [1.4, 1.4, 1.4], color: '#eb8156' },
  { id: 'Tensor', type: 'tensor', shape: [4, 3, 2], color: '#189c92' },
  { id: 'Vector', type: 'vector', vector: [2, 1, 0], color: '#d6476a' },
  { id: 'Surface', type: 'surface', height: '0.45*sin(x*2)*cos(z*2)' },
  { id: 'Helix', type: 'path', point: ['cos(i/5)', 'i/20-1.5', 'sin(i/5)'], count: 64, color: '#a65be3' },
  { id: 'Label', type: 'label', label: 'Label' },
];

// Save a portable object without references to its original page or sliders.
export function preset(o: Shape, data: Scene): Shape {
  const values = new Map(data.sliders?.map((s) => [s.id, s.value]));
  const freeze = (s: string) =>
    s.replace(/\b[a-zA-Z_]\w*\b/g, (id) => (values.has(id) ? '(' + values.get(id) + ')' : id));
  const bind = (s: string | number) => (typeof s === 'string' ? freeze(s) : s);
  return {
    ...o,
    id: 'saved-' + crypto.randomUUID().slice(0, 8),
    position: undefined,
    at: undefined,
    drillDownPageId: undefined,
    height: o.height && freeze(o.height),
    visible: o.visible === undefined ? undefined : bind(o.visible),
    highlight: o.highlight?.map((h) => ({ ...h, x: h.x && bind(h.x), y: h.y && bind(h.y), z: h.z && bind(h.z) })),
    point: o.point?.map(bind) as Shape['point'],
    vector: o.vector?.map(bind) as Shape['vector'],
  };
}

const storageKey = 'diaflex.scene.library.v1';
export function loadPresets(): Shape[] {
  return readScene({ objects: JSON.parse(localStorage.getItem(storageKey) ?? '[]') }).objects;
}

export function readLibrary(): Shape[] {
  try {
    return loadPresets();
  } catch {
    return [];
  }
}
export function writeLibrary(objects: Shape[]) {
  // Presets are standalone objects. Unbound slider references would break in another document.
  loadPresets(); // Never overwrite unreadable storage with the editor's empty fallback.
  readScene({ objects });
  localStorage.setItem(storageKey, JSON.stringify(objects));
  window.dispatchEvent(new Event('diaflex:scene-library'));
}

export function watchPresets(refresh: () => void) {
  function changed(e: StorageEvent) {
    if (e.key === storageKey || e.key === null) refresh();
  }
  window.addEventListener('storage', changed);
  window.addEventListener('diaflex:scene-library', refresh);
  return () => {
    window.removeEventListener('storage', changed);
    window.removeEventListener('diaflex:scene-library', refresh);
  };
}

export function savePreset(data: Scene, objectId: string) {
  const object = data.objects.find((o) => o.id === objectId);
  if (!object) throw Error('Choose an existing scene objectId.');
  const item = preset(object, data);
  writeLibrary([...loadPresets(), item]);
  return item;
}

export function insertPreset(data: Scene, id: string, position?: unknown) {
  const item = [...components, ...loadPresets()].find((o) => o.id === id);
  if (!item) throw Error('Choose a preset id from listScenePresets.');
  const objectId = item.type + '-' + crypto.randomUUID().slice(0, 8);
  if (position === undefined) {
    const occupied = new Set(data.objects.map((o) => (o.position ?? [0, 0, 0]).join()));
    let n = 0;
    while (occupied.has([n * 0.65, n * 0.4, 0].join())) n++;
    position = [n * 0.65, n * 0.4, 0];
  }
  const object = { ...item, id: objectId, position, drillDownPageId: undefined };
  return { objectId, scene: readScene({ ...data, objects: [...data.objects, object] }) };
}
