import { PageShelf } from './PageShelf';
import { rowDrop, validTreeDrop, type TreeDrop } from '../utils/treeDrop';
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
    dropPage,
    openPage,
  } = useWorkspace();

  const [query, setQuery] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<TreeDrop | null>(null);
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
  const activePageId = activePane?.pageId;
  const treeRef = useRef<HTMLDivElement | null>(null);

  // Opening a page from a link, a diagram or the palette brings its row into view
  useEffect(() => {
    if (activePageId) treeRef.current?.querySelector('.open-active')?.scrollIntoView({ block: 'nearest' });
  }, [activePageId, state.sidebarCollapsed]);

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
    setPreview(null);
  };

  // Recompute on drop so the final pointer position wins even after scrolling.
  const dropTarget = (target: { id: string } | { section: 'pinned' | 'pages' }, blankOnly = false) => {
    const position = (drop: TreeDrop | null) => {
      if (!drop) return;
      if ('id' in target) return 'id' in drop && drop.id === target.id ? drop.position : undefined;
      if ('section' in drop && drop.section === target.section) return 'inside';
    };
    const resolve = (e: React.DragEvent<HTMLDivElement>) => {
      if (!draggedId || (blankOnly && e.target !== e.currentTarget)) return null;
      if ('section' in target) return target;
      const rect = e.currentTarget.getBoundingClientRect();
      const drop = rowDrop(target.id, (e.clientY - rect.top) / rect.height);
      return validTreeDrop(state.pages, draggedId, drop) ? drop : null;
    };
    return {
      'data-tree-drop': blankOnly ? undefined : position(preview),
      onDragOver: (e: React.DragEvent<HTMLDivElement>) => {
        const drop = resolve(e);
        if (!drop) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        setPreview(prev => position(prev) === position(drop) ? prev : drop);
      },
      onDragLeave: (e: React.DragEvent<HTMLDivElement>) => {
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
        setPreview(prev => position(prev) ? null : prev);
      },
      onDrop: (e: React.DragEvent<HTMLDivElement>) => {
        const drop = resolve(e);
        if (!drop || !draggedId) return;
        e.preventDefault();
        e.stopPropagation();
        dropPage(draggedId, drop);
        clearDrag();
      },
    };
  };

  const renderNode = (page: PageItem, depth: number) => {
    const kids = childrenMap.get(page.id) ?? [];
    const hasKids = kids.length > 0;
    const expanded = Boolean(state.expandedPageIds[page.id]);
    const isActive = activePane?.pageId === page.id;
    const indent = depth === 0 ? 0 : (compact ? 4 : 6) + (depth - 1) * (compact ? 8 : 10);
    const diagramCount = compact ? 0 : flattenLeafBlocks(page.blocks).filter(
      (b) => b.type === 'diagram' || b.type === 'sketch' || b.type === 'scene'
    ).length;

    return (
      <React.Fragment key={page.id}>
        <div
          className={`tree-row${isActive ? ' open-active' : ''}`}
          {...dropTarget({ id: page.id })}
          style={{ paddingLeft: `min(${2 + indent}px, 30%)` }}
          data-root={depth === 0 || undefined}
          data-page-link={page.id}
          draggable={renamingId !== page.id}
          onDragStart={(e) => {
            setDraggedId(page.id);
            e.dataTransfer.setData(PAGE_DRAG_TYPE, page.id);
            e.dataTransfer.effectAllowed = 'copyMove';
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
        {hasKids && expanded && kids.map((child) => renderNode(child, depth + 1))}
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

      {/* One list, so a long pinned folder never squeezes the pages into a second scroll area */}
      <div className="tree-scroll scroller" ref={treeRef} {...dropTarget({ section: 'pages' }, true)}>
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
          <>
            <div className="sidebar-section-bar" {...dropTarget({ section: 'pinned' })}>
              <span>Pinned</span>
            </div>
            {pinnedPages.map((p) => renderNode(p, 0))}
            <div className="sidebar-section-bar" {...dropTarget({ section: 'pages' })}>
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
            {(childrenMap.get(null) ?? []).filter((p) => !pinnedIds.has(p.id)).map((rootPage) => renderNode(rootPage, 0))}
          </>
        )}
      </div>

      <div className="sidebar-footer">
        <PageShelf />
        <button
          type="button"
          className="icon-btn"
          title="Export .md"
          aria-label="Export .md"
          onClick={() => onOpenExportModal()}
        >
          <Download size={13} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Color key"
          title="Workspace color key: what each color means in every diagram"
          onClick={onOpenColorKey}
        >
          <Palette size={13} />
        </button>
        <button
          type="button"
          className="icon-btn"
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
                dropPage(ctxMenu.pageId, { section: pinnedIds.has(ctxMenu.pageId) ? 'pages' : 'pinned' });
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
