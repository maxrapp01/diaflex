import { useCallback } from 'react';
import { useWorkspace } from '../store/workspaceStore';
import { isCanvas, type CanvasView } from '../utils/sketchTabs';

// Preserve the page ID as the durable destination. The first block determines how to open it.
export function useCanvasDrill(pageId: string, paneId: string, block: CanvasView, lightbox = false) {
  const { state, setActiveSketchTab, setHoveredLinkPageId, closeLightbox, openPage } = useWorkspace();
  return useCallback((target: string, newPane: boolean) => {
    const page = state.pages[target];
    if (!page) return;
    if (lightbox) closeLightbox();
    setHoveredLinkPageId(null);
    const first = page.blocks[0];
    const focusedBlockId = isCanvas(first) ? first.id : undefined;
    if (focusedBlockId) setActiveSketchTab(focusedBlockId, 'main');
    const source = state.panes.find(p => p.id === paneId);
    const ancestors = source?.pageId === pageId && source.focusedBlockId === block.id
      ? source.diagramTrail ?? [] : [];
    const origin = { pageId, blockId: block.id, tabId: block.activeTab.id };
    const route = [...ancestors, origin];
    const loop = route.findIndex(step => step.pageId === target && step.blockId === focusedBlockId);
    openPage(target, {
      newPane, sourcePaneId: paneId, focusedBlockId, sourceCanvas: { ...origin, lightbox },
      diagramTrail: focusedBlockId ? route.slice(0, loop < 0 ? route.length : loop) : undefined,
    });
  }, [block.id, block.activeTab.id, pageId, paneId, state.pages, state.panes, lightbox, closeLightbox,
    openPage, setActiveSketchTab, setHoveredLinkPageId]);
}
