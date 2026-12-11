import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { overlayHost } from '../notes/overlayHost';
import {
  anchorForRegion,
  cropAndBurn,
  readTextSelection,
  renderFullImage,
  type CaptureMark,
  type Rect,
} from '../notes/captureContext';
import { createNote, OPEN_CAPTURE_EVENT, TOGGLE_NOTES_PANEL_EVENT } from '../notes/notesApi';
import type { NoteIntent } from '../notes/notesTypes';
import { isAnyListenerAlive, refreshNotes, useNotesSnapshot } from '../notes/useNotes';
import { useWorkspace } from '../store/workspaceStore';
import { captureShellCanvas, prewarmScreenshot } from '../utils/viewportScreenshot';
import { AskPopup, type CaptureDraft, type DraftImages, type DraftPart } from './AskPopup';
import { CaptureOverlay, type CapturePick } from './CaptureOverlay';
import { NotesPanel } from './NotesPanel';

interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void; pageId?: string };
}

type Phase = { kind: 'idle' } | { kind: 'region'; busy: boolean } | { kind: 'ask'; draft: CaptureDraft };

/** True when a key press should be treated as a global shortcut (not typing, no modal open) */
function isShortcutTarget(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  if (el) {
    if (el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return false;
    if (el.isContentEditable) return false;
    if (el.closest('.excalidraw')) return false;
    if (el.closest('.ask-popup, .notes-panel, .capture-overlay')) return false;
  }
  // The popped-out diagram/sketch is fine to capture; other modal dialogs are not
  if (document.querySelector('dialog[open]:not(.diagram-lightbox)')) return false;
  return true;
}

export const NotesLayer: React.FC = () => {
  const ws = useWorkspace();
  const wsRef = useRef(ws);
  wsRef.current = ws;
  const snap = useNotesSnapshot();
  const listening = isAnyListenerAlive(snap);

  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const [panelOpen, setPanelOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeq = useRef(0);
  /** Window screenshot started the moment capture opens, so it is ready by the time a region is chosen */
  const shotRef = useRef<Promise<{ canvas: HTMLCanvasElement; shellRect: DOMRect }> | null>(null);

  useEffect(() => {
    const idle = window.setTimeout(prewarmScreenshot, 1500);
    return () => window.clearTimeout(idle);
  }, []);

  const pushToast = useCallback((text: string, action?: Toast['action']) => {
    const id = ++toastSeq.current;
    setToasts((t) => [...t.slice(-3), { id, text, action }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 7000 : 2600);
  }, []);

  /** Opens a page (activating its pane when already open) and scrolls the block into view */
  const reveal = useCallback((target: { pageId: string; blockId?: string; sketchTabId?: string }) => {
    const c = wsRef.current;
    if (!c.state.pages[target.pageId]) {
      pushToast('That page no longer exists');
      return;
    }
    const existing = c.state.panes.find((p) => p.pageId === target.pageId);
    if (existing) c.setActivePane(existing.id);
    else c.openPage(target.pageId);
    if (target.blockId && target.sketchTabId) c.setActiveSketchTab(target.blockId, target.sketchTabId);
    if (!target.blockId) return;
    const started = performance.now();
    const tick = () => {
      const el = document.querySelector<HTMLElement>(
        `.app-shell [data-page-id="${CSS.escape(target.pageId)}"] [data-block-id="${CSS.escape(target.blockId!)}"]`
      );
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.remove('note-flash');
        void el.offsetWidth;
        el.classList.add('note-flash');
        window.setTimeout(() => el.classList.remove('note-flash'), 1600);
        return;
      }
      if (performance.now() - started < 1500) window.setTimeout(tick, 50);
    };
    window.setTimeout(tick, 30);
  }, [pushToast]);

  const startCapture = useCallback(() => {
    if (phaseRef.current.kind !== 'idle') return;
    const c = wsRef.current;
    const textSel = readTextSelection({ state: c.state, activeSketchTabs: c.activeSketchTabs });
    if (textSel) {
      setPhase({
        kind: 'ask',
        draft: { kind: 'text', text: textSel.text, rect: textSel.rect, anchor: textSel.anchor },
      });
      return;
    }
    const shot = captureShellCanvas();
    shot.catch(() => undefined);
    shotRef.current = shot;
    setPhase({ kind: 'region', busy: false });
  }, []);

  const confirmPicks = useCallback(
    (picks: CapturePick[], marks: CaptureMark[]) => {
      const c = wsRef.current;
      const ctx = { state: c.state, activeSketchTabs: c.activeSketchTabs, lightbox: c.lightboxTarget };
      const parts: DraftPart[] = picks.map((p, i) => ({
        n: i + 1,
        rect: p.rect,
        text: p.text,
        pickedId: p.pickedId,
        label: p.label,
        anchor: anchorForRegion(ctx, p.rect),
      }));
      const shot = shotRef.current ?? captureShellCanvas();
      shotRef.current = null;
      const pending: Promise<DraftImages> = shot
        .then(async ({ canvas, shellRect }) => {
          const images = await Promise.all(parts.map((p) => cropAndBurn(canvas, shellRect, p.rect, marks)));
          let full: string | undefined;
          try {
            full = renderFullImage(canvas, shellRect, parts, marks);
          } catch {
            full = undefined;
          }
          return { images, full };
        })
        .catch((err: unknown) => {
          console.warn('[diaflex] capture failed', err);
          pushToast('Screenshot failed; the note keeps the location only');
          return { images: parts.map(() => undefined), full: undefined };
        });
      const xs = parts.map((p) => p.rect.x);
      const ys = parts.map((p) => p.rect.y);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      const union = {
        x,
        y,
        width: Math.max(...parts.map((p) => p.rect.x + p.rect.width)) - x,
        height: Math.max(...parts.map((p) => p.rect.y + p.rect.height)) - y,
      };
      const draft: CaptureDraft = {
        kind: 'region',
        rect: union,
        parts,
        pending,
        anchor: parts[0]?.anchor ?? null,
        marked: marks.length > 0,
      };
      // Open the ask box right away; thumbnails fill in when the crops are ready
      setPhase({ kind: 'ask', draft });
      void pending.then(({ images, full }) => {
        setPhase((p) =>
          p.kind === 'ask' && p.draft.pending === pending
            ? {
                kind: 'ask',
                draft: {
                  ...p.draft,
                  fullImageDataURL: full,
                  parts: p.draft.parts?.map((part, i) => ({ ...part, imageDataURL: images[i] })),
                },
              }
            : p
        );
      });
    },
    [pushToast]
  );

  const submitNote = useCallback(
    async (draft: CaptureDraft, question: string, intent: NoteIntent, status: 'queued' | 'sent') => {
      const round = (r: Rect) => ({
        x: Math.round(r.x),
        y: Math.round(r.y),
        width: Math.round(r.width),
        height: Math.round(r.height),
      });
      let parts = draft.parts ?? [];
      let full = draft.fullImageDataURL;
      if (draft.pending && parts.some((p) => !p.imageDataURL)) {
        const got = await draft.pending;
        parts = parts.map((p, i) => ({ ...p, imageDataURL: got.images[i] }));
        full = got.full;
      }
      const single = parts.length === 1 ? parts[0] : undefined;
      const text = draft.kind === 'text' ? draft.text : single?.text;
      const note = await createNote({
        question,
        intent,
        status,
        anchor: draft.anchor,
        imageDataURL: single?.imageDataURL,
        ...(parts.length > 1
          ? {
              parts: parts.map((p) => ({
                n: p.n,
                rect: round(p.rect),
                ...(p.text ? { text: p.text } : {}),
                ...(p.pickedId ? { pickedId: p.pickedId } : {}),
                ...(p.label ? { label: p.label } : {}),
                anchor: p.anchor ?? null,
                imageDataURL: p.imageDataURL,
              })),
            }
          : {}),
        ...(full ? { fullImageDataURL: full } : {}),
        capture: {
          kind: draft.kind,
          ...(text ? { text } : {}),
          ...(single?.pickedId ? { pickedId: single.pickedId } : {}),
          rect: round(draft.rect),
          viewport: { width: window.innerWidth, height: window.innerHeight },
          ...(draft.marked ? { marked: true } : {}),
        },
      });
      if (!note) return false;
      setPhase({ kind: 'idle' });
      window.getSelection()?.removeAllRanges();
      pushToast(status === 'sent' ? 'Sent to AI' : 'Queued');
      void refreshNotes();
      return true;
    },
    [pushToast]
  );

  // Space opens capture, N toggles the notes panel
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const isSpace = e.code === 'Space';
      const isN = e.key === 'n' || e.key === 'N';
      if (!isSpace && !isN) return;
      if (phaseRef.current.kind !== 'idle') return;
      if (!isShortcutTarget(e)) return;
      if (isN && e.shiftKey) return;
      e.preventDefault();
      if (isN) {
        setPanelOpen((v) => !v);
        return;
      }
      const el = e.target as HTMLElement | null;
      if (el && el.tagName === 'BUTTON') el.blur();
      startCapture();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startCapture]);

  useEffect(() => {
    const onOpenCapture = () => {
      // Let the click that triggered this finish before the overlay mounts
      window.setTimeout(startCapture, 0);
    };
    const onTogglePanel = () => setPanelOpen((v) => !v);
    window.addEventListener(OPEN_CAPTURE_EVENT, onOpenCapture);
    window.addEventListener(TOGGLE_NOTES_PANEL_EVENT, onTogglePanel);
    return () => {
      window.removeEventListener(OPEN_CAPTURE_EVENT, onOpenCapture);
      window.removeEventListener(TOGGLE_NOTES_PANEL_EVENT, onTogglePanel);
    };
  }, [startCapture]);

  // Toast when an AI answer lands
  const prevStatus = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    const prev = prevStatus.current;
    const next = new Map(snap.notes.map((n) => [n.id, n.status]));
    if (prev) {
      for (const n of snap.notes) {
        const before = prev.get(n.id);
        if (n.status === 'done' && before && before !== 'done' && n.answer) {
          const q = n.question || 'Explain this';
          pushToast(
            `Answer ready: ${q.length > 60 ? `${q.slice(0, 57)}...` : q}`,
            n.answer.pageId
              ? {
                  label: 'Open',
                  pageId: n.answer.pageId,
                  run: () =>
                    reveal({ pageId: n.answer!.pageId!, blockId: n.answer!.blockId, sketchTabId: n.answer!.sketchTabId }),
                }
              : undefined
          );
        }
      }
    }
    prevStatus.current = next;
  }, [snap.notes, pushToast, reveal]);

  return (
    <>
      {phase.kind === 'region' && (
        <CaptureOverlay
          busy={phase.busy}
          pickInput={{ state: ws.state }}
          onConfirm={(picks, m) => confirmPicks(picks, m)}
          onCancel={() => {
            shotRef.current = null;
            setPhase({ kind: 'idle' });
          }}
        />
      )}
      {phase.kind === 'ask' && (
        <AskPopup
          draft={phase.draft}
          listening={listening}
          onSubmit={(q, intent, status) => submitNote(phase.draft, q, intent, status)}
          onClose={() => setPhase({ kind: 'idle' })}
        />
      )}
      <NotesPanel
        open={panelOpen}
        onClose={() => setPanelOpen(false)}
        onReveal={reveal}
        onToast={(t) => pushToast(t)}
      />
      {toasts.length > 0 &&
        createPortal(
          <div className="note-toasts" aria-live="polite">
            {toasts.map((t) => (
              <div key={t.id} className="note-toast">
                <span>{t.text}</span>
                {t.action && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    data-page-link={t.action.pageId}
                    onClick={() => {
                      t.action!.run();
                      setToasts((all) => all.filter((x) => x.id !== t.id));
                    }}
                  >
                    {t.action.label}
                  </button>
                )}
              </div>
            ))}
          </div>,
          overlayHost()
        )}
    </>
  );
};
