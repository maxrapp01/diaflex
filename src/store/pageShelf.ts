import { mapLeafBlocks } from '../utils/pageBlocks.ts';
import { mapDiagrams, unlinkDeletedChildren } from '../utils/sketchTabs.ts';
import type { PageItem, WorkspaceState } from '../types/model';

export const DAY = 86_400_000;
export const TRASH_DAYS = 30;

export function shelve(state: WorkspaceState, id: string, trash: boolean, now = Date.now()): WorkspaceState {
  if (!state.pages[id]) return state;
  const pages = { ...state.pages };
  const branch: Record<string, PageItem> = {};
  const children = new Map<string, string[]>();
  for (const page of Object.values(pages)) {
    if (!page.parentId) continue;
    const siblings = children.get(page.parentId) ?? [];
    siblings.push(page.id);
    children.set(page.parentId, siblings);
  }
  const queue = [id];
  for (const key of queue) {
    if (!pages[key]) continue;
    branch[key] = pages[key];
    delete pages[key];
    queue.push(...children.get(key) ?? []);
  }
  const pins = state.pinnedPageIds ?? [];
  const item = { id, pages: branch, pin: pins.indexOf(id), expires: trash ? now + TRASH_DAYS * DAY : undefined };
  return {
    ...state, pages, shelf: [item, ...state.shelf ?? []],
    pinnedPageIds: pins.filter(key => !branch[key]),
    panes: state.panes.map(p => p.pageId && branch[p.pageId]
      ? { ...p, pageId: null, focusedBlockId: undefined, history: undefined, historyIndex: undefined, historyKeys: undefined }
      : p),
  };
}

export function restoreBranch(state: WorkspaceState, id: string, now = Date.now()): WorkspaceState {
  const item = state.shelf?.find(b => b.id === id);
  if (!item || (item.expires !== undefined && item.expires <= now)) return state;
  const root = item.pages[id];
  const parent = root.parentId;
  // A separately shelved ancestor must be restored first. If it expired,
  // keep this branch recoverable at the top level.
  if (parent && state.shelf?.some(b => b.pages[parent])) return state;
  const pages = { ...state.pages, ...item.pages };
  if (parent && !state.pages[parent]) pages[id] = { ...root, parentId: null };
  const pins = [...state.pinnedPageIds ?? []];
  if (item.pin >= 0) pins.splice(item.pin, 0, id);
  return {
    ...state, pages, pinnedPageIds: pins, shelf: state.shelf?.filter(b => b !== item),
    expandedPageIds: parent ? { ...state.expandedPageIds, [parent]: true } : state.expandedPageIds,
  };
}

export function expireTrash(state: WorkspaceState, now = Date.now()): WorkspaceState {
  const expired = state.shelf?.filter(b => b.expires !== undefined && b.expires <= now);
  if (!expired?.length) return state;
  const ids = new Set(expired.flatMap(b => Object.keys(b.pages)));

  // Keep the link through the recovery period. Only free a drill-down slot
  // once its child can no longer be restored.
  const unlink = <T extends { drillDownPageId?: string }>(item: T) =>
    item.drillDownPageId && ids.has(item.drillDownPageId) ? { ...item, drillDownPageId: undefined } : item;
  const clean = (pages: WorkspaceState['pages']) => Object.fromEntries(Object.values(pages).map(page => {
    const blocks = mapLeafBlocks(page.blocks, block => mapDiagrams(unlinkDeletedChildren(block, ids), diagram => ({
      ...diagram, nodes: diagram.nodes.map(unlink), subgraphs: diagram.subgraphs.map(unlink),
    })));
    const concept = page.concept && { ...page.concept,
      links: page.concept.links.filter(edge => !ids.has(edge.target)),
      sourcePageIds: page.concept.sourcePageIds.filter(id => !ids.has(id)),
    };
    return [page.id, { ...page, blocks, concept }];
  }));
  return {
    ...state, pages: clean(state.pages),
    shelf: state.shelf?.filter(b => !expired.includes(b)).map(b => ({ ...b, pages: clean(b.pages) })),
  };
}
