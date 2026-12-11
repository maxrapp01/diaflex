import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, ChevronRight, Pencil, Send, Trash2, X } from 'lucide-react';
import { deleteNote, noteImageUrl, sendNotes, updateNote } from '../notes/notesApi';
import {
  BATCH_MODE_LABELS,
  DRAW_VARIANT_LABELS,
  WRITE_VARIANT_LABELS,
  type BatchMode,
  type DiaflexNote,
  type DrawVariant,
  type NoteIntent,
  type WriteVariant,
} from '../notes/notesTypes';
import { isAnyListenerAlive, refreshNotes, useNotesSnapshot } from '../notes/useNotes';
import { anchorLabel } from './AskPopup';

interface NotesPanelProps {
  open: boolean;
  onClose: () => void;
  onReveal: (target: { pageId: string; blockId?: string; sketchTabId?: string }) => void;
  onToast: (text: string) => void;
}

function intentLabel(intent: NoteIntent): string {
  if (intent.mode === 'auto') return 'Auto';
  const base = intent.mode === 'draw' ? 'Draw' : intent.mode === 'diagram' ? 'Diagram' : 'Write';
  if (!intent.variant) return base;
  const v =
    intent.mode !== 'write'
      ? DRAW_VARIANT_LABELS[intent.variant as DrawVariant]
      : WRITE_VARIANT_LABELS[intent.variant as WriteVariant];
  return v ? `${base}: ${v}` : base;
}

const STATUS_LABEL: Record<DiaflexNote['status'], string> = {
  queued: 'Queued',
  sent: 'Sent',
  working: 'AI working',
  done: 'Done',
};

function timeAgo(ts: number): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

const NoteRow: React.FC<{
  note: DiaflexNote;
  selected: boolean;
  onToggle: () => void;
  onReveal: NotesPanelProps['onReveal'];
  onToast: (t: string) => void;
}> = ({ note, selected, onToggle, onReveal, onToast }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.question);
  const img = noteImageUrl(note);
  const label = anchorLabel(note.anchor);
  const isDone = note.status === 'done';

  const saveEdit = async () => {
    setEditing(false);
    if (draft.trim() !== note.question) {
      await updateNote(note.id, { question: draft.trim() });
      void refreshNotes();
    }
  };

  return (
    <li className={`note-row status-${note.status}${selected ? ' is-selected' : ''}`}>
      {!isDone && (
        <input
          type="checkbox"
          className="note-check"
          checked={selected}
          onChange={onToggle}
          aria-label="Select note"
        />
      )}
      <div className="note-body">
        <div className="note-media">
          {note.capture.parts && note.capture.parts.length > 1 ? (
            <div className="note-parts">
              {note.capture.parts.map((p) => (
                <figure key={p.n} className="ask-shot" title={p.text ?? p.label}>
                  {p.image ? <img src={noteImageUrl(note, p.n) ?? ''} alt={`Pick ${p.n}`} loading="lazy" /> : null}
                  <span className="ask-shot-n">{p.n}</span>
                </figure>
              ))}
            </div>
          ) : img ? (
            <img src={img} alt="" loading="lazy" />
          ) : note.capture.text ? (
            <blockquote>{note.capture.text}</blockquote>
          ) : null}
        </div>

        {editing ? (
          <textarea
            className="note-edit"
            autoFocus
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void saveEdit()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void saveEdit();
              }
              if (e.key === 'Escape') {
                setDraft(note.question);
                setEditing(false);
              }
            }}
          />
        ) : (
          <div className={`note-question${note.question ? '' : ' is-empty'}`}>
            {note.question || 'Explain this'}
          </div>
        )}

        <div className="note-meta">
          {label && note.anchor && (
            <button
              type="button"
              className="note-chip is-link"
              title="Open where this was captured"
              onClick={() =>
                onReveal({
                  pageId: note.anchor!.pageId,
                  blockId: note.anchor!.blockId,
                  sketchTabId: note.anchor!.sketchTabId,
                })
              }
            >
              {label.page}
              {label.block ? ` > ${label.block}` : ''}
            </button>
          )}
          <span className="note-chip">{intentLabel(note.intent)}</span>
          <span className={`note-chip status-chip status-${note.status}`}>{STATUS_LABEL[note.status]}</span>
          {note.request && note.request.noteIds.length > 1 && (
            <span className="note-chip" title="Sent together with other notes">
              {BATCH_MODE_LABELS[note.request.mode]}
            </span>
          )}
          <span className="note-time">{timeAgo(note.createdAt)}</span>
        </div>

        {isDone && note.answer && (
          <div className="note-answer">
            {note.answer.summary && <p>{note.answer.summary}</p>}
            {note.answer.pageId && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onReveal({
                    pageId: note.answer!.pageId!,
                    blockId: note.answer!.blockId,
                    sketchTabId: note.answer!.sketchTabId,
                  })
                }
              >
                Open answer
              </button>
            )}
          </div>
        )}
      </div>

      <div className="note-actions">
        {note.status === 'queued' && (
          <button
            type="button"
            className="icon-btn"
            title="Send to AI"
            aria-label="Send to AI"
            onClick={async () => {
              const id = await sendNotes([note.id], 'each');
              onToast(id ? 'Sent to AI' : 'Could not send');
              void refreshNotes();
            }}
          >
            <Send size={13} />
          </button>
        )}
        {!isDone && (
          <button
            type="button"
            className="icon-btn"
            title="Edit question"
            aria-label="Edit question"
            onClick={() => {
              setDraft(note.question);
              setEditing(true);
            }}
          >
            <Pencil size={13} />
          </button>
        )}
        {!isDone && (
          <button
            type="button"
            className="icon-btn"
            title="Mark done"
            aria-label="Mark done"
            onClick={async () => {
              await updateNote(note.id, { status: 'done' });
              void refreshNotes();
            }}
          >
            <Check size={13} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          title="Delete"
          aria-label="Delete note"
          onClick={async () => {
            await deleteNote(note.id);
            void refreshNotes();
          }}
        >
          <Trash2 size={13} />
        </button>
      </div>
    </li>
  );
};

