import '../styles/history.css';
import { SendDestination } from './SendDestination';
import { chatName, type ChatRoute } from '../notes/recipient';
import { useWorkspace } from '../store/workspaceStore';
import { resolvePageRef } from '../utils/pageLinks';
import { findBlockById } from '../utils/pageBlocks';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Check, ChevronDown, FilePlus2, History, Inbox, Pencil, Search, Send, Trash2, X } from 'lucide-react';
import { deleteNote, noteImageUrl, sendNotes, updateNote } from '../notes/notesApi';
import {
  BATCH_MODE_LABELS,
  DEPTH_LABELS,
  DRAW_VARIANT_LABELS,
  WRITE_VARIANT_LABELS,
  type BatchMode,
  type DiaflexNote,
  type DrawVariant,
  type NoteIntent,
  type WriteVariant,
} from '../notes/notesTypes';
import { refreshNotes, useNotesSnapshot } from '../notes/useNotes';
import { anchorLabel } from './AskPopup';

interface NotesPanelProps {
  route: ChatRoute;
  open: boolean;
  onClose: () => void;
  onReveal: (target: { pageId: string; blockId?: string; sketchTabId?: string }) => void;
  onToast: (text: string) => void;
}

/** So Escape closes the panel right after it opens */
const focusOnOpen = (panel: HTMLElement | null) => panel?.focus({ preventScroll: true });

function intentLabel(intent: NoteIntent): string {
  const format = formatLabel(intent);
  return intent.depth ? format + ' · ' + DEPTH_LABELS[intent.depth] : format;
}

