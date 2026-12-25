import '../styles/ask.css';
import { SendDestination } from './SendDestination';
import type { ChatRoute } from '../notes/recipient';
import { answerOptions, changeFormat, choiceLabel, formats, placement, reworks } from '../notes/answerOptions';
import { readFields, readLastChoice, saveCapture, saveFields, saveLastChoice } from '../notes/askDraft';
import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { overlayHost } from '../notes/overlayHost';
import { CornerDownLeft, Pencil, RotateCcw, Sparkles, Type, Workflow, X } from 'lucide-react';
import { viewRect, type Rect } from '../notes/captureContext';
import { DEPTH_LABELS, type NoteAnchor, type NoteIntent, type NoteIntentMode } from '../notes/notesTypes';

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
  kind: 'text' | 'region' | 'page';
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
  route: ChatRoute;
  onSubmit: (question: string, intent: NoteIntent, status: 'queued' | 'sent') => Promise<boolean>;
  onClose: () => void;
}

const formatIcons = { auto: Sparkles, draw: Pencil, diagram: Workflow, write: Type };
const modes = Object.keys(formats) as NoteIntentMode[];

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

export const AskPopup: React.FC<AskPopupProps> = ({ draft, route, onSubmit, onClose }) => {
  const [initial] = useState(readFields);
  const [question, setQuestion] = useState(initial?.question ?? '');
  const [currentIntent, setIntent] = useState<NoteIntent>(initial?.intent ?? { mode: 'auto' });
  const { mode, variant, depth } = currentIntent;
  const options = answerOptions(draft.anchor, mode);
  const [last] = useState(readLastChoice);
  const repeat = mode === 'auto' && !depth && last && last.label === choiceLabel(draft.anchor, last.intent)
    ? last : undefined;
  const showRework = placement(variant) === 'new-tab' && options.some(item => item.canRework);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const popRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: -9999, top: -9999 });

  // Place next to the capture: right, else left, else below, else above; clamped to the viewport
  useLayoutEffect(() => {
    const el = popRef.current;
    if (!el) return;
    const position = () => {
      const h = el.offsetHeight;
      const width = el.offsetWidth;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // The pane can change size while the box is open. A picked region stays where it was.
      const r = (draft.kind === 'page' && viewRect()) || draft.rect;
      const gap = 14;
      let left: number;
      let top: number;
      if (draft.kind === 'page') {
        // Low in the pane, like a chat composer, so the lesson stays readable above it.
        left = r.x + (r.width - width) / 2;
        top = r.y + r.height - h - 24;
      } else if (r.x + r.width + gap + width <= vw - 8) {
        left = r.x + r.width + gap;
        top = r.y;
      } else if (r.x - gap - width >= 8) {
        left = r.x - gap - width;
        top = r.y;
      } else if (r.y + r.height + gap + h <= vh - 8) {
        left = r.x;
        top = r.y + r.height + gap;
      } else {
        left = r.x;
        top = r.y - gap - h;
      }
      left = Math.min(Math.max(8, left), vw - width - 8);
      top = Math.min(Math.max(8, top), vh - h - 8);
      setPos({ left, top });
    };
    position();
    // The question grows with its contents and placement choices can add a row.
    const resize = new ResizeObserver(position);
    resize.observe(el);
    window.addEventListener('resize', position);
    return () => {
      resize.disconnect();
      window.removeEventListener('resize', position);
    };
  }, [draft.kind, draft.rect]);

  useLayoutEffect(() => { saveCapture(draft); }, [draft]);
  useLayoutEffect(() => {
    const editor = textRef.current;
    editor?.focus();
    if (initial?.selection) editor?.setSelectionRange(...initial.selection);
  }, [initial]);

  const remember = () => {
    const editor = textRef.current;
    if (editor) saveFields({ question, intent: currentIntent, selection: [editor.selectionStart, editor.selectionEnd] });
  };
  useLayoutEffect(() => {
    const editor = textRef.current;
    remember();
    editor?.addEventListener('select', remember);
    window.addEventListener('pagehide', remember);
    return () => {
      editor?.removeEventListener('select', remember);
      window.removeEventListener('pagehide', remember);
    };
  }, [question, currentIntent]);

  const choose = (intent: NoteIntent) => {
    setIntent(intent);
    textRef.current?.focus();
  };

  // With nothing selected, an empty question gives the agent nothing to explain.
  const blank = draft.kind === 'page' && !question.trim() && !(depth && draft.anchor);

  const submit = async (status: 'queued' | 'sent') => {
    if (busy) return;
    if (blank) {
      textRef.current?.focus();
      return;
    }
    if (status === 'sent' && route.needsChoice) {
      popRef.current?.querySelector<HTMLSelectElement>('.send-destination select')?.focus();
      return;
    }
    setBusy(true);
    setFailed(false);
    const ok = await onSubmit(question.trim(), currentIntent, status);
    setBusy(false);
    if (!ok) setFailed(true);
    else if (mode !== 'auto' || depth) {
      const label = choiceLabel(draft.anchor, currentIntent);
      if (label) saveLastChoice(currentIntent, label);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.nativeEvent.isComposing) return;
    // Still holding the Space that opened the box
    if (e.repeat && e.code === 'Space' && !question) {
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowUp' && e.target === textRef.current && !question && repeat &&
        !e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
      e.preventDefault();
      choose(repeat.intent);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && e.target === textRef.current) {
      e.preventDefault();
      void submit(e.metaKey || e.ctrlKey ? 'queued' : 'sent');
    }
  };

  const label = anchorLabel(draft.anchor);
  const parts = draft.parts ?? [];
  const singleShot = draft.kind === 'region' && parts.length === 1;
  const picked = parts.length === 1 && parts[0].pickedId && parts[0].label !== 'edge' && parts[0].label !== 'edge label';
  const nestHelp = draft.kind === 'text' && draft.anchor?.blockType === 'markdown'
    ? 'Create a child page linked from the selection.'
    : picked
    ? 'Link a child page from this shape, or below if already linked.'
    : 'Create a child page linked below this block.';

  return createPortal(
    <>
      <div className="ask-backdrop" onPointerDown={onClose} />
      <div
        ref={popRef}
        className="ask-popup"
        style={{ left: pos.left, top: pos.top }}
        role="dialog"
        aria-label={draft.kind === 'page' ? 'Ask anything' : 'Ask about this capture'}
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
              draft.kind === 'page' ? 'New question' : 'Capture'
            )}
          </span>
          <select
            className={depth ? 'has-choice' : ''}
            aria-label="Explanation depth"
            title={draft.kind === 'page' ? 'Depth relative to this page' : 'Depth relative to the selection'}
            disabled={busy}
            value={depth ?? ''}
            onChange={(e) => {
              const value = e.target.value;
              choose({ ...currentIntent, depth: value === 'deeper' || value === 'simpler' ? value : undefined });
            }}
          >
            <option value="">Depth</option>
            {Object.entries(DEPTH_LABELS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <button type="button" className="icon-btn ask-close" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <X size={13} />
          </button>
        </div>

        {draft.kind === 'text' && draft.text && <blockquote className="ask-quote">{draft.text}</blockquote>}
        <div className={singleShot ? 'ask-compose with-shot' : 'ask-compose'}>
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
          <textarea
            ref={textRef}
            className="ask-input"
            aria-label="Question"
            disabled={busy}
            rows={2}
            placeholder={draft.kind === 'page' ? 'A new topic, or “I’m lost”, “go deeper”, “next”…' : variant === 'map' ? 'Map the selection or name a term…' : parts.length > 1 ? 'Ask about picks by number' : 'Ask a question…'}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
        </div>

        <div className="ask-formats" role="group" aria-label="Answer format">
          {modes.map(id => {
            const Icon = formatIcons[id];
            return (
              <button key={id} type="button" disabled={busy} aria-pressed={mode === id}
                onClick={() => choose(changeFormat(draft.anchor, currentIntent, id))}>
                <Icon size={13} />{formats[id]}
              </button>
            );
          })}
        </div>
        {repeat && (
          <button type="button" disabled={busy} className="ask-repeat" onClick={() => choose(repeat.intent)}
            title="Reuse these settings (↑ in an empty question)">
            <RotateCcw size={12} />{repeat.label}{repeat.intent.depth && ' · ' + DEPTH_LABELS[repeat.intent.depth]}
            {!question && <kbd>↑</kbd>}
          </button>
        )}
        {options.length > 0 && (
          <div className="ask-options" role="group" aria-label="Answer options">
            {options.map(item => {
              const selected = placement(variant) === item.variant;
              return (
                <button key={item.variant} type="button" disabled={busy} aria-pressed={selected}
                  title={item.variant === 'nest' ? nestHelp : item.variant === 'map' && draft.kind === 'page'
                    ? 'Add the answer to an existing or nested diagram in Mappings' : item.hint}
                  onClick={() => choose({ mode, depth, variant: selected ? undefined : item.variant })}>
                  {item.label}
                </button>
              );
            })}
          </div>
        )}
        {showRework && (
          <div className="ask-options" role="group" aria-label="Rework in new tab">
            <span>Rework</span>
            {reworks.map(item => (
              <button key={item.variant} type="button" disabled={busy} aria-pressed={variant === item.variant}
                onClick={() => choose({ mode, depth, variant: variant === item.variant ? 'new-tab' : item.variant })}>
                {item.label}
              </button>
            ))}
          </div>
        )}

        <div className="ask-controls">
          <SendDestination route={route} onChoose={() => textRef.current?.focus()} />
          <div className="ask-actions">
            <button
              type="button"
              className="btn btn-sm ask-btn"
              disabled={busy || blank}
              title="Save to the queue (⌘↵)"
              onClick={() => void submit('queued')}
            >
              Queue
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary ask-btn"
              disabled={busy || blank || route.needsChoice}
              title={route.needsChoice ? 'Choose a chat first' : 'Send to ' + route.label + ' (↵)'}
              onClick={() => void submit('sent')}
            >
              Send <CornerDownLeft size={12} />
            </button>
          </div>
        </div>
        {failed && <div className="ask-error">Could not save. Check the chat and connection, then retry.</div>}
      </div>
    </>,
    overlayHost()
  );
};
