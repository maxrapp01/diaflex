import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { overlayHost } from '../notes/overlayHost';
import { Inbox, Send, X } from 'lucide-react';
import type { Rect } from '../notes/captureContext';
import {
  DRAW_VARIANT_LABELS,
  WRITE_VARIANT_LABELS,
  type DrawVariant,
  type NoteAnchor,
  type NoteIntent,
  type NoteIntentMode,
  type WriteVariant,
} from '../notes/notesTypes';

export interface CaptureDraft {
  kind: 'text' | 'region';
  text?: string;
  rect: Rect;
  imageDataURL?: string;
  /** Resolves with the cropped PNG while the popup is already open (region captures). */
  imagePending?: Promise<string | undefined>;
  anchor: NoteAnchor | null;
  marked?: boolean;
}

interface AskPopupProps {
  draft: CaptureDraft;
  listening: boolean;
  onSubmit: (question: string, intent: NoteIntent, status: 'queued' | 'sent') => Promise<boolean>;
  onClose: () => void;
}

const POPUP_W = 380;

export function anchorLabel(anchor: NoteAnchor | null): { page: string; block?: string } | null {
  if (!anchor) return null;
  let block: string | undefined;
  if (anchor.blockType === 'pdf') {
    block = anchor.pdfPage ? `PDF p.${anchor.pdfPage}` : 'PDF';
  } else if (anchor.blockType) {
    const title = anchor.blockTitle || anchor.blockType;
    const tab =
      anchor.sketchTabTitle && anchor.sketchTabId && anchor.sketchTabId !== 'main' ? ` / ${anchor.sketchTabTitle}` : '';
    block = `${title}${tab} (${anchor.blockType})`;
  }
  return { page: anchor.pageTitle, block };
}

export const AskPopup: React.FC<AskPopupProps> = ({ draft, listening, onSubmit, onClose }) => {
  const [question, setQuestion] = useState('');
  const [mode, setMode] = useState<NoteIntentMode>('auto');
  const [variant, setVariant] = useState<DrawVariant | WriteVariant | undefined>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const popRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: -9999, top: -9999 });

  // Place next to the region: right, else left, else below, else above; clamped to the viewport
  useLayoutEffect(() => {
    const el = popRef.current;
    if (!el) return;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const r = draft.rect;
    const gap = 14;
    let left: number;
    let top: number;
    if (r.x + r.width + gap + POPUP_W <= vw - 8) {
      left = r.x + r.width + gap;
      top = r.y;
    } else if (r.x - gap - POPUP_W >= 8) {
      left = r.x - gap - POPUP_W;
      top = r.y;
    } else if (r.y + r.height + gap + h <= vh - 8) {
      left = r.x;
      top = r.y + r.height + gap;
    } else {
      left = r.x;
      top = r.y - gap - h;
    }
    left = Math.min(Math.max(8, left), vw - POPUP_W - 8);
    top = Math.min(Math.max(8, top), vh - h - 8);
    setPos({ left, top });
  }, [draft.rect, mode]);

  useEffect(() => {
    textRef.current?.focus();
  }, []);

  const intent: NoteIntent = mode === 'auto' ? { mode } : variant ? { mode, variant } : { mode };

  const submit = async (status: 'queued' | 'sent') => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const ok = await onSubmit(question.trim(), intent, status);
    setBusy(false);
    if (!ok) setFailed(true);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submit(e.metaKey || e.ctrlKey ? 'sent' : 'queued');
    }
  };

  const label = anchorLabel(draft.anchor);
  const variants =
    mode === 'draw'
      ? (Object.entries(DRAW_VARIANT_LABELS) as Array<[DrawVariant, string]>)
      : mode === 'write'
      ? (Object.entries(WRITE_VARIANT_LABELS) as Array<[WriteVariant, string]>)
      : [];

  return createPortal(
    <>
      <div className="ask-backdrop" onPointerDown={onClose} />
      <div
        ref={popRef}
        className="ask-popup"
        style={{ left: pos.left, top: pos.top, width: POPUP_W }}
        role="dialog"
        aria-label="Ask about this capture"
        onKeyDown={onKeyDown}
      >
        <div className="ask-head">
          {label ? (
            <span className="ask-context" title={`${label.page}${label.block ? ` > ${label.block}` : ''}`}>
              <strong>{label.page}</strong>
              {label.block && <span> &gt; {label.block}</span>}
            </span>
          ) : (
            <span className="ask-context">Capture</span>
          )}
          <button type="button" className="icon-btn" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        {draft.kind === 'region' &&
          (draft.imageDataURL ? (
            <img className="ask-thumb" src={draft.imageDataURL} alt="Captured region" />
          ) : draft.imagePending ? (
            <div className="ask-thumb ask-thumb-pending" aria-label="Capturing" />
          ) : null)}
        {draft.kind === 'text' && draft.text && <blockquote className="ask-quote">{draft.text}</blockquote>}

        <textarea
          ref={textRef}
          className="ask-input"
          rows={3}
          placeholder="Ask, or jot a note..."
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />

        <div className="ask-chips" role="group" aria-label="How should AI answer">
          {(['auto', 'draw', 'write'] as NoteIntentMode[]).map((m) => (
            <button
              key={m}
              type="button"
              className={`ask-chip${mode === m ? ' active' : ''}`}
              aria-pressed={mode === m}
              title={
                m === 'auto'
                  ? 'AI picks the best form and place'
                  : m === 'draw'
                  ? 'Answer with a drawing or diagram'
                  : 'Answer with text'
              }
              onClick={() => {
                setMode(m);
                setVariant(undefined);
              }}
            >
              {m === 'auto' ? 'Auto' : m === 'draw' ? 'Draw' : 'Write'}
              {m !== 'auto' && <span className="ask-chip-caret">›</span>}
            </button>
          ))}
        </div>
        {variants.length > 0 && (
          <div className="ask-chips ask-subchips" role="group" aria-label="Variant">
            {variants.map(([id, text]) => (
              <button
                key={id}
                type="button"
                className={`ask-chip is-sub${variant === id ? ' active' : ''}`}
                aria-pressed={variant === id}
                onClick={() => setVariant((v) => (v === id ? undefined : id))}
              >
                {text}
              </button>
            ))}
          </div>
        )}

        <div className="ask-actions">
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void submit('queued')}>
            <Inbox size={13} /> Save to queue <kbd>↵</kbd>
          </button>
          <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void submit('sent')}>
            <Send size={13} /> Send to AI <kbd>⌘↵</kbd>
          </button>
        </div>
        <div className={`ask-status${listening ? ' is-on' : ''}`}>
          {failed ? (
            <span className="ask-error">Could not save. Is the dev server running?</span>
          ) : listening ? (
            <>
              <span className="listen-dot is-on" /> AI listening
            </>
          ) : (
            <>
              <span className="listen-dot" /> No AI session listening; it will be picked up next time
            </>
          )}
        </div>
      </div>
    </>,
    overlayHost()
  );
};
