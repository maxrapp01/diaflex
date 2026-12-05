import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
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
  const { state, lightboxTarget, closeLightbox } = useWorkspace();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const page = lightboxTarget ? state.pages[lightboxTarget.pageId] : undefined;
  const rawBlock = page && lightboxTarget ? findBlockById(page.blocks, lightboxTarget.blockId) : undefined;
  const block = rawBlock && (rawBlock.type === 'diagram' || rawBlock.type === 'sketch') ? rawBlock : undefined;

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
      aria-labelledby={block?.type === 'sketch' ? undefined : 'lightbox-diagram-title'}
      aria-label={block?.type === 'sketch' ? block.title || 'Sketch' : undefined}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      {page && block && (block.type === 'diagram' || block.type === 'sketch') && lightboxTarget && (
        <>
          {/* Sketches skip this header: their toolbar (tabs + close button) is the top row */}
          {block.type === 'diagram' && (
          <div className="lightbox-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{page.title}</span>
              <span style={{ color: 'var(--text-muted)' }}>/</span>
              <h1 id="lightbox-diagram-title" style={{ margin: 0, fontSize: 13.5, fontWeight: 650 }}>
                {block.title}
              </h1>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Click outside or <kbd>Esc</kbd> to close
              </span>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close overlay"
                onClick={() => dialogRef.current?.close()}
              >
                <X size={15} />
              </button>
            </div>
          </div>
          )}
          <div className="lightbox-body">
            {block.type === 'diagram' ? (
              <DiagramEditor
                pageId={page.id}
                block={block}
                paneId={lightboxTarget.paneId}
                focused
                inLightbox
                onToggleFocus={() => dialogRef.current?.close()}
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
