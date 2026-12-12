import { PageShelf } from './PageShelf';
import { PAGE_DRAG_TYPE } from '../utils/paneDrop';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Columns2,
  Copy,
  Download,
  FileText,
  Folder,
  FolderOpen,
  Lock,
  Moon,
  MoreHorizontal,
  Palette,
  PanelLeftClose,
  Pin,
  PinOff,
  Plus,
  Search,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { SIDEBAR_WIDTH, useWorkspace } from '../store/workspaceStore';
import type { PageItem } from '../types/model';
import { flattenLeafBlocks } from '../utils/pageBlocks';
import { getEffectiveScheme, subscribeColorScheme, toggleColorScheme } from '../utils/theme';

const NARROW_WIDTH = 148;

interface SidebarProps {
  onOpenCommandPalette: () => void;
  onOpenExportModal: (pageId?: string) => void;
  /** Opens the workspace default colour key */
  onOpenColorKey: () => void;
  onImportFiles: (parentId: string | null) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  onOpenCommandPalette,
  onOpenExportModal,
  onOpenColorKey,
  onImportFiles,
}) => {
  const {
    state,
    unopenedPages,
    toggleExpand,
    setSidebarWidth,
    toggleSidebar,
    createPage,
    renamePage,
    deletePage,
    archivePage,
    duplicatePage,
    movePage,
    openPage,
    togglePinPage,
    movePinnedPage,
  } = useWorkspace();

  const [query, setQuery] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  /** Reordering pinned folders: where the dragged pin would land */
  const [pinDrop, setPinDrop] = useState<{ id: string; after: boolean } | null>(null);
  const [resizing, setResizing] = useState(false);
  const compact = state.sidebarWidth < 212;
  const previousWidth = useRef(SIDEBAR_WIDTH.default);
  const [scheme, setScheme] = useState<'light' | 'dark'>(getEffectiveScheme);
  const [ctxMenu, setCtxMenu] = useState<{ pageId: string; x: number; y: number } | null>(null);
  const ctxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => subscribeColorScheme(() => setScheme(getEffectiveScheme())), []);

  useEffect(() => {
    if (!ctxMenu) return;
    const onDown = (e: MouseEvent) => {
      if (ctxRef.current && !ctxRef.current.contains(e.target as Node)) {
        setCtxMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCtxMenu(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [ctxMenu]);

  const childrenMap = useMemo(() => {
    const map = new Map<string | null, PageItem[]>();
    for (const p of Object.values(state.pages)) {
      const key = p.parentId && state.pages[p.parentId] ? p.parentId : null;
      const list = map.get(key) ?? [];
      list.push(p);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.order - b.order);
    }
    return map;
  }, [state.pages]);

  const pinnedPages = useMemo(
    () =>
      (state.pinnedPageIds ?? [])
        .map((id) => state.pages[id])
        .filter((p): p is PageItem => Boolean(p && !p.parentId)),
    [state.pinnedPageIds, state.pages]
  );
  const pinnedIds = useMemo(() => new Set(pinnedPages.map((p) => p.id)), [pinnedPages]);

  const activePane = state.panes.find((p) => p.id === state.activePaneId);
  const stickyPageIds = useMemo(
    () => new Set(state.panes.filter((p) => p.sticky).map((p) => p.pageId)),
    [state.panes]
  );

  const filteredPages = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return Object.values(state.pages)
      .filter((p) => p.title.toLowerCase().includes(q))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [query, state.pages]);

  const toggleWidth = () => {
    if (state.sidebarWidth <= NARROW_WIDTH) {
      setSidebarWidth(previousWidth.current);
    } else {
      previousWidth.current = state.sidebarWidth;
      setSidebarWidth(NARROW_WIDTH);
    }
  };

  const startResize = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setResizing(true);
    const startX = e.clientX;
    const startW = state.sidebarWidth;
    const onMove = (ev: PointerEvent) => {
      setSidebarWidth(startW + (ev.clientX - startX));
    };
    const onUp = () => {
      setResizing(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const commitRename = () => {
    if (renamingId) {
      renamePage(renamingId, renameDraft);
      setRenamingId(null);
    }
  };

  const openContextFor = (pageId: string, x: number, y: number) => {
    const clampedX = Math.min(x, window.innerWidth - 204);
    const clampedY = Math.min(y, window.innerHeight - 320);
    setCtxMenu({ pageId, x: clampedX, y: clampedY });
  };

  const clearDrag = () => {
    setDraggedId(null);
    setDragOverId(null);
    setPinDrop(null);
  };

  const renderNode = (page: PageItem, depth: number, inPinned = false) => {
    // A pinned folder's own row reorders among pins when another pin is dragged onto it
    const pinRow = inPinned && depth === 0;
    const draggingPin = Boolean(draggedId && pinnedIds.has(draggedId));
    const kids = childrenMap.get(page.id) ?? [];
    const hasKids = kids.length > 0;
    const expanded = Boolean(state.expandedPageIds[page.id]);
    const isActive = activePane?.pageId === page.id;
    const isSticky = stickyPageIds.has(page.id);
    const diagramCount = compact ? 0 : flattenLeafBlocks(page.blocks).filter(
      (b) => b.type === 'diagram' || b.type === 'sketch'
    ).length;

    return (
      <React.Fragment key={page.id}>
        <div
          className={`tree-row${isActive ? ' open-active' : ''}${dragOverId === page.id ? ' drag-over' : ''}${
            pinRow && pinDrop?.id === page.id ? (pinDrop.after ? ' pin-drop-after' : ' pin-drop-before') : ''
          }`}
          style={{ paddingLeft: `min(${2 + depth * (compact ? 8 : 10)}px, 30%)` }}
          data-root={depth === 0 || undefined}
          data-page-link={page.id}
          draggable={renamingId !== page.id}
          onDragStart={(e) => {
            setDraggedId(page.id);
            e.dataTransfer.setData(PAGE_DRAG_TYPE, page.id);
            e.dataTransfer.effectAllowed = 'copyMove';
          }}
          onDragOver={(e) => {
            if (!draggedId || draggedId === page.id) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (pinRow && draggingPin) {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setPinDrop({ id: page.id, after: e.clientY > r.top + r.height / 2 });
              setDragOverId(null);
              return;
            }
            if (draggingPin && inPinned) return;
            setDragOverId(page.id);
          }}
          onDragLeave={() => {
            if (dragOverId === page.id) setDragOverId(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (draggedId && draggedId !== page.id) {
              if (pinRow && draggingPin && pinDrop) {
                const ids = pinnedPages.map((p) => p.id).filter((id) => id !== draggedId);
                const at = ids.indexOf(pinDrop.id);
                movePinnedPage(draggedId, pinDrop.after ? at + 1 : at);
              } else if (!(draggingPin && inPinned)) {
                movePage(draggedId, page.id);
              }
            }
            clearDrag();
          }}
          onDragEnd={clearDrag}
          onClick={(e) => {
            if (renamingId === page.id) return;
            openPage(page.id, { newPane: e.metaKey || e.ctrlKey });
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            openContextFor(page.id, e.clientX, e.clientY);
          }}
        >
          <button
            type="button"
            className="tree-chevron"
            aria-label={expanded ? `Collapse ${page.title}` : `Expand ${page.title}`}
            style={{ visibility: hasKids ? 'visible' : 'hidden' }}
            onClick={(e) => {
              e.stopPropagation();
              toggleExpand(page.id);
            }}
          >
            {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </button>

          {/* Every top-level page is a folder (open icon when expanded with sub-pages); nested pages stay pages */}
          {depth === 0 ? (
            hasKids && expanded ? (
              <FolderOpen size={14} style={{ flexShrink: 0, color: 'var(--text-muted)' }} />
            ) : (
              <Folder size={14} style={{ flexShrink: 0, color: 'var(--text-muted)' }} />
            )
          ) : (
            <FileText size={14} style={{ flexShrink: 0, color: 'var(--text-muted)' }} />
          )}

          {unopenedPages.has(page.id) && <span className="unopened-mark" title="Unopened page" />}
          {renamingId === page.id ? (
            <input
              className="tree-rename-input"
              value={renameDraft}
              autoFocus
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setRenameDraft(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename();
                if (e.key === 'Escape') setRenamingId(null);
              }}
            />
          ) : (
            <span className="tree-title" title={page.title}>
              {page.title}
            </span>
          )}

          <div className="tree-badges">
            {isSticky && <span className="tree-dot-pin" title="Pinned in sticky pane" />}
            {page.pdf && <span className="pdf-tree-badge">PDF</span>}
            {diagramCount > 0 && (
              <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{diagramCount}</span>
            )}
          </div>

          <div className="tree-actions" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 22, height: 22, minWidth: 22 }}
              title="New child page"
              aria-label={`Add child page inside ${page.title}`}
              onClick={() => createPage(page.id, 'Untitled Page')}
            >
              <Plus size={13} />
            </button>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 22, height: 22, minWidth: 22 }}
              title="Actions"
              aria-label={`Actions for ${page.title}`}
              onClick={(e) => {
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                openContextFor(page.id, rect.left, rect.bottom + 4);
              }}
            >
              <MoreHorizontal size={13} />
            </button>
          </div>
        </div>
        {hasKids && expanded && kids.map((child) => renderNode(child, depth + 1, inPinned))}
      </React.Fragment>
    );
  };

  if (state.sidebarCollapsed) {
    return null;
  }

  return (
    <aside className={compact ? 'sidebar compact' : 'sidebar'} style={{ width: state.sidebarWidth }}>
      <div className="sidebar-top">
        <div className="brand">
          <span className="brand-mark">D</span>
          {state.sidebarWidth >= 172 && <span>Diaflex</span>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <button
            type="button"
            className="icon-btn"
            title="Command Palette (Cmd+K)"
            aria-label="Open command palette"
            onClick={onOpenCommandPalette}
          >
            <kbd>⌘K</kbd>
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
            onClick={toggleSidebar}
          >
            <PanelLeftClose size={15} />
          </button>
        </div>
      </div>

      <div className="sidebar-search">
        <div className="sidebar-search-wrap">
          <Search size={13} className="sidebar-search-icon" />
          <input
            type="search"
            className="sidebar-search-input"
            aria-label="Filter pages"
            placeholder="Filter pages..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {!filteredPages && pinnedPages.length > 0 && (
        <>
          <div className="sidebar-section-bar">
            <span>Pinned</span>
          </div>
          <div className="tree-pinned">{pinnedPages.map((p) => renderNode(p, 0, true))}</div>
        </>
      )}

      <div className="sidebar-section-bar">
        <span>Pages</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 22, height: 22, minWidth: 22 }}
            title="Import .pdf, .md, .excalidraw, or .json"
            aria-label="Import file"
            onClick={() => onImportFiles(null)}
          >
            <Upload size={13} />
          </button>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 22, height: 22, minWidth: 22 }}
            title="New root page"
            aria-label="Create new root page"
            onClick={() => createPage(null, 'Untitled Page')}
          >
            <Plus size={14} />
          </button>
        </div>
      </div>

      <div
        className="tree-scroll scroller"
        onDragOver={(e) => {
          if (draggedId) e.preventDefault();
        }}
        onDrop={(e) => {
          if (draggedId && e.target === e.currentTarget) {
            e.preventDefault();
            movePage(draggedId, null);
          }
          clearDrag();
        }}
      >
        {filteredPages ? (
          filteredPages.length === 0 ? (
            <div style={{ padding: '12px 10px', fontSize: 12, color: 'var(--text-muted)' }}>
              No matching pages
            </div>
          ) : (
            filteredPages.map((p) => (
              <div
                key={p.id}
                className={`tree-row${activePane?.pageId === p.id ? ' open-active' : ''}`}
                style={{ paddingLeft: 4 }}
                data-page-link={p.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(PAGE_DRAG_TYPE, p.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={(e) => openPage(p.id, { newPane: e.metaKey || e.ctrlKey })}
              >
                <FileText size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                {unopenedPages.has(p.id) && <span className="unopened-mark" title="Unopened page" />}
                <span className="tree-title" title={p.title}>{p.title}</span>
              </div>
            ))
          )
        ) : (
          (childrenMap.get(null) ?? []).filter((p) => !pinnedIds.has(p.id)).map((rootPage) => renderNode(rootPage, 0))
        )}
      </div>

      <PageShelf />
      <div className="sidebar-footer">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          title="Export .md"
          aria-label="Export .md"
          onClick={() => onOpenExportModal()}
        >
          <Download size={13} />
          {state.sidebarWidth >= 232 && 'Export .md'}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-label="Color key"
          title="Workspace color key: what each color means in every diagram"
          onClick={onOpenColorKey}
        >
          <Palette size={13} />
          {state.sidebarWidth >= 232 && 'Color key'}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          title={scheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-label={scheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          onClick={() => setScheme(toggleColorScheme())}
        >
          {scheme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
        </button>
      </div>

      <div
        className={`resize-handle-x${resizing ? ' dragging' : ''}`}
        role="separator"
        tabIndex={0}
        aria-label="Sidebar width"
        aria-orientation="vertical"
        aria-valuemin={SIDEBAR_WIDTH.min}
        aria-valuemax={SIDEBAR_WIDTH.max}
        aria-valuenow={state.sidebarWidth}
        title="Drag to resize, double-click to switch widths"
        onDoubleClick={toggleWidth}
        onKeyDown={(e) => {
          if (e.key === 'Enter') toggleWidth();
          else if (e.key === 'ArrowLeft') setSidebarWidth(state.sidebarWidth - 8);
          else if (e.key === 'ArrowRight') setSidebarWidth(state.sidebarWidth + 8);
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
        onPointerDown={startResize}
      />

      {ctxMenu && state.pages[ctxMenu.pageId] && (
        <div
          ref={ctxRef}
          className="ctx-menu"
          role="menu"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
        >
          <button
            type="button"
            className="ctx-menu-item"
            onClick={() => {
              createPage(ctxMenu.pageId, 'Untitled Page');
              setCtxMenu(null);
            }}
          >
            <Plus size={14} /> New child page
          </button>
          <button
            type="button"
            className="ctx-menu-item"
            onClick={() => {
              openPage(ctxMenu.pageId, { newPane: true });
              setCtxMenu(null);
            }}
          >
            <Columns2 size={14} /> Open in new pane
          </button>
          <button
            type="button"
            className="ctx-menu-item"
            onClick={() => {
              openPage(ctxMenu.pageId, { sticky: true });
              setCtxMenu(null);
            }}
          >
            <Lock size={14} /> Open as sticky pane
          </button>
          {!state.pages[ctxMenu.pageId].parentId && (
            <button
              type="button"
              className="ctx-menu-item"
              onClick={() => {
                togglePinPage(ctxMenu.pageId);
                setCtxMenu(null);
              }}
            >
              {pinnedIds.has(ctxMenu.pageId) ? (
                <>
                  <PinOff size={14} /> Unpin
                </>
              ) : (
                <>
                  <Pin size={14} /> Pin to top
                </>
              )}
            </button>
          )}
          <div className="ctx-menu-sep" />
          <button
            type="button"
            className="ctx-menu-item"
            onClick={() => {
              setRenamingId(ctxMenu.pageId);
              setRenameDraft(state.pages[ctxMenu.pageId].title);
              setCtxMenu(null);
            }}
          >
            <FileText size={14} /> Rename
          </button>
          <button
            type="button"
            className="ctx-menu-item"
            onClick={() => {
              duplicatePage(ctxMenu.pageId);
              setCtxMenu(null);
            }}
          >
            <Copy size={14} /> Duplicate
          </button>
          <button
            type="button"
            className="ctx-menu-item"
            onClick={() => {
              onOpenExportModal(ctxMenu.pageId);
              setCtxMenu(null);
            }}
          >
            <Download size={14} /> Export .md
          </button>
          <div className="ctx-menu-sep" />
          <button className="ctx-menu-item" onClick={() => {
            archivePage(ctxMenu.pageId);
            setCtxMenu(null);
          }}>
            <Archive size={14} /> Archive
          </button>
          <button
            type="button"
            className="ctx-menu-item danger"
            onClick={() => {
              deletePage(ctxMenu.pageId);
              setCtxMenu(null);
            }}
          >
            <Trash2 size={14} /> Move to Trash
          </button>
        </div>
      )}
    </aside>
  );
};
