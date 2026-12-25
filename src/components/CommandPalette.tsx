import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FilePlus,
  FileText,
  Moon,
  PanelLeft,
  Pin,
  ScanSearch,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { OPEN_ASK_EVENT, OPEN_CAPTURE_EVENT, TOGGLE_NOTES_PANEL_EVENT } from '../notes/notesApi';
import { useWorkspace } from '../store/workspaceStore';
import { toggleColorScheme } from '../utils/theme';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onOpenExport: () => void;
  onTriggerImport: () => void;
  onTriggerPdfOpen: () => void;
}

interface PaletteItem {
  id: string;
  label: string;
  sub?: string;
  kind: 'page' | 'action';
  pageId?: string;
  run: (opts?: { newPane?: boolean; sticky?: boolean }) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  onOpenExport,
  onTriggerImport,
  onTriggerPdfOpen,
}) => {
  const { state, openPage, createPage, toggleSidebar, autoZoom, toggleAutoZoom, getPagePath } = useWorkspace();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  // Open/close native <dialog> via showModal() + Safari closedby fallback
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setQuery('');
      setSelectedIndex(0);
      dlg.showModal();
      inputRef.current?.focus();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;

    const onNativeClose = () => {
      dlg.returnValue = '';
      onClose();
    };
    dlg.addEventListener('close', onNativeClose);

    // Fallback light-dismiss for browsers without closedby (e.g. Safari)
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
  }, [onClose]);

  const items = useMemo<PaletteItem[]>(() => {
    if (!open) return [];
    const q = query.trim().toLowerCase();
    const pageItems: PaletteItem[] = Object.values(state.pages)
      .sort((a, b) => a.title.localeCompare(b.title))
      .map((p) => {
        const pathStr = getPagePath(p.id)
          .map((x) => x.title)
          .join(' / ');
        return {
          id: `pg-${p.id}`,
          label: p.title,
          sub: pathStr,
          kind: 'page',
          pageId: p.id,
          run: (opts) => openPage(p.id, opts),
        };
      });

    const actions: PaletteItem[] = [
      {
        id: 'act-new',
        label: 'New Page',
        sub: 'Create root page with canvas',
        kind: 'action',
        run: () => createPage(null, 'Untitled Page'),
      },
      {
        id: 'act-export',
        label: 'Export Markdown / Workspace ZIP',
        sub: 'Download compatible .md files',
        kind: 'action',
        run: () => onOpenExport(),
      },
      {
        id: 'act-open-pdf',
        label: 'Open PDF in Pane',
        sub: 'Load a research paper or PDF file to read beside notes',
        kind: 'action',
        run: () => onTriggerPdfOpen(),
      },
      {
        id: 'act-import',
        label: 'Import .pdf / .md / .excalidraw File',
        sub: 'Import PDF, Markdown, Mermaid or a sketch into a page',
        kind: 'action',
        run: () => onTriggerImport(),
      },
      {
        id: 'act-ask',
        label: 'Ask Anything (Space, Space)',
        sub: 'Start a new topic or follow up on this page, with nothing selected',
        kind: 'action',
        run: () => window.dispatchEvent(new CustomEvent(OPEN_ASK_EVENT)),
      },
      {
        id: 'act-capture',
        label: 'Ask About an Area (Space)',
        sub: 'Grab a region or highlighted text, then ask AI or save a note',
        kind: 'action',
        run: () => window.dispatchEvent(new CustomEvent(OPEN_CAPTURE_EVENT)),
      },
      {
        id: 'act-notes',
        label: 'Notes Queue (N)',
        sub: 'See saved and sent questions, ask AI about several at once',
        kind: 'action',
        run: () => window.dispatchEvent(new CustomEvent(TOGGLE_NOTES_PANEL_EVENT)),
      },
      {
        id: 'act-autozoom',
        label: autoZoom ? 'Turn Auto-Zoom Off (⌥Z)' : 'Turn Auto-Zoom On (⌥Z)',
        sub: autoZoom
          ? 'Switch to click-to-zoom so mouse wheel scrolls pages'
          : 'Mouse wheel zooms any hovered diagram or sketch immediately',
        kind: 'action',
        run: () => toggleAutoZoom(),
      },
      {
        id: 'act-theme',
        label: 'Toggle Light / Dark Theme',
        sub: 'Switch color scheme',
        kind: 'action',
        run: () => toggleColorScheme(),
      },
      {
        id: 'act-sidebar',
        label: 'Toggle Sidebar',
        sub: 'Show or hide filesystem tree',
        kind: 'action',
        run: () => toggleSidebar(),
      },
    ];

    const all = [...pageItems, ...actions];
    if (!q) return all;
    return all.filter(
      (item) =>
        item.label.toLowerCase().includes(q) || (item.sub?.toLowerCase().includes(q) ?? false)
    );
  }, [autoZoom, createPage, getPagePath, onOpenExport, onTriggerImport, open, openPage, query, state.pages, toggleAutoZoom, toggleSidebar]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const executeItem = (item: PaletteItem | undefined, e?: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean }) => {
    if (!item) return;
    onClose();
    item.run({
      newPane: Boolean(e?.metaKey || e?.ctrlKey),
      sticky: Boolean(e?.shiftKey),
    });
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label="Command palette"
      style={{ width: 540, marginTop: '12vh' }}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="cmd-input-row">
        <Search size={16} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
        <input
          ref={inputRef}
          className="cmd-input"
          placeholder="Jump to page or run command…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setSelectedIndex((i) => Math.min(items.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setSelectedIndex((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              executeItem(items[selectedIndex], e);
            }
          }}
        />
        <button
          type="button"
          className="icon-btn"
          aria-label="Close command palette"
          onClick={() => dialogRef.current?.close()}
        >
          <X size={15} />
        </button>
      </div>

      <div className="cmd-list scroller">
        {items.length === 0 ? (
          <div style={{ padding: '16px 12px', fontSize: 12.5, color: 'var(--text-muted)' }}>
            No matches
          </div>
        ) : (
          items.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              className={`cmd-item${idx === selectedIndex ? ' selected' : ''}`}
              onMouseEnter={() => setSelectedIndex(idx)}
              onClick={(e) => executeItem(item, e)}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                {item.kind === 'page' ? (
                  <FileText size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                ) : item.id === 'act-new' ? (
                  <FilePlus size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                ) : item.id === 'act-export' ? (
                  <Download size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                ) : item.id === 'act-import' ? (
                  <Upload size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                ) : item.id === 'act-autozoom' ? (
                  <ScanSearch size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                ) : item.id === 'act-theme' ? (
                  <Moon size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                ) : (
                  <PanelLeft size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                )}
                <span style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {item.label}
                </span>
              </div>
              <span className="cmd-item-sub">{item.sub}</span>
            </button>
          ))
        )}
      </div>

      <div
        className="modal-foot"
        style={{ justifyContent: 'space-between', fontSize: 11.5, color: 'var(--text-muted)' }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
          <span><kbd>↵</kbd> Open</span>
          <span><kbd>⌘↵</kbd> New Pane</span>
          <span><kbd>⇧↵</kbd> <Pin size={10} style={{ verticalAlign: 'middle' }} /> Sticky</span>
        </span>
        <span><kbd>Esc</kbd> Close</span>
      </div>
    </dialog>
  );
};