function formatLabel(intent: NoteIntent): string {
  if (intent.mode === 'auto') return 'Auto';
  const base = intent.mode === 'draw' ? 'Sketch' : intent.mode === 'diagram' ? 'Diagram' : 'Write';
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

function NoteMedia({ note }: { note: DiaflexNote }) {
  const img = noteImageUrl(note);
  return (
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
  );
}

function DeleteNote({ id }: { id: string }) {
  return (
    <button
      type="button"
      className="icon-btn"
      title="Delete"
      aria-label="Delete note"
      onClick={async () => {
        await deleteNote(id);
        void refreshNotes();
      }}
    >
      <Trash2 size={13} />
    </button>
  );
}

const completedAt = (note: DiaflexNote) => note.answer?.answeredAt ?? note.updatedAt;
const historyTime = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const historyDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

function dayLabel(day: string) {
  const today = new Date();
  if (day === today.toDateString()) return 'Today';
  today.setDate(today.getDate() - 1);
  if (day === today.toDateString()) return 'Yesterday';
  return historyDate.format(new Date(day));
}

function PageHistory({ onlyUnopened, query, onReveal }: {
  onlyUnopened: boolean;
  query: string;
  onReveal: NotesPanelProps['onReveal'];
}) {
  const { state, unopenedPages, getPagePath } = useWorkspace();
  const search = query.trim().toLowerCase();
  const rows = Object.values(state.pages)
    .filter(page => !onlyUnopened || unopenedPages.has(page.id))
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(page => ({ page, path: getPagePath(page.id).slice(0, -1).map(p => p.title).join(' › ') }))
    .filter(({ page, path }) => (page.title + ' ' + path).toLowerCase().includes(search));

  if (!rows.length) {
    return <div className="notes-empty">{search ? 'No matching pages.' : onlyUnopened ? 'No unopened pages.' : 'No pages yet.'}</div>;
  }
  return (
    <ul className="notes-list">
      {rows.map(({ page, path }) => (
        <li key={page.id} className="history-row">
          <button type="button" className="history-toggle history-page" data-page-link={page.id}
            onClick={() => onReveal({ pageId: page.id })}>
            {unopenedPages.has(page.id) && <i className="unopened-mark" title="Unopened page" />}
            <span>{page.title}{path && <small className="history-meta" title={path}>{path}</small>}</span>
            <time title={new Date(page.createdAt).toLocaleString()}>{timeAgo(page.createdAt)}</time>
          </button>
        </li>
      ))}
    </ul>
  );
}

function HistoryRow({ note, onReveal }: { note: DiaflexNote; onReveal: NotesPanelProps['onReveal'] }) {
  const { state } = useWorkspace();
  const [expanded, setExpanded] = useState(false);
  const { answer, anchor, capture } = note;
  const destination = answer?.pageId ? state.pages[answer.pageId]
    : answer?.blockId ? Object.values(state.pages).find((p) => findBlockById(p.blocks, answer.blockId!))
    : answer?.pageTitle ? resolvePageRef(state.pages, answer.pageTitle, anchor?.pageId) : undefined;
  const time = new Date(completedAt(note));
  const recipient = note.claimedBy ?? note.request?.targetSessionId;
  const { listeners } = useNotesSnapshot();
  const recipientName = note.request?.targetName ?? listeners.find(l => l.sessionId === recipient)?.name;
  const question = note.question || capture.text || capture.parts?.find(p => p.text)?.text
    || anchor?.blockTitle || anchor?.pageTitle || 'Explain this';

  return (
    <li className="history-row">
      <button type="button" className="history-toggle" aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}>
        <ChevronDown size={14} />
        <span title={question}>{question}</span>
        <time dateTime={time.toISOString()} title={time.toLocaleString()}>{historyTime.format(time)}</time>
      </button>
      {destination ? (
        <button type="button" className="note-open-answer" data-page-link={destination.id}
          aria-label={`Open answer · ${destination.title}`} title={destination.title}
          onClick={() => onReveal({ pageId: destination.id, blockId: answer?.blockId, sketchTabId: answer?.sketchTabId })}>
          <ArrowUpRight size={13} /><span>{destination.title}</span>
        </button>
      ) : (
        <span className="history-unlinked">
          {answer?.pageId || answer?.pageTitle || answer?.blockId ? 'Answer page unavailable'
            : answer?.summary ? 'Answer in details' : 'Cleared'}
        </span>
      )}
      {expanded && (
        <div className="history-details">
          {answer?.summary && <p>{answer.summary}</p>}
          {anchor && (
            <button type="button" className="history-source" title="Open where this was captured"
              onClick={() => onReveal(anchor)}>
              From {anchor.pageTitle}
            </button>
          )}
          {(note.question || capture.image || capture.parts) && <NoteMedia note={note} />}
          <div className="history-meta">
            <span>{intentLabel(note.intent)}</span>
            {note.request && note.request.noteIds.length > 1 && <span>{BATCH_MODE_LABELS[note.request.mode]}</span>}
            {recipient && <span title={recipient}>{chatName(recipient, recipientName)}</span>}
            <DeleteNote id={note.id} />
          </div>
        </div>
      )}
    </li>
  );
}