export const NotesPanel: React.FC<NotesPanelProps> = ({ open, onClose, onReveal, onToast }) => {
  const snap = useNotesSnapshot();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showDone, setShowDone] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const listening = isAnyListenerAlive(snap);

  const openNotes = useMemo(() => snap.notes.filter((n) => n.status !== 'done'), [snap.notes]);
  const doneNotes = useMemo(() => snap.notes.filter((n) => n.status === 'done'), [snap.notes]);

  useEffect(() => {
    if (open) void refreshNotes();
  }, [open]);

  // Drop selections for notes that disappeared or finished
  useEffect(() => {
    setSelected((prev) => {
      const valid = new Set(openNotes.map((n) => n.id));
      const next = new Set([...prev].filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [openNotes]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [menuOpen]);

  if (!open) return null;

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const ids = openNotes.filter((n) => selected.has(n.id)).map((n) => n.id);
  const allSelected = openNotes.length > 0 && ids.length === openNotes.length;

  const queuedIds = openNotes.filter((n) => n.status === 'queued').map((n) => n.id);

  const sendAll = async () => {
    if (queuedIds.length === 0) return;
    const batch = await sendNotes(queuedIds, 'each');
    onToast(batch ? `Sent ${queuedIds.length} note${queuedIds.length > 1 ? 's' : ''} to AI` : 'Could not send');
    setSelected(new Set());
    void refreshNotes();
  };

  const sendSelected = async (mode: BatchMode) => {
    setMenuOpen(false);
    if (ids.length === 0) return;
    const batch = await sendNotes(ids, mode);
    onToast(batch ? `Sent ${ids.length} note${ids.length > 1 ? 's' : ''} to AI` : 'Could not send');
    setSelected(new Set());
    void refreshNotes();
  };

  const markSelectedDone = async () => {
    await Promise.all(ids.map((id) => updateNote(id, { status: 'done' })));
    setSelected(new Set());
    void refreshNotes();
  };

  const deleteSelected = async () => {
    await Promise.all(ids.map((id) => deleteNote(id)));
    setSelected(new Set());
    void refreshNotes();
  };

  return createPortal(
    <aside
      className="notes-panel"
      aria-label="Notes queue"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || (e.target as HTMLElement).closest('textarea')) return;
        if (menuOpen) setMenuOpen(false);
        else onClose();
      }}
    >
      <header className="notes-head">
        <div className="notes-title">
          <strong>Notes</strong>
          <span className="notes-count">{openNotes.length} open</span>
        </div>
        <span
          className={`notes-listen${listening ? ' is-on' : ''}`}
          title={
            listening
              ? 'An AI session is listening and will pick up notes you send'
              : 'No AI session is listening. Sent notes wait until an AI session runs `pnpm diaflex inbox` or `pnpm diaflex wait`.'
          }
        >
          <span className={`listen-dot${listening ? ' is-on' : ''}`} />
          {listening ? 'AI listening' : 'No AI listening'}
        </span>
        {queuedIds.length > 0 && (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            title="Send every queued note to AI, each answered in place"
            onClick={() => void sendAll()}
          >
            <Send size={12} /> Send all ({queuedIds.length})
          </button>
        )}
        <button type="button" className="icon-btn" aria-label="Close notes" title="Close (N)" onClick={onClose}>
          <X size={14} />
        </button>
      </header>

      <div className="notes-bulk">
        <label className="notes-selectall">
          <input
            type="checkbox"
            checked={allSelected}
            disabled={openNotes.length === 0}
            onChange={() => setSelected(allSelected ? new Set() : new Set(openNotes.map((n) => n.id)))}
          />
          {ids.length > 0 ? `${ids.length} selected` : 'Select all open'}
        </label>
        {ids.length > 0 && (
          <div className="notes-bulk-actions">
            <div className="split-btn" ref={menuRef}>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void sendSelected('each')}>
                <Send size={12} /> Ask AI
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary split-caret"
                aria-label="More ways to ask"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
              >
                <ChevronDown size={12} />
              </button>
              {menuOpen && (
                <div className="split-menu" role="menu">
                  {(Object.entries(BATCH_MODE_LABELS) as Array<[BatchMode, string]>).map(([mode, text]) => (
                    <button key={mode} type="button" role="menuitem" onClick={() => void sendSelected(mode)}>
                      {text}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button type="button" className="btn btn-sm" onClick={() => void markSelectedDone()}>
              <Check size={12} /> Done
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void deleteSelected()}>
              <Trash2 size={12} />
            </button>
          </div>
        )}
      </div>

      <div className="notes-scroll">
        {openNotes.length === 0 ? (
          <div className="notes-empty">
            <p>No open notes.</p>
            <p>
              Press <kbd>Space</kbd> to grab an area (or highlight text first), ask something, then
              <kbd>↵</kbd> to queue it or <kbd>⌘↵</kbd> to send it to AI.
            </p>
          </div>
        ) : (
          <ul className="notes-list">
            {openNotes.map((n) => (
              <NoteRow
                key={n.id}
                note={n}
                selected={selected.has(n.id)}
                onToggle={() => toggle(n.id)}
                onReveal={onReveal}
                onToast={onToast}
              />
            ))}
          </ul>
        )}

        {doneNotes.length > 0 && (
          <div className="notes-done">
            <button type="button" className="notes-done-toggle" onClick={() => setShowDone((v) => !v)}>
              {showDone ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              Done ({doneNotes.length})
            </button>
            {showDone && (
              <ul className="notes-list">
                {doneNotes.map((n) => (
                  <NoteRow
                    key={n.id}
                    note={n}
                    selected={false}
                    onToggle={() => undefined}
                    onReveal={onReveal}
                    onToast={onToast}
                  />
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </aside>,
    document.body
  );
};
