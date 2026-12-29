import type { CanvasBlock, CanvasTab, DiagramData, LeafBlock, PageBlock, SketchData } from '../types/model';

export const MAIN_SKETCH_TAB_ID = 'main';
export const newSketchTabId = () => `tab-${crypto.randomUUID().slice(0, 8)}`;

export function isCanvas(block?: PageBlock): block is CanvasBlock {
  return block?.type === 'scene' || block?.type === 'diagram' || block?.type === 'sketch';
}

// The first canvas stays inline for compatibility with existing pages and saved sketch tabs.
export function listCanvasTabs(block: CanvasBlock): CanvasTab[] {
  const main = { id: MAIN_SKETCH_TAB_ID, title: block.mainTabTitle?.trim() || block.title || 'Main' };
  return [
    block.type === 'scene' ? { ...main, scene: block.scene } : block.type === 'diagram' ? { ...main, diagram: block.diagram } : { ...main, sketch: block.sketch },
    ...(block.tabs ?? []),
  ];
}

export function findCanvasTab(block: CanvasBlock, ref = MAIN_SKETCH_TAB_ID): CanvasTab | undefined {
  const tabs = listCanvasTabs(block);
  const needle = ref.trim().toLowerCase();
  return tabs.find((t) => t.id === ref) ?? tabs.find((t) => t.title.trim().toLowerCase() === needle);
}

export function getSketchTabData(block: CanvasBlock, tabId?: string): SketchData {
  const tab = findCanvasTab(block, tabId);
  return tab && 'sketch' in tab ? tab.sketch : { elements: [] };
}

export function withTabData(block: CanvasBlock, tabId: string, data: { scene: import('../scene/scene').Scene } | { sketch: SketchData } | { diagram: DiagramData }): CanvasBlock {
  // A stale editor callback must never write into the main tab after its tab is deleted.
  const tab = listCanvasTabs(block).find((t) => t.id === tabId);
  if (!tab || ('scene' in data) !== ('scene' in tab) || ('diagram' in data) !== ('diagram' in tab)) return block;
  if (tabId === MAIN_SKETCH_TAB_ID) return { ...block, ...data };
  return { ...block, tabs: block.tabs?.map((t) => t.id === tabId ? { ...t, ...data } : t) };
}

/** Deleting main promotes its neighbor to the fixed main ID. */
export function tabAfterDelete(block: CanvasBlock, deleted: string, open = MAIN_SKETCH_TAB_ID): string {
  const tabs = block.tabs ?? [];
  if (deleted === MAIN_SKETCH_TAB_ID) return open === tabs[0]?.id ? MAIN_SKETCH_TAB_ID : open;
  if (open !== deleted) return open;
  const index = tabs.findIndex(tab => tab.id === deleted);
  if (index < 0) return MAIN_SKETCH_TAB_ID;
  return tabs[index + 1]?.id ?? tabs[index - 1]?.id ?? MAIN_SKETCH_TAB_ID;
}

export function mapDiagrams(block: LeafBlock, fn: (diagram: DiagramData) => DiagramData): LeafBlock {
  if (!isCanvas(block)) return block;
  const main = block.type === 'diagram' ? { ...block, diagram: fn(block.diagram) } : block;
  if (!block.tabs?.some((t) => 'diagram' in t)) return main;
  return { ...main, tabs: block.tabs.map((t) => 'diagram' in t ? { ...t, diagram: fn(t.diagram) } : t) };
}

export type CanvasView = CanvasBlock & { activeTab: CanvasTab; allTabs: CanvasTab[] };

export function canvasView(block: CanvasBlock, activeId?: string): CanvasView {
  const allTabs = listCanvasTabs(block);
  const activeTab = allTabs.find((t) => t.id === activeId) ?? allTabs[0];
  const base = { id: block.id, title: block.title, height: block.height, allTabs, activeTab };
  return 'scene' in activeTab ? { ...base, type: 'scene', scene: activeTab.scene }
    : 'diagram' in activeTab
    ? { ...base, type: 'diagram', diagram: activeTab.diagram }
    : { ...base, type: 'sketch', sketch: activeTab.sketch };
}

/** Free a nested shape for reuse when its linked child is deleted. */
export function unlinkDeletedChildren(block: LeafBlock, removed: Set<string>): LeafBlock {
  if (!isCanvas(block)) return block;
  let next = block;
  for (const tab of listCanvasTabs(block)) {
    if ('scene' in tab && tab.scene.objects.some(o => o.drillDownPageId && removed.has(o.drillDownPageId))) {
      const objects = tab.scene.objects.map(o => o.drillDownPageId && removed.has(o.drillDownPageId)
        ? { ...o, drillDownPageId: undefined } : o);
      next = withTabData(next, tab.id, { scene: { ...tab.scene, objects } });
    }
    if (!('sketch' in tab)) continue;
    let changed = false;
    const elements = tab.sketch.elements.map(el => {
      if (typeof el.link !== 'string' || !el.link.startsWith('diaflex://') ||
          !removed.has(el.link.slice('diaflex://'.length))) return el;
      changed = true;
      return { ...el, link: null, version: Number(el.version ?? 0) + 1 };
    });
    if (changed) next = withTabData(next, tab.id, { sketch: { ...tab.sketch, elements } });
  }
  return next;
}
