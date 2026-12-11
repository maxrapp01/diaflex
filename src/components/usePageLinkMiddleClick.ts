import { useEffect, useRef } from 'react';
import { useWorkspace } from '../store/workspaceStore';
import { pageIdAtPoint } from '../utils/pageLinkClicks';

/**
 * Middle-click on any page link opens that page in the target pane (or, with no target
 * pane, in a new pane beside, filling an empty pane first). Plain clicks are untouched.
 */
export function usePageLinkMiddleClick(): void {
  const ws = useWorkspace();
  const wsRef = useRef(ws);
  wsRef.current = ws;

  useEffect(() => {
    const resolve = (e: MouseEvent): string | null => {
      if (e.button !== 1 || !(e.target instanceof Element)) return null;
      return pageIdAtPoint(e.target, e.clientX, e.clientY, wsRef.current.state);
    };

    // Stop the browser's middle-click autoscroll and any canvas pan before it starts
    const onPointerDown = (e: PointerEvent) => {
      if (!resolve(e)) return;
      e.preventDefault();
      e.stopPropagation();
    };

    const onAuxClick = (e: MouseEvent) => {
      const pageId = resolve(e);
      if (!pageId) return;
      e.preventDefault();
      e.stopPropagation();
      const c = wsRef.current;
      const fromLightbox = (e.target as Element).closest('dialog.diagram-lightbox');
      if (fromLightbox) c.closeLightbox();
      const sourcePaneId =
        (e.target as Element).closest<HTMLElement>('[data-pane-id]')?.dataset.paneId ??
        c.lightboxTarget?.paneId ??
        c.state.activePaneId;
      const target = c.state.targetPaneId;
      if (target && c.state.panes.some((p) => p.id === target)) {
        c.openPage(pageId, { inPaneId: target, keepActive: true });
      } else {
        c.openPage(pageId, { newPane: true, sourcePaneId, keepActive: true });
      }
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('auxclick', onAuxClick, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('auxclick', onAuxClick, true);
    };
  }, []);
}
