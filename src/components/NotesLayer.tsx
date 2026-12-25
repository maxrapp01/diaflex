import { clearAskDraft, readCapture } from '../notes/askDraft';
import { resolvePageRef } from '../utils/pageLinks';
import { findCanvasTab, isCanvas } from '../utils/sketchTabs';
import { findBlockById } from '../utils/pageBlocks';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { overlayHost } from '../notes/overlayHost';
import {
  anchorForRegion,
  anchorForView,
  cropAndBurn,
  readTextSelection,
  renderFullImage,
  viewRect,
  type CaptureMark,
  type Rect,
} from '../notes/captureContext';
import { createNote, OPEN_ASK_EVENT, OPEN_CAPTURE_EVENT, TOGGLE_NOTES_PANEL_EVENT } from '../notes/notesApi';
import type { NoteIntent } from '../notes/notesTypes';
import { recipientFor } from '../notes/recipient';
import { refreshNotes, useNotesSnapshot } from '../notes/useNotes';
import { useWorkspace } from '../store/workspaceStore';
import { captureShellCanvas, prewarmScreenshot } from '../utils/viewportScreenshot';
import { AskPopup, type CaptureDraft, type DraftImages, type DraftPart } from './AskPopup';
import { CaptureOverlay, type CapturePick } from './CaptureOverlay';
import { NotesPanel } from './NotesPanel';
import { revealTogglePath } from './useToggleState';

interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void; pageId?: string };
}

