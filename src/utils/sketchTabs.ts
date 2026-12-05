import type { SketchBlock, SketchData, SketchTab } from '../types/model';

/** Id of the main (first) tab of every sketch block; its drawing lives in `block.sketch` */
export const MAIN_SKETCH_TAB_ID = 'main';
export const DEFAULT_MAIN_TAB_TITLE = 'Main';

export const newSketchTabId = () => `tab-${crypto.randomUUID().slice(0, 8)}`;

/** All tabs of a sketch block in display order, the main tab first */
export function listSketchTabs(block: SketchBlock): SketchTab[] {
  return [
    {
      id: MAIN_SKETCH_TAB_ID,
      title: block.mainTabTitle?.trim() || DEFAULT_MAIN_TAB_TITLE,
      sketch: block.sketch,
    },
    ...(block.tabs ?? []),
  ];
}

/** Finds a tab by id or (case-insensitive) title. Returns undefined when nothing matches. */
export function findSketchTab(block: SketchBlock, ref: string | undefined | null): SketchTab | undefined {
  if (!ref) return undefined;
  const tabs = listSketchTabs(block);
  const needle = ref.trim().toLowerCase();
  return (
    tabs.find((t) => t.id === ref) ??
    tabs.find((t) => t.title.trim().toLowerCase() === needle)
  );
}

/** The drawing of a tab (falls back to the main tab for unknown ids) */
export function getSketchTabData(block: SketchBlock, tabId: string | undefined | null): SketchData {
  if (!tabId || tabId === MAIN_SKETCH_TAB_ID) return block.sketch;
  return block.tabs?.find((t) => t.id === tabId)?.sketch ?? block.sketch;
}

/** Returns a copy of the block with one tab's drawing replaced */
export function withSketchTabData(block: SketchBlock, tabId: string | undefined | null, sketch: SketchData): SketchBlock {
  if (!tabId || tabId === MAIN_SKETCH_TAB_ID || !block.tabs?.some((t) => t.id === tabId)) {
    return { ...block, sketch };
  }
  return { ...block, tabs: block.tabs.map((t) => (t.id === tabId ? { ...t, sketch } : t)) };
}