const NoteRow: React.FC<{
  note: DiaflexNote;
  selected: boolean;
  onToggle: () => void;
  onReveal: NotesPanelProps['onReveal'];
  onSend: () => void;
  route: ChatRoute;
}> = ({ note, selected, onToggle, onReveal, onSend, route }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.question);
  const label = anchorLabel(note.anchor);
  const saveEdit = async () => {
    setEditing(false);
    // Without a selection or depth, the question is all there is to answer.
    if (!draft.trim() && note.capture.kind === 'page' && !note.intent.depth) {
      setDraft(note.question);
      return;
    }
    if (draft.trim() !== note.question) {
      await updateNote(note.id, { question: draft.trim() });
      void refreshNotes();
    }
  };

  return (
    <li className={`note-row status-${note.status}${selected ? ' is-selected' : ''}`}>
      <input
        type="checkbox"
        className="note-check"
        checked={selected}
        onChange={onToggle}
        aria-label="Select note"
      />
      <div className="note-body">
        <NoteMedia note={note} />
        {editing ? (
          <textarea
            className="note-edit"
            autoFocus
            rows={2}
            value={draft}
            onFocus={(e) => e.target.setSelectionRange(draft.length, draft.length)}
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
            {note.question || (note.intent.variant === 'map' ? 'Map this selection' : 'Explain this')}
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
          {note.request?.targetSessionId && (
            <span className="note-time" title={note.request.targetSessionId}>
              {chatName(note.request.targetSessionId, note.request.targetName)}
            </span>
          )}
          {note.request && note.request.noteIds.length > 1 && (
            <span className="note-chip" title="Sent together with other notes">
              {BATCH_MODE_LABELS[note.request.mode]}
            </span>
          )}
          <span className="note-time" title={new Date(note.createdAt).toLocaleString()}>{timeAgo(note.createdAt)}</span>
        </div>
      </div>

      <div className="note-actions">
        {note.status === 'queued' && (
          <button
            type="button"
            className="icon-btn"
            title={'Send to ' + route.label}
            aria-label={'Send to ' + route.label}
            disabled={route.needsChoice}
            onClick={onSend}
          >
            <Send size={13} />
          </button>
        )}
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
        <DeleteNote id={note.id} />
      </div>
    </li>
  );
};

export const NotesPanel: React.FC<NotesPanelProps> = ({ open, onClose, onReveal, onToast, route }) => {
  const snap = useNotesSnapshot();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const { unopenedPages } = useWorkspace();
  const [view, setView] = useState<'queue' | 'history' | 'unopened'>('queue');
  const [allPages, setAllPages] = useState(false);
  const [pageQuery, setPageQuery] = useState('');
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const openNotes = useMemo(() => snap.notes.filter((n) => n.status !== 'done'), [snap.notes]);
  const doneNotes = useMemo(() => snap.notes.filter((n) => n.status === 'done')
    .sort((a, b) => completedAt(b) - completedAt(a)), [snap.notes]);
  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    if (!search) return doneNotes;
    return doneNotes.filter((n) => [
      n.question, n.capture.text, n.anchor?.pageTitle, n.anchor?.blockTitle, n.anchor?.sketchTabTitle,
      n.answer?.summary, n.answer?.pageTitle, intentLabel(n.intent), ...n.capture.parts?.map((p) => p.text) ?? [],
    ].join(' ').toLowerCase().includes(search));
  }, [doneNotes, query]);

  const days = useMemo(() => {
    const groups = new Map<string, DiaflexNote[]>();
    for (const note of filtered) {
      const date = new Date(completedAt(note)).toDateString();
      if (!groups.has(date)) groups.set(date, []);
      groups.get(date)!.push(note);
    }
    return groups;
  }, [filtered]);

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

  const send = async (noteIds: string[], mode: BatchMode = 'each') => {
    setMenuOpen(false);
    if (!noteIds.length || route.needsChoice) return;
    const batch = await sendNotes(noteIds, mode, route.target?.id);
    if (batch) {
      onToast(route.target ? 'Sent to ' + route.label : 'Saved locally. Ask your agent to answer sent notes.');
      setSelected(new Set());
    } else {
      onToast('Could not send. Check the chat and connection.');
    }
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
      tabIndex={-1}
      ref={focusOnOpen}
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
        {view === 'queue' && queuedIds.length > 0 && (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            title="Send every queued note to AI, each answered in place"
            disabled={route.needsChoice}
            onClick={() => void send(queuedIds)}
          >
            <Send size={12} /> Send all ({queuedIds.length})
          </button>
        )}
        <button type="button" className="icon-btn" aria-label="Close notes" title="Close (N)" onClick={onClose}>
          <X size={14} />
        </button>
      </header>

      <div className="notes-switch" role="group" aria-label="Note views">
        <button type="button" aria-pressed={view === 'queue'} onClick={() => setView('queue')}>
          <Inbox size={14} /> Queue ({openNotes.length})
        </button>
        <button type="button" aria-pressed={view === 'history'} onClick={() => { setMenuOpen(false); setView('history'); }}>
          <History size={14} /> History ({doneNotes.length})
        </button>
        <button type="button" aria-pressed={view === 'unopened'}
          onClick={() => { setMenuOpen(false); setView('unopened'); setAllPages(false); }}>
          <FilePlus2 size={14} /> Unopened ({unopenedPages.size})
        </button>
      </div>
      {view === 'queue' && (route.choices.length ? <SendDestination route={route} /> : (
        <div className="notes-agent-help">
          {import.meta.env.DEV ? <>
            <strong>No chat listening.</strong> Send saves questions locally. Paste this into a coding agent with this project open.
            <p>Read AGENTS.md and answer my sent Diaflex notes with <code>pnpm diaflex inbox</code>.</p>
          </> : <>Start <code>pnpm dev</code> and open its local URL to capture questions for an agent.</>}
        </div>
      ))}
      {view === 'unopened' ? (
        <div className="page-history-controls">
          <label className="notes-history-search">
            <Search size={14} />
            <input type="search" aria-label="Search pages" placeholder="Search by page or parent"
              value={pageQuery} onChange={(e) => setPageQuery(e.target.value)} />
          </label>
          <label><input type="checkbox" checked={allPages} onChange={e => setAllPages(e.target.checked)} /> All pages</label>
        </div>
      ) : view === 'history' ? (
        <label className="notes-history-search">
          <Search size={14} />
          <input type="search" aria-label="Search history" placeholder="Search notes, pages and answers"
            value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      ) : openNotes.length > 0 && (
        <div className="notes-bulk">
          <label className="notes-selectall">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => setSelected(allSelected ? new Set() : new Set(openNotes.map((n) => n.id)))}
            />
            {ids.length > 0 ? `${ids.length} selected` : 'Select all open'}
          </label>
          {ids.length > 0 && (
            <div className="notes-bulk-actions">
              <div className="split-btn" ref={menuRef}>
                <button type="button" className="btn btn-sm btn-primary" disabled={route.needsChoice} onClick={() => void send(ids)}>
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
                      <button key={mode} type="button" role="menuitem" disabled={route.needsChoice} onClick={() => void send(ids, mode)}>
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
      )}
      <div className="notes-scroll" key={view}>
        {view === 'unopened' ? (
          <PageHistory onlyUnopened={!allPages} query={pageQuery}
            onReveal={target => { onClose(); onReveal(target); }} />
        ) : view === 'history' && filtered.length === 0 ? (
          <div className="notes-empty">{query ? 'No matching notes.' : 'Answered and cleared notes will appear here.'}</div>
        ) : view === 'queue' && openNotes.length === 0 ? (
          <div className="notes-empty">
            <p>No open notes.</p>
            <p>Highlight text or mark an area with <kbd>Space</kbd>, or press it twice to ask anything. Press <kbd>↵</kbd> to send or <kbd>⌘↵</kbd> to queue.</p>
          </div>
        ) : view === 'history' ? (
          Array.from(days, ([day, notes]) => (
            <section key={day} className="history-day">
              <h3>{dayLabel(day)}</h3>
              <ul className="notes-list">
                {notes.map(note => (
                  <HistoryRow key={note.id} note={note} onReveal={target => { onClose(); onReveal(target); }} />
                ))}
              </ul>
            </section>
          ))
        ) : (
          <ul className="notes-list">
            {openNotes.map((n) => (
              <NoteRow key={n.id} note={n} selected={selected.has(n.id)} onToggle={() => toggle(n.id)}
                onReveal={(target) => { onClose(); onReveal(target); }} route={route} onSend={() => void send([n.id])} />
            ))}
          </ul>
        )}
      </div>
    </aside>,
    document.body
  );
};