type Phase = { kind: 'idle' } | { kind: 'region' } | { kind: 'ask'; draft: CaptureDraft };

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
  const [chatId, choose] = useState<string>();
  const route = { ...recipientFor(snap.listeners, chatId), choose };
  const targetSessionId = route.target?.id;

  const [phase, setPhase] = useState<Phase>(() => {
    const draft = readCapture();
    return draft ? { kind: 'ask', draft } : { kind: 'idle' };
  });
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const [panelOpen, setPanelOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeq = useRef(0);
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
    const existing = c.state.panes.find(p => p.id === c.state.activePaneId && p.pageId === target.pageId)
      ?? c.state.panes.find(p => p.pageId === target.pageId);
    if (existing) {
      c.setActivePane(existing.id);
      if (existing.focusedBlockId) c.setPaneFocusedBlock(existing.id, undefined);
    }
    else c.openPage(target.pageId);
    if (target.blockId) {
      const block = findBlockById(c.state.pages[target.pageId].blocks, target.blockId);
      const tab = isCanvas(block) && findCanvasTab(block, target.sketchTabId ?? 'main');
      if (tab) c.setActiveSketchTab(target.blockId, tab.id);
    }
    const id = target.blockId;
    if (!id) return;
    const started = performance.now();
    const tick = () => {
      const pane = document.querySelector<HTMLElement>(
        `.app-shell .pane-shell.is-active[data-page-id="${CSS.escape(target.pageId)}"]`
      );
      const block = pane?.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(id)}"]`);
      const summary = block?.dataset.blockType === 'toggle' ? block.querySelector<HTMLElement>('.toggle-summary') : null;
      const el = summary ?? block;
      if (el && summary?.getAttribute('aria-expanded') !== 'false') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.remove('note-flash');
        void el.offsetWidth;
        el.classList.add('note-flash');
        window.setTimeout(() => el.classList.remove('note-flash'), 1600);
        return;
      }
      // A hidden answer mounts once its owning pane expands the path to it.
      if (pane) revealTogglePath(pane, id);
      if (performance.now() - started < 1500) window.setTimeout(tick, 50);
    };
    window.setTimeout(tick, 30);
  }, [pushToast]);

  const startCapture = useCallback(() => {
    if (phaseRef.current.kind !== 'idle') return;
    if (!import.meta.env.DEV) {
      pushToast('Capture needs the local app. Run pnpm dev and open its URL.');
      return;
    }
    const c = wsRef.current;
    const textSel = readTextSelection({ state: c.state, activeSketchTabs: c.activeSketchTabs });
    if (textSel) {
      setPhase({
        kind: 'ask',
        draft: { kind: 'text', text: textSel.text, rect: textSel.rect, anchor: textSel.anchor },
      });
      return;
    }
    setPhase({ kind: 'region' });
  }, [pushToast]);

  /** The same Ask box with nothing selected: a new topic, or a follow-up on the open page */
  const startAsk = useCallback(() => {
    if (phaseRef.current.kind === 'ask') return;
    if (!import.meta.env.DEV) {
      pushToast('Asking needs the local app. Run pnpm dev and open its URL.');
      return;
    }
    const c = wsRef.current;
    const view = viewRect();
    const rect = view ?? { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
    const anchor = view &&
      anchorForView({ state: c.state, activeSketchTabs: c.activeSketchTabs, lightbox: c.lightboxTarget }, view);
    setPhase({ kind: 'ask', draft: { kind: 'page', rect, anchor } });
  }, [pushToast]);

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
      // A cancelled selection needs no screenshot. Paint the editor before cloning the page.
      const pending: Promise<DraftImages> = captureShellCanvas()
        .then(async ({ canvas, shellRect }) => {
          const [images, full] = await Promise.all([
            Promise.all(parts.map(p => cropAndBurn(canvas, shellRect, p.rect, marks))),
            renderFullImage(canvas, shellRect, parts, marks).catch(() => undefined),
          ]);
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
        targetSessionId: status === 'sent' ? targetSessionId : undefined,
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
      if (!note) { void refreshNotes(); return false; }
      clearAskDraft();
      setPhase({ kind: 'idle' });
      window.getSelection()?.removeAllRanges();
      pushToast(status === 'queued' ? 'Queued' : note.request?.targetSessionId ? 'Sent to ' + route.label : 'Saved locally. Press N for the agent prompt.');
      void refreshNotes();
      return true;
    },
    [pushToast, route.label, targetSessionId]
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
    const onOpenAsk = () => { window.setTimeout(startAsk, 0); };
    const onTogglePanel = () => setPanelOpen((v) => !v);
    window.addEventListener(OPEN_CAPTURE_EVENT, onOpenCapture);
    window.addEventListener(OPEN_ASK_EVENT, onOpenAsk);
    window.addEventListener(TOGGLE_NOTES_PANEL_EVENT, onTogglePanel);
    return () => {
      window.removeEventListener(OPEN_CAPTURE_EVENT, onOpenCapture);
      window.removeEventListener(OPEN_ASK_EVENT, onOpenAsk);
      window.removeEventListener(TOGGLE_NOTES_PANEL_EVENT, onTogglePanel);
    };
  }, [startAsk, startCapture]);

  // Toast when an AI answer lands
  const prevStatus = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    const prev = prevStatus.current;
    const next = new Map(snap.notes.map((n) => [n.id, n.status]));
    if (prev) {
      for (const n of snap.notes) {
        const before = prev.get(n.id);
        if (n.status === 'done' && before && before !== 'done' && n.answer) {
          const q = n.question || n.capture.text || n.answer.pageTitle || 'Explain this';
          const pageId = n.answer.pageId ?? (n.answer.pageTitle
            ? resolvePageRef(wsRef.current.state.pages, n.answer.pageTitle, n.anchor?.pageId)?.id : undefined);
          if (!pageId && !n.answer.summary) continue;
          pushToast(
            `Answer ready: ${q.length > 60 ? `${q.slice(0, 57)}...` : q}`,
            pageId
              ? {
                  label: 'Open',
                  pageId,
                  run: () =>
                    reveal({ pageId, blockId: n.answer!.blockId, sketchTabId: n.answer!.sketchTabId }),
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
          pickInput={{ state: ws.state }}
          onConfirm={confirmPicks}
          onAsk={startAsk}
          onCancel={() => setPhase({ kind: 'idle' })}
        />
      )}
      {phase.kind === 'ask' && (
        <AskPopup
          draft={phase.draft}
          route={route}
          onSubmit={(q, intent, status) => submitNote(phase.draft, q, intent, status)}
          onClose={() => { clearAskDraft(); setPhase({ kind: 'idle' }); }}
        />
      )}
      <NotesPanel
        route={route}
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
