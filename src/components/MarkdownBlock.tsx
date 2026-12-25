import { inlineSketches, inlineToken } from '../utils/inlineSketches';
import { InlineSketch } from './InlineSketch';
import { LinkPicker } from './LinkPicker';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Columns3, PenTool, Rows3, Trash2 } from 'lucide-react';
import { useWorkspace } from '../store/workspaceStore';
import type { DrillLink } from '../types/model';
import { markdownToHtml } from '../utils/markdownRender';
import { findTables, sanitizeCell, toggleTask, updateTable, type MdTable } from '../utils/markdownTable';
import { resolvePageRef } from '../utils/pageLinks';
import { safeSetHTML } from '../utils/sanitize';
import { hydrateVisualTokens } from '../utils/visualTokens';

interface MarkdownBlockProps {
  blockId: string;
  pageId: string;
  paneId: string;
  content: string;
  /** Edit mode: one click starts editing. View mode: it takes a double-click. */
  editable: boolean;
  openDrillLinkMap: Record<string, DrillLink>;
  onChange: (next: string) => void;
  /** The text editor was closed (a pasted ```mermaid flowchart becomes a diagram here) */
  onDone: () => void;
}

/** A table cell being edited: `row` -1 is the header row. */
interface CellRef {
  t: number;
  row: number;
  col: number;
}

type TableOp = 'row' | 'col' | 'del-row' | 'del-col';

function readCell(table: MdTable | undefined, cell: CellRef): string {
  if (!table) return '';
  return (cell.row < 0 ? table.header[cell.col] : table.rows[cell.row]?.[cell.col]) ?? '';
}

function writeCell(table: MdTable, cell: CellRef, value: string): void {
  if (cell.row < 0) {
    table.header[cell.col] = value;
    return;
  }
  const row = table.rows[cell.row];
  if (!row) return;
  while (row.length < table.header.length) row.push('');
  row[cell.col] = value;
}

/**
 * Best-effort mapping from a click in the rendered text to the matching place in the
 * Markdown source, so the caret lands where you clicked instead of at the end.
 */
function guessSourceOffset(content: string, x: number, y: number): number | null {
  const doc = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };
  let node: Node | undefined;
  let offset = 0;
  const range = doc.caretRangeFromPoint?.(x, y);
  if (range) {
    node = range.startContainer;
    offset = range.startOffset;
  } else {
    const pos = doc.caretPositionFromPoint?.(x, y);
    if (pos) {
      node = pos.offsetNode;
      offset = pos.offset;
    }
  }
  if (!node || node.nodeType !== Node.TEXT_NODE) return null;
  const text = node.textContent ?? '';
  const unique = (snippet: string) => {
    const first = content.indexOf(snippet);
    return first >= 0 && content.indexOf(snippet, first + 1) < 0 ? first : -1;
  };
  for (let len = Math.min(offset, 28); len >= 3; len--) {
    const at = unique(text.slice(offset - len, offset));
    if (at >= 0) return at + len;
  }
  for (let len = Math.min(text.length - offset, 28); len >= 3; len--) {
    const at = unique(text.slice(offset, offset + len));
    if (at >= 0) return at;
  }
  return null;
}

/**
 * Replacing the text of a block resets the browser's scroll anchor. Remember the paragraph at the
 * top of the screen, and return a function that puts it back where it was.
 */
function readingPlace(el: HTMLElement): (() => void) | undefined {
  const scroller = el.closest<HTMLElement>('.pane-body');
  if (!scroller || !el.childElementCount) return;
  const top = scroller.getBoundingClientRect().top;
  // The block starts on screen, so its own top is already a steady anchor.
  if (el.getBoundingClientRect().top >= top) return;
  const reading = Array.from(el.children).find(child => child.getBoundingClientRect().bottom > top);
  if (!reading) return;
  const { textContent: text, tagName } = reading;
  const offset = reading.getBoundingClientRect().top;
  return () => {
    const same = Array.from(el.children).filter(child => child.tagName === tagName && child.textContent === text);
    if (same.length === 1) scroller.scrollTop += same[0].getBoundingClientRect().top - offset;
  };
}

