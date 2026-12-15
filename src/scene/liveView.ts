import type { Scene } from './scene';

export type LiveSceneView = {
  camera?: Scene['camera'];
  frame: number;
  playing: boolean;
  sliders: Record<string, number>;
  selectedId?: string;
  objects?: { id: string; position: number[]; rotation: number[]; hidden?: true }[];
};

// Read on demand. A lightbox and two panes can all show the same document from different angles.
const views = new Set<{ pane: string; block: string; tab: string; full: boolean; read: () => LiveSceneView | undefined }>();

export function trackSceneView(view: Parameters<typeof views.add>[0]) {
  views.add(view);
  return () => { views.delete(view); };
}

export function liveSceneView(blockId: string, paneId?: string, full = false) {
  const view = [...views].find(v => v.block === blockId && v.full === full && (full || !paneId || paneId === v.pane));
  const snapshot = view?.read();
  return snapshot && view ? { ...snapshot, tabId: view.tab, paneId: view.pane } : undefined;
}
