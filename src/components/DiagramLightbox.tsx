import { SceneEditor } from '../scene/SceneEditor';
import { isCanvas, canvasView } from '../utils/sketchTabs';
import React, { useEffect, useRef } from 'react';
import { useWorkspace } from '../store/workspaceStore';
import { findBlockById } from '../utils/pageBlocks';
import { DiagramEditor } from './DiagramEditor';
import { SketchEditor } from './SketchEditor';

/**
 * Full-screen blurred lightbox overlay over all panes & sidebar.
 * Uses native <dialog closedby="any"> + Safari outside-rect fallback so
 * clicking the blurred backdrop or pressing Esc closes cleanly.
 */
export const DiagramLightbox: React.FC = () => {
  const { state, activeSketchTabs, lightboxTarget, closeLightbox } = useWorkspace();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const page = lightboxTarget ? state.pages[lightboxTarget.pageId] : undefined;
  const rawBlock = page && lightboxTarget ? findBlockById(page.blocks, lightboxTarget.blockId) : undefined;
  const block = isCanvas(rawBlock) ? canvasView(rawBlock, activeSketchTabs[rawBlock.id]) : undefined;

  const isOpen = Boolean(lightboxTarget && page && block);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (isOpen && !dlg.open) {
      dlg.showModal();
    } else if (!isOpen && dlg.open) {
      dlg.close();
    }
  }, [isOpen]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    const onNativeClose = () => {
      dlg.returnValue = '';
      closeLightbox();
    };
    dlg.addEventListener('close', onNativeClose);

    let cleanupFallback: (() => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dlg.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onDown = (e: PointerEvent) => {
        if ((e.target as HTMLElement | null)?.closest('.capture-overlay, .ask-popup')) {
          pressedOutside = false;
          return;
        }
        pressedOutside = isOutside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) dlg.close();
      };
      dlg.addEventListener('pointerdown', onDown);
      dlg.addEventListener('pointerup', onUp);
      cleanupFallback = () => {
        dlg.removeEventListener('pointerdown', onDown);
        dlg.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dlg.removeEventListener('close', onNativeClose);
      cleanupFallback?.();
    };
  }, [closeLightbox]);

  return (
    <dialog
      ref={dialogRef}
      className="diagram-lightbox"
      data-page-id={lightboxTarget?.pageId}
      data-block-id={lightboxTarget?.blockId}
      aria-label={block?.title || (block?.type === 'sketch' ? 'Sketch' : block?.type === 'scene' ? '3D scene' : 'Diagram')}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      {page && block && lightboxTarget && (
        <>
          {/* No separate header: the diagram/sketch toolbar (title, tools, close) is the top row */}
          <div className="lightbox-body">
            {block.type === 'scene' ? (
              <SceneEditor pageId={page.id} block={block} paneId={lightboxTarget.paneId} focused
                onToggleFocus={() => dialogRef.current?.close()} onCloseLightbox={() => dialogRef.current?.close()} />
            ) : block.type === 'diagram' ? (
              <DiagramEditor
                key={block.id + block.activeTab.id}
                pageId={page.id}
                block={block}
                paneId={lightboxTarget.paneId}
                focused
                inLightbox
                onToggleFocus={() => dialogRef.current?.close()}
                onCloseLightbox={() => dialogRef.current?.close()}
              />
            ) : (
              <SketchEditor
                pageId={page.id}
                block={block}
                paneId={lightboxTarget.paneId}
                focused
                inLightbox
                onToggleFocus={() => dialogRef.current?.close()}
                onCloseLightbox={() => dialogRef.current?.close()}
              />
            )}
          </div>
        </>
      )}
    </dialog>
  );
};