const CellEditor: React.FC<{
  initial: string;
  style: React.CSSProperties;
  draftRef: React.MutableRefObject<string>;
  onCommit: (value: string, move?: 'next' | 'prev') => void;
  onCancel: () => void;
}> = ({ initial, style, draftRef, onCommit, onCancel }) => {
  const [draft, setDraft] = useState(initial);
  const closedRef = useRef(false);
  const ref = useRef<HTMLTextAreaElement | null>(null);
  draftRef.current = draft;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.select();
  }, []);

  // Grow with the text so a long cell is never edited through a keyhole
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [draft, style.width]);

  return (
    <textarea
      ref={ref}
      className="md-cell-editor"
      style={style}
      rows={1}
      value={draft}
      spellCheck={false}
      aria-label="Edit table cell (Markdown)"
      onChange={(e) => setDraft(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onBlur={() => {
        if (closedRef.current) return;
        closedRef.current = true;
        onCommit(draft);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          closedRef.current = true;
          onCommit(draft);
        } else if (e.key === 'Tab') {
          e.preventDefault();
          closedRef.current = true;
          onCommit(draft, e.shiftKey ? 'prev' : 'next');
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closedRef.current = true;
          onCancel();
        }
      }}
    />
  );
};

export const MarkdownBlockView: React.FC<MarkdownBlockProps> = ({
  blockId,
  pageId,
  paneId,
  content,
  editable,
  openDrillLinkMap,
  onChange,
  onDone,
}) => {
  const {
    state,
    openPage,
    createPage,
    hoveredLinkPageId,
    setHoveredLinkPageId,
    autoEditBlockId,
    clearAutoEdit,
  } = useWorkspace();

  const [editing, setEditing] = useState(() => autoEditBlockId === blockId);
  const [cell, setCell] = useState<CellRef | null>(null);
  /** Table containers currently in the DOM, tagged with the HTML they were rendered from */
  const [rendered, setRendered] = useState<{ html: string; tables: HTMLElement[]; slots?: HTMLElement[] }>({ html: '', tables: [] });
  const sketches = useMemo(() => content.includes('!`sketch ') ? inlineSketches(content) : [], [content]);
  const viewRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const caretRef = useRef<number | null>(null);
  const cellDraftRef = useRef('');
  const cellClosedAtRef = useRef(0);

  const closeEditor = () => {
    setEditing(false);
    onDone();
  };

  const pages = state.pages;
  const isEmpty = content.trim() === '';

  const html = useMemo(
    () =>
      isEmpty
        ? '<p class="md-block-placeholder">Click to write…</p>'
        : markdownToHtml(content, {
            resolvePage: (ref) => resolvePageRef(pages, ref, pageId),
            shelvedTitle: ref => {
              for (const item of state.shelf ?? []) {
                const target = resolvePageRef(item.pages, ref, pageId);
                if (target) return target.title;
              }
            },
          }),
    [content, isEmpty, pages, pageId, state.shelf]
  );
  const tables = useMemo(() => findTables(content), [content]);

  // A block that was just added opens ready to type in
  useEffect(() => {
    if (autoEditBlockId === blockId) {
      setEditing(true);
      clearAutoEdit();
    }
  }, [autoEditBlockId, blockId, clearAutoEdit]);

  // Render the Markdown, then note where its tables ended up
  useEffect(() => {
    const el = viewRef.current;
    if (editing || !el) {
      setRendered((prev) => (prev.tables.length > 0 || prev.html ? { html: '', tables: [] } : prev));
      return;
    }
    let cancelled = false;
    const place = readingPlace(el);
    void safeSetHTML(el, html).then(() => {
      if (cancelled) return;
      hydrateVisualTokens(el);
      place?.();
      setRendered({ html, slots: Array.from(el.querySelectorAll<HTMLElement>('.inline-slot')), tables: Array.from(el.querySelectorAll<HTMLElement>('.md-table-block')) });
    });
    return () => {
      cancelled = true;
    };
  }, [html, editing]);

  const domFresh = rendered.html === html && !editing;
  const tableEls = domFresh ? rendered.tables : [];

  // Mark page links whose target is open in another pane with that drill-down's colour
  useEffect(() => {
    const el = viewRef.current;
    if (!el || !domFresh) return;
    el.querySelectorAll<HTMLAnchorElement>('a.md-page-link').forEach((a) => {
      const href = a.getAttribute('href') ?? '';
      const id = href.startsWith('#page:') ? decodeURIComponent(href.slice(6)) : null;
      const link = id ? openDrillLinkMap[id] : undefined;
      const open = Boolean(link && link.parentPageId === pageId);
      a.classList.toggle('is-open', open);
      a.classList.toggle('is-hot', open && hoveredLinkPageId === id);
      if (open && link) {
        a.style.setProperty('--link-color', link.color);
        a.dataset.connection = String(link.index);
      } else {
        a.style.removeProperty('--link-color');
        delete a.dataset.connection;
      }
    });
  }, [domFresh, rendered, openDrillLinkMap, hoveredLinkPageId, pageId]);

  // Source editor: focus, place the caret, grow to fit
  useEffect(() => {
    const ta = textareaRef.current;
    if (!editing || !ta) return;
    ta.focus();
    const at = caretRef.current ?? ta.value.length;
    caretRef.current = null;
    ta.setSelectionRange(at, at);
    ta.style.height = 'auto';
    ta.style.height = `${Math.max(64, ta.scrollHeight + 2)}px`;
  }, [editing]);

  // After inserting a link, put the caret back behind it
  useEffect(() => {
    const ta = textareaRef.current;
    if (!editing || !ta || caretRef.current === null) return;
    ta.focus();
    ta.setSelectionRange(caretRef.current, caretRef.current);
    caretRef.current = null;
    ta.style.height = 'auto';
    ta.style.height = `${Math.max(64, ta.scrollHeight + 2)}px`;
  }, [content, editing]);

  const cellEl = useMemo(() => {
    if (!cell) return null;
    const block = tableEls[cell.t];
    if (!block) return null;
    const rowEl =
      cell.row < 0 ? block.querySelector('thead tr') : block.querySelectorAll('tbody tr')[cell.row];
    return (rowEl?.children[cell.col] as HTMLElement | undefined) ?? null;
  }, [cell, tableEls]);

  // Where the cell sits inside its table block: the editor floats over it from there, so it
  // can be wider and taller than a narrow cell without being clipped by the table's scroller
  const [cellBox, setCellBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const block = cell ? tableEls[cell.t] : undefined;
    if (!cellEl || !block) {
      setCellBox(null);
      return;
    }
    cellEl.classList.add('is-cell-editing');
    const b = block.getBoundingClientRect();
    const c = cellEl.getBoundingClientRect();
    const width = Math.min(Math.max(c.width, 240), b.width);
    setCellBox({
      left: Math.max(0, Math.min(c.left - b.left, b.width - width)),
      top: c.top - b.top,
      width,
      height: c.height,
    });
    return () => cellEl.classList.remove('is-cell-editing');
  }, [cell, cellEl, tableEls]);

  const commitCell = (value: string, move?: 'next' | 'prev') => {
    if (!cell) return;
    const clean = sanitizeCell(value);
    let nextCell: CellRef | null = null;
    const next = updateTable(content, cell.t, (tb) => {
      writeCell(tb, cell, clean);
      if (!move) return;
      const cols = tb.header.length;
      const flat = (cell.row + 1) * cols + cell.col + (move === 'next' ? 1 : -1);
      if (flat < 0) return;
      const row = Math.floor(flat / cols) - 1;
      // Tabbing out of the last cell adds a row, like a spreadsheet
      if (row >= tb.rows.length) tb.rows.push(Array.from({ length: cols }, () => ''));
      nextCell = { t: cell.t, row, col: flat % cols };
    });
    if (next !== content) onChange(next);
    cellClosedAtRef.current = Date.now();
    setCell(nextCell);
  };

  const tableOp = (t: number, op: TableOp) => {
    const active = cell && cell.t === t ? cell : null;
    let nextCell: CellRef | null = active;
    const next = updateTable(content, t, (tb) => {
      if (active) writeCell(tb, active, sanitizeCell(cellDraftRef.current));
      const cols = tb.header.length;
      if (op === 'row') {
        const at = active ? active.row + 1 : tb.rows.length;
        tb.rows.splice(at, 0, Array.from({ length: cols }, () => ''));
        nextCell = { t, row: at, col: active?.col ?? 0 };
      } else if (op === 'col') {
        const at = active ? active.col + 1 : cols;
        tb.header.splice(at, 0, 'Column');
        tb.aligns.splice(at, 0, '---');
        for (const row of tb.rows) {
          while (row.length < cols) row.push('');
          row.splice(at, 0, '');
        }
        nextCell = { t, row: active?.row ?? -1, col: at };
      } else if (op === 'del-row' && active && active.row >= 0) {
        tb.rows.splice(active.row, 1);
        nextCell = null;
      } else if (op === 'del-col' && active && cols > 1) {
        tb.header.splice(active.col, 1);
        tb.aligns.splice(active.col, 1);
        for (const row of tb.rows) row.splice(active.col, 1);
        nextCell = null;
      }
    });
    if (next !== content) onChange(next);
    setCell(nextCell);
  };

  const onViewClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('.md-table-tools, .md-cell-editor')) return;

    const anchor = target.closest('a');
    if (anchor) {
      const href = anchor.getAttribute('href') ?? '';
      const nav = { newPane: e.metaKey || e.ctrlKey, sourcePaneId: paneId };
      if (href.startsWith('#page:')) {
        e.preventDefault();
        openPage(decodeURIComponent(href.slice(6)), nav);
      } else if (href.startsWith('#new:')) {
        // A link to a page that does not exist yet creates it, underneath this page
        e.preventDefault();
        createPage(pageId, decodeURIComponent(href.slice(5)), undefined, nav);
      } else if (href.startsWith('#')) {
        e.preventDefault();
      }
      return;
    }

    if (target instanceof HTMLInputElement && target.type === 'checkbox') {
      e.preventDefault();
      const boxes = Array.from(viewRef.current?.querySelectorAll('li.md-task input') ?? []);
      const idx = boxes.indexOf(target);
      if (idx >= 0) onChange(toggleTask(content, idx));
      return;
    }

    const cellTarget = target.closest('td, th') as HTMLTableCellElement | null;
    // Already editing this table: one click moves to another cell
    const hopping = Boolean(cellTarget) && Date.now() - cellClosedAtRef.current < 600;

    // View mode asks for a double-click so reading and selecting text never edits by accident
    if (!isEmpty && !hopping && (editable ? e.detail !== 1 : e.detail !== 2)) return;
    if (editable && !hopping && window.getSelection()?.toString()) return;

    const block = cellTarget?.closest<HTMLElement>('.md-table-block');
    if (cellTarget && block) {
      const t = tableEls.indexOf(block);
      const rowEl = cellTarget.parentElement as HTMLTableRowElement | null;
      if (t >= 0 && rowEl) {
        const inHead = rowEl.parentElement?.tagName === 'THEAD';
        const row = inHead ? -1 : Array.from(rowEl.parentElement?.children ?? []).indexOf(rowEl);
        window.getSelection()?.removeAllRanges();
        setCell({ t, row, col: cellTarget.cellIndex });
        return;
      }
    }

    caretRef.current = isEmpty ? 0 : guessSourceOffset(content, e.clientX, e.clientY);
    setEditing(true);
  };

  const insert = (id?: string) => {
    const ta = textareaRef.current;
    const start = ta?.selectionStart ?? content.length;
    const end = ta?.selectionEnd ?? content.length;
    const selected = content.slice(start, end);
    const label = selected && !/[\[\]\n]/.test(selected) ? '|' + selected : '';
    const link = id ? `[[${id}${label}]]` : inlineToken([]);
    caretRef.current = start + link.length;
    onChange(content.slice(0, start) + link + content.slice(end));
  };

  if (editing) {
    return (
      <div
        key="editor"
        ref={editorRef}
        className="md-block-editor"
        onBlur={(e) => {
          // Stay open while focus moves between the text and the editor's own controls
          if (!editorRef.current?.contains(e.relatedTarget as Node | null)) closeEditor();
        }}
      >
        <div className="md-editor-bar">
          <span>Markdown · Esc or click away when done</span>
          <div className="md-editor-actions">
            <LinkPicker pageId={pageId} insert={insert} />
            <button type="button" className="icon-btn" title="Insert inline sketch" onClick={() => insert()}>
              <PenTool size={12} /> Sketch
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={closeEditor}>
              <Check size={13} /> Done
            </button>
          </div>
        </div>
        <textarea
          ref={textareaRef}
          className="md-textarea scroller"
          value={content}
          placeholder="Write Markdown: # headings, - lists, | tables |, `code`, [[Page Title]] links…"
          onChange={(e) => {
            onChange(e.target.value);
            e.currentTarget.style.height = 'auto';
            e.currentTarget.style.height = `${Math.max(64, e.currentTarget.scrollHeight + 2)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && e.key === 'Enter')) {
              e.preventDefault();
              closeEditor();
            }
          }}
        />
      </div>
    );
  }

  return (
    <>
      <div
        key="view"
        ref={viewRef}
        className={`md-block-view md-prose${editable ? ' is-editable' : ''}${isEmpty ? ' is-empty' : ''}`}
        onClick={onViewClick}
        onMouseOver={(e) => {
          const a = (e.target as HTMLElement).closest('a.md-page-link.is-open');
          const href = a?.getAttribute('href') ?? '';
          if (href.startsWith('#page:')) setHoveredLinkPageId(decodeURIComponent(href.slice(6)));
        }}
        onMouseOut={(e) => {
          if ((e.target as HTMLElement).closest('a.md-page-link.is-open')) setHoveredLinkPageId(null);
        }}
      />

      {domFresh && sketches.map(({ json, start, end }, i) => {
        const slot = rendered.slots?.[i];
        return slot && createPortal(
          <InlineSketch id={blockId + '-' + i} json={json}
            save={token => onChange(content.slice(0, start) + token + content.slice(end))} />,
          slot, i + json);
      })}
      {tableEls.map((blockEl, t) => {
        const active = cell?.t === t ? cell : null;
        const cols = tables[t]?.header.length ?? 0;
        return createPortal(
          <div
            className={`md-table-tools${active ? ' is-active' : ''}`}
            // While a cell is being edited the tools sit right above it
            style={active && cellBox ? { top: cellBox.top - 25, left: cellBox.left, right: 'auto' } : undefined}
            // Keep focus (and the unsaved text) in the cell while a tool is clicked
            onMouseDown={(e) => e.preventDefault()}
          >
            <button
              type="button"
              title={active ? 'Insert a row below this one' : 'Add a row'}
              onClick={() => tableOp(t, 'row')}
            >
              <Rows3 size={11} /> Add row
            </button>
            <button
              type="button"
              title={active ? 'Insert a column to the right of this one' : 'Add a column'}
              onClick={() => tableOp(t, 'col')}
            >
              <Columns3 size={11} /> Add column
            </button>
            {active && active.row >= 0 && (
              <button type="button" className="danger" title="Delete this row" onClick={() => tableOp(t, 'del-row')}>
                <Trash2 size={11} /> Delete row
              </button>
            )}
            {active && cols > 1 && (
              <button type="button" className="danger" title="Delete this column" onClick={() => tableOp(t, 'del-col')}>
                <Trash2 size={11} /> Delete column
              </button>
            )}
          </div>,
          blockEl,
          `tools-${t}`
        );
      })}

      {cell &&
        cellBox &&
        tableEls[cell.t] &&
        createPortal(
          <CellEditor
            key={`${cell.t}:${cell.row}:${cell.col}`}
            initial={readCell(tables[cell.t], cell)}
            style={{ left: cellBox.left, top: cellBox.top, width: cellBox.width, minHeight: cellBox.height }}
            draftRef={cellDraftRef}
            onCommit={commitCell}
            onCancel={() => setCell(null)}
          />,
          tableEls[cell.t],
          'cell-editor'
        )}
    </>
  );
};
