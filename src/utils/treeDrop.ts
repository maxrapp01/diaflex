import type { WorkspaceState } from '../types/model';

type SectionDrop = { section: 'pinned' | 'pages' };
type RowDrop = { id: string; position: 'before' | 'inside' | 'after' };
export type TreeDrop = RowDrop | SectionDrop;

export function rowDrop(id: string, fraction: number): RowDrop {
  return { id, position: fraction < 0.3 ? 'before' : fraction > 0.7 ? 'after' : 'inside' };
}

export function validTreeDrop(pages: WorkspaceState['pages'], id: string, drop: TreeDrop) {
  if (!pages[id]) return false;
  if ('section' in drop) return true;
  const seen = new Set([id]);
  let current = pages[drop.id];
  while (current) {
    if (seen.has(current.id)) return false;
    seen.add(current.id);
    if (!current.parentId) return true;
    current = pages[current.parentId];
  }
  return false;
}

// Only roots can be pinned. Children of a pinned root use ordinary sibling order.
export function moveInTree(state: WorkspaceState, id: string, drop: TreeDrop, now = Date.now()): WorkspaceState {
  if (!validTreeDrop(state.pages, id, drop)) return state;
  const page = state.pages[id];
  const pins = state.pinnedPageIds ?? [];
  const sibling = 'position' in drop && drop.position !== 'inside' ? drop : null;
  const parentId = 'section' in drop ? null : sibling ? state.pages[drop.id].parentId : drop.id;
  const pin = !parentId && ('section' in drop ? drop.section === 'pinned' : pins.includes(drop.id));
  const order = pin ? pins : Object.values(state.pages)
    .filter(p => p.parentId === parentId && !pins.includes(p.id))
    .sort((a, b) => a.order - b.order).map(p => p.id);
  const siblings = order.filter(key => key !== id);
  const index = sibling ? siblings.indexOf(sibling.id) + Number(sibling.position === 'after') : siblings.length;
  if (order.indexOf(id) === index) return state;

  siblings.splice(index, 0, id);
  const pages = { ...state.pages };
  if (!pin) {
    siblings.forEach((key, order) => {
      if (pages[key].order !== order) pages[key] = { ...pages[key], order };
    });
  }
  pages[id] = { ...pages[id], parentId, updatedAt: now };
  return {
    ...state,
    pages,
    pinnedPageIds: pin ? siblings : pins.filter(key => key !== id),
    expandedPageIds: parentId ? { ...state.expandedPageIds, [parentId]: true } : state.expandedPageIds,
  };
}
