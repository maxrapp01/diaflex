import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { overlayHost } from '../notes/overlayHost';
import { X } from 'lucide-react';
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

/** One picked piece in the ask box (region captures) */
export interface DraftPart {
  n: number;
  rect: Rect;
  text?: string;
  pickedId?: string;
  label?: string;
  anchor?: NoteAnchor | null;
  imageDataURL?: string;
}

export interface DraftImages {
  images: Array<string | undefined>;
  full?: string;
}

export interface CaptureDraft {
  kind: 'text' | 'region';
  /** Highlighted text (text captures) */
  text?: string;
  /** Union of everything captured, used to place the box */
  rect: Rect;
  parts?: DraftPart[];
  /** Resolves with the cropped PNGs while the box is already open */
  pending?: Promise<DraftImages>;
  /** Whole window with the picks outlined (JPEG) */
  fullImageDataURL?: string;
  anchor: NoteAnchor | null;
  marked?: boolean;
}

interface AskPopupProps {
  draft: CaptureDraft;
  listening: boolean;
  onSubmit: (question: string, intent: NoteIntent, status: 'queued' | 'sent') => Promise<boolean>;
  onClose: () => void;
}

const POPUP_W = 420;

const MODES: Array<{ id: NoteIntentMode; label: string; title: string }> = [
  { id: 'auto', label: 'Auto', title: 'AI picks the best form and place. Double-click to send.' },
  { id: 'draw', label: 'Draw', title: 'Answer with a sketch. Double-click to send.' },
  { id: 'diagram', label: 'Diagram', title: 'Answer with a Mermaid diagram. Double-click to send.' },
  { id: 'write', label: 'Write', title: 'Answer with text. Double-click to send.' },
];

export function anchorLabel(anchor: NoteAnchor | null): { page: string; block?: string } | null {
  if (!anchor) return null;
  let block: string | undefined;
  if (anchor.blockType === 'pdf') {
    block = anchor.pdfPage ? `PDF p.${anchor.pdfPage}` : 'PDF';
  } else if (anchor.blockType) {
    const title = anchor.blockTitle || anchor.blockType;
    const tab =
      anchor.sketchTabTitle && anchor.sketchTabId && anchor.sketchTabId !== 'main' ? ` / ${anchor.sketchTabTitle}` : '';
    block = `${title}${tab}`;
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

  // Place next to the capture: right, else left, else below, else above; clamped to the viewport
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

  const currentIntent: NoteIntent = mode === 'auto' ? { mode } : variant ? { mode, variant } : { mode };

  const submit = async (status: 'queued' | 'sent', intent: NoteIntent = currentIntent) => {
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
      void submit(e.metaKey || e.ctrlKey ? 'queued' : 'sent');
    }
  };

  const label = anchorLabel(draft.anchor);
  const parts = draft.parts ?? [];
  const variants =
    mode === 'draw' || mode === 'diagram'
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
          <span className="ask-context" title={label ? `${label.page}${label.block ? ` > ${label.block}` : ''}` : undefined}>
            {label ? (
              <>
                <strong>{label.page}</strong>
                {label.block && <span> &gt; {label.block}</span>}
              </>
            ) : (
              'Capture'
            )}
          </span>
          <button type="button" className="icon-btn ask-close" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <X size={13} />
          </button>
        </div>

        {draft.kind === 'region' && parts.length > 0 && (
          <div className="ask-strip">
            {parts.map((p) => (
              <figure key={p.n} className="ask-shot" title={p.text ? `${p.label ?? ''}: ${p.text}` : p.label}>
                {p.imageDataURL ? (
                  <img src={p.imageDataURL} alt={`Pick ${p.n}`} />
                ) : (
                  <div className="ask-thumb-pending" style={{ width: Math.max(40, Math.min(140, (56 * p.rect.width) / Math.max(1, p.rect.height))) }} />
                )}
                {parts.length > 1 && <span className="ask-shot-n">{p.n}</span>}
              </figure>
            ))}
          </div>
        )}
        {draft.kind === 'text' && draft.text && <blockquote className="ask-quote">{draft.text}</blockquote>}

        <textarea
          ref={textRef}
          className="ask-input"
          rows={2}
          placeholder={`${parts.length > 1 ? 'Ask about these, by number' : 'Ask, or jot a note'}  (↵ send, ⌘↵ queue)`}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />

        <div className="ask-row">
          <div className="ask-chips" role="group" aria-label="How should AI answer">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`ask-chip${mode === m.id ? ' active' : ''}`}
                aria-pressed={mode === m.id}
                title={m.title}
                onClick={(e) => {
                  if (e.detail > 1) return;
                  if (mode !== m.id) {
                    setMode(m.id);
                    setVariant(undefined);
                  }
                }}
                onDoubleClick={() => {
                  setMode(m.id);
                  setVariant(undefined);
                  void submit('sent', { mode: m.id });
                }}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="ask-actions">
            <button
              type="button"
              className="btn btn-sm ask-btn"
              disabled={busy}
              title="Save to the queue (⌘↵)"
              onClick={() => void submit('queued')}
            >
              Queue
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary ask-btn"
              disabled={busy}
              title={listening ? 'Send to AI now (↵). An AI session is listening.' : 'Send to AI (↵). No AI session is listening yet; it waits until one starts.'}
              onClick={() => void submit('sent')}
            >
              <span className={`ask-send-dot${listening ? ' is-on' : ''}`} />
              Send
            </button>
          </div>
        </div>
        {variants.length > 0 && (
          <div className="ask-chips ask-subchips" role="group" aria-label="Variant">
            {variants.map(([id, text]) => (
              <button
                key={id}
                type="button"
                className={`ask-chip is-sub${variant === id ? ' active' : ''}`}
                aria-pressed={variant === id}
                title="Double-click to send"
                onClick={(e) => {
                  if (e.detail > 1) return;
                  setVariant((v) => (v === id ? undefined : id));
                }}
                onDoubleClick={() => {
                  setVariant(id);
                  void submit('sent', { mode, variant: id });
                }}
              >
                {text}
              </button>
            ))}
          </div>
        )}
        {failed && <div className="ask-error">Could not save. Is the dev server running?</div>}
      </div>
    </>,
    overlayHost()
  );
};
