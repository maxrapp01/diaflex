import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createSeedWorkspace } from '../data/seedWorkspace';
import { normalizeColorKey, normalizePages, stripInheritedLegend } from '../grammar/visualGrammar';
import { splitMarkdownIntoBlocks } from '../mermaid/markdown';
import { rewriteWikiLinks } from '../utils/pageLinks';
import { buildSubgraphChildDiagram, collapseSubgraphToNode, resolveDrillTargets } from './drilldown';
import type {
  ColorKey,
  ColorName,
  DiagramBlock,
  DiagramData,
  DiagramEdge,
  DiagramNode,
  PageBlock,
  PageItem,
  PaneItem,
  PaneLayoutMode,
  WorkspaceState,
} from '../types/model';

const STORAGE_KEY = 'diaflex.workspace.v3';

export const LAYOUT_SLOT_COUNT: Record<PaneLayoutMode, number> = {
  single: 1,
  'cols-2': 2,
  'rows-2': 2,
  'left-1-right-2': 3,
  'left-2-right-1': 3,
  'top-1-bottom-2': 3,
  'top-2-bottom-1': 3,
  'grid-2x2': 4,
};

function layoutForCount(count: number, current: PaneLayoutMode): PaneLayoutMode {
  if (count <= 1) return 'single';
  if (count === 2) return current === 'rows-2' ? 'rows-2' : 'cols-2';
  if (count === 3) {
    if (
      current === 'left-1-right-2' ||
      current === 'left-2-right-1' ||
      current === 'top-1-bottom-2' ||
      current === 'top-2-bottom-1'
    ) {
      return current;
    }
    return 'left-1-right-2';
  }
  return 'grid-2x2';
}

interface UndoStack {
  past: Record<string, PageItem>[];
  future: Record<string, PageItem>[];
  lastCoalesceKey?: string;
  lastCoalesceAt?: number;
  /** The pages object the newest snapshot was cloned from (guards against double-recording) */
  lastSource?: Record<string, PageItem>;
}

export interface NavOptions {
  newPane?: boolean;
  sticky?: boolean;
  focusedBlockId?: string;
  sourcePaneId?: string;
}

const newPaneId = () => `pane-${crypto.randomUUID().slice(0, 8)}`;
const newBlockId = () => `blk-${crypto.randomUUID().slice(0, 8)}`;
const newPageId = () => `pg-${crypto.randomUUID().slice(0, 8)}`;

function pushPaneHistory(pane: PaneItem, nextPageId: string): PaneItem {
  if (pane.pageId === nextPageId) return pane;
  const baseHistory = pane.history && pane.history.length > 0 ? pane.history : [pane.pageId];
  const baseIdx = pane.historyIndex ?? baseHistory.length - 1;
  const trimmed = baseHistory.slice(0, baseIdx + 1);
  trimmed.push(nextPageId);
  if (trimmed.length > 50) trimmed.shift();
  return {
    ...pane,
    pageId: nextPageId,
    focusedBlockId: undefined,
    history: trimmed,
    historyIndex: trimmed.length - 1,
  };
}

/**
 * Shows a page: in a new pane, in the pane the click came from, or in the active pane.
 * A sticky pane is never navigated away from, and every in-pane move is pushed onto that
 * pane's Back / Forward history.
 */
function navigateTo(prev: WorkspaceState, pageId: string, opts?: NavOptions): WorkspaceState {
  if (!prev.pages[pageId]) return prev;

  // Expand ancestors in sidebar so active page is visible
  const expanded = { ...prev.expandedPageIds };
  let cur = prev.pages[pageId].parentId;
  while (cur && prev.pages[cur]) {
    expanded[cur] = true;
    cur = prev.pages[cur].parentId;
  }

  // If requesting a new pane or sticky pane (up to 4 panes in 2D grid)
  if (opts?.newPane || opts?.sticky) {
    if (prev.panes.length >= 4) {
      // Reuse last unpinned pane (or last pane) when already at 4-pane cap
      const replaceTarget =
        [...prev.panes].reverse().find((p) => !p.sticky && p.id !== opts.sourcePaneId) ??
        [...prev.panes].reverse().find((p) => !p.sticky) ??
        prev.panes[prev.panes.length - 1];
      return {
        ...prev,
        panes: prev.panes.map((p) =>
          p.id === replaceTarget.id
            ? {
                ...pushPaneHistory(p, pageId),
                focusedBlockId: opts.focusedBlockId,
                sticky: opts.sticky ? true : p.sticky,
              }
            : p
        ),
        activePaneId: replaceTarget.id,
        expandedPageIds: expanded,
      };
    }

    const newPane: PaneItem = {
      id: newPaneId(),
      pageId,
      focusedBlockId: opts.focusedBlockId,
      sticky: Boolean(opts.sticky),
      width: 560,
      history: [pageId],
      historyIndex: 0,
    };
    const panes = [...prev.panes];
    if (opts.sourcePaneId) {
      const idx = panes.findIndex((p) => p.id === opts.sourcePaneId);
      if (idx >= 0) {
        panes.splice(idx + 1, 0, newPane);
      } else {
        panes.push(newPane);
      }
    } else {
      panes.push(newPane);
    }
    return {
      ...prev,
      panes,
      layoutMode: layoutForCount(panes.length, prev.layoutMode),
      activePaneId: newPane.id,
      expandedPageIds: expanded,
    };
  }

  // If the page (with same focus) is already open in a pane, activate it
  const alreadyOpen = prev.panes.find(
    (p) => p.pageId === pageId && p.focusedBlockId === opts?.focusedBlockId
  );
  if (alreadyOpen && !opts?.sourcePaneId) {
    return { ...prev, activePaneId: alreadyOpen.id, expandedPageIds: expanded };
  }

  // Otherwise navigate inside the source pane (if unpinned), or active pane (if unpinned),
  // or the first unpinned pane — NEVER overwrite a sticky pane!
  const candidateId = opts?.sourcePaneId ?? prev.activePaneId;
  const candidate = prev.panes.find((p) => p.id === candidateId);

  if (candidate && !candidate.sticky) {
    return {
      ...prev,
      panes: prev.panes.map((p) =>
        p.id === candidate.id
          ? { ...pushPaneHistory(p, pageId), focusedBlockId: opts?.focusedBlockId }
          : p
      ),
      activePaneId: candidate.id,
      expandedPageIds: expanded,
    };
  }

  const firstUnpinned = prev.panes.find((p) => !p.sticky);
  if (firstUnpinned) {
    return {
      ...prev,
      panes: prev.panes.map((p) =>
        p.id === firstUnpinned.id
          ? { ...pushPaneHistory(p, pageId), focusedBlockId: opts?.focusedBlockId }
          : p
      ),
      activePaneId: firstUnpinned.id,
      expandedPageIds: expanded,
    };
  }

  // All panes are sticky -> open a fresh unpinned pane if under 4, else replace last
  if (prev.panes.length < 4) {
    const newPane: PaneItem = {
      id: newPaneId(),
      pageId,
      focusedBlockId: opts?.focusedBlockId,
      sticky: false,
      width: 580,
      history: [pageId],
      historyIndex: 0,
    };
    const panes = [...prev.panes, newPane];
    return {
      ...prev,
      panes,
      layoutMode: layoutForCount(panes.length, prev.layoutMode),
      activePaneId: newPane.id,
      expandedPageIds: expanded,
    };
  }

  const last = prev.panes[prev.panes.length - 1];
  return {
    ...prev,
    panes: prev.panes.map((p) =>
      p.id === last.id
        ? { ...pushPaneHistory(p, pageId), focusedBlockId: opts?.focusedBlockId }
        : p
    ),
    activePaneId: last.id,
    expandedPageIds: expanded,
  };
}

function loadInitialState(): WorkspaceState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WorkspaceState>;
      if (parsed && parsed.pages && Object.keys(parsed.pages).length > 0 && Array.isArray(parsed.panes)) {
        const seed = createSeedWorkspace();
        // Refresh unmodified built-in seed pages & clear legacy small heights while preserving all user edits
        const migratedPages: Record<string, PageItem> = {};
        for (const [pid, pg] of Object.entries(parsed.pages)) {
          if (seed.pages[pid] && pg.updatedAt === seed.pages[pid].updatedAt) {
            migratedPages[pid] = seed.pages[pid];
          } else {
            migratedPages[pid] = {
              ...pg,
              blocks: pg.blocks.map((b) =>
                b.type === 'diagram' && b.id.startsWith('blk-') && b.height !== undefined && b.height <= 460
                  ? { ...b, height: undefined }
                  : b
              ),
            };
          }
        }
        const panes = parsed.panes.slice(0, 4).filter((p) => migratedPages[p.pageId]);
        if (panes.length === 0) return seed;
        return {
          pages: normalizePages(migratedPages),
          panes,
          activePaneId: panes.some((p) => p.id === parsed.activePaneId) ? parsed.activePaneId! : panes[0].id,
          layoutMode: parsed.layoutMode ?? layoutForCount(panes.length, 'cols-2'),
          splitColRatio: parsed.splitColRatio ?? 0.42,
          splitRowRatio: parsed.splitRowRatio ?? 0.5,
          expandedPageIds: parsed.expandedPageIds ?? {},
          sidebarWidth: parsed.sidebarWidth ?? 232,
          sidebarCollapsed: parsed.sidebarCollapsed ?? false,
          // Saved before the workspace key existed: start from the built-in default
          colorKey: 'colorKey' in parsed ? normalizeColorKey(parsed.colorKey) : seed.colorKey,
        };
      }
    }
  } catch {
    // ignore corrupted localStorage
  }
  return createSeedWorkspace();
}

export interface WorkspaceContextValue {
  state: WorkspaceState;
  // Tree navigation
  toggleExpand: (pageId: string) => void;
  setSidebarWidth: (width: number) => void;
  toggleSidebar: () => void;
  // Page CRUD
  createPage: (parentId: string | null, title?: string, initialBlocks?: PageBlock[], nav?: NavOptions) => void;
  renamePage: (pageId: string, title: string) => void;
  deletePage: (pageId: string) => void;
  duplicatePage: (pageId: string) => void;
  movePage: (pageId: string, newParentId: string | null) => void;
  // Block CRUD
  addBlock: (pageId: string, type: 'markdown' | 'diagram', afterBlockId?: string) => string;
  updateMarkdownBlock: (pageId: string, blockId: string, content: string) => void;
  /** Called when a text block stops being edited: turns any ```mermaid flowchart in it into a live diagram */
  commitMarkdownBlock: (pageId: string, blockId: string) => void;
  updateDiagramBlockMeta: (pageId: string, blockId: string, patch: Partial<Pick<DiagramBlock, 'title' | 'height'>>) => void;
  updateDiagramData: (pageId: string, blockId: string, updater: (prev: DiagramData) => DiagramData, recordHistory?: boolean) => void;
  deleteBlock: (pageId: string, blockId: string) => void;
  moveBlock: (pageId: string, blockId: string, direction: 'up' | 'down') => void;
  // Global Undo / Redo (works anywhere with Cmd+Z / Cmd+Shift+Z)
  canUndo: () => boolean;
  canRedo: () => boolean;
  undo: () => void;
  redo: () => void;
  // View vs Edit mode (prevents accidental edits while reading/panning/drilling)
  editMode: boolean;
  setEditMode: (editing: boolean) => void;
  toggleEditMode: () => void;
  // Multi-pane & Sticky panes (1–4 pane 2D grid) + Back/Forward navigation
  openPage: (pageId: string, opts?: NavOptions) => void;
  canGoBack: (paneId: string) => boolean;
  canGoForward: (paneId: string) => boolean;
  goBackPane: (paneId: string) => void;
  goForwardPane: (paneId: string) => void;
  setActivePane: (paneId: string) => void;
  togglePaneSticky: (paneId: string) => void;
  setPaneFocusedBlock: (paneId: string, blockId?: string) => void;
  setPaneWidth: (paneId: string, width: number) => void;
  setLayoutMode: (mode: PaneLayoutMode) => void;
  setSplitRatios: (col?: number, row?: number) => void;
  closePane: (paneId: string) => void;
  // Cross-pane drill-down highlight & lightbox popout
  hoveredLinkPageId: string | null;
  setHoveredLinkPageId: (pageId: string | null) => void;
  lightboxTarget: { pageId: string; blockId: string; paneId: string } | null;
  openLightbox: (target: { pageId: string; blockId: string; paneId: string }) => void;
  closeLightbox: () => void;
  // Drill-down helpers
  createAndLinkDrillDown: (
    pageId: string,
    blockId: string,
    target: { kind: 'node'; id: string } | { kind: 'subgraph'; id: string },
    opts?: { newPane?: boolean; sourcePaneId?: string; collapse?: boolean }
  ) => void;
  /** Id of a block that was just added and should open ready to type in */
  autoEditBlockId: string | null;
  clearAutoEdit: () => void;
  // Workspace default colour key (every diagram inherits it unless it overrides a colour)
  setColorKeyEntry: (color: ColorName, meaning: string) => void;
  setColorKey: (key: ColorKey) => void;
  // Workspace utilities
  importPage: (parentId: string | null, title: string, blocks: PageBlock[]) => void;
  replaceWorkspace: (next: WorkspaceState) => void;
  resetToSeed: () => void;
  // Ancestor breadcrumb helper
  getPagePath: (pageId: string) => PageItem[];
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function makeEmptyDiagram(seedTitle?: string): DiagramData {
  if (seedTitle) {
    return {
      direction: 'LR',
      subgraphs: [],
      nodes: [
        { id: 'in_1', label: 'Input', shape: 'parallelogram', color: 'gray', x: 40, y: 100, width: 152, height: 52 },
        { id: 'core_1', label: seedTitle, shape: 'rect', color: 'gray', x: 264, y: 98, width: 172, height: 56 },
        { id: 'out_1', label: 'Output', shape: 'parallelogram-alt', color: 'gray', x: 508, y: 100, width: 152, height: 52 },
      ],
      edges: [
        { id: 'e_init_1', source: 'in_1', target: 'core_1', kind: 'solid' },
        { id: 'e_init_2', source: 'core_1', target: 'out_1', kind: 'solid' },
      ],
    };
  }
  return {
    direction: 'LR',
    subgraphs: [],
    nodes: [
      { id: 'n1', label: 'Start', shape: 'stadium', color: 'gray', x: 48, y: 96, width: 144, height: 48 },
      { id: 'n2', label: 'Process', shape: 'rect', color: 'gray', x: 268, y: 94, width: 160, height: 52 },
    ],
    edges: [{ id: 'e1', source: 'n1', target: 'n2', kind: 'solid' }],
  };
}

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<WorkspaceState>(loadInitialState);
  const [editMode, setEditMode] = useState<boolean>(false);
  const [hoveredLinkPageId, setHoveredLinkPageId] = useState<string | null>(null);
  const [autoEditBlockId, setAutoEditBlockId] = useState<string | null>(null);
  const clearAutoEdit = useCallback(() => setAutoEditBlockId(null), []);
  const [lightboxTarget, setLightboxTarget] = useState<{
    pageId: string;
    blockId: string;
    paneId: string;
  } | null>(null);
  const undoRef = useRef<UndoStack>({ past: [], future: [] });
  const [, setHistoryTick] = useState(0);

  const toggleEditMode = useCallback(() => setEditMode((v) => !v), []);

  const recordUndoSnapshot = useCallback(
    (prevPages: Record<string, PageItem>, coalesceKey?: string) => {
      const now = Date.now();
      const stack = undoRef.current;
      // React runs state updaters twice in StrictMode; the same pages object means the same edit
      if (stack.lastSource === prevPages) return;
      stack.lastSource = prevPages;
      // Coalesce rapid consecutive edits of the same text field/drag within 800ms
      if (
        coalesceKey &&
        stack.lastCoalesceKey === coalesceKey &&
        stack.lastCoalesceAt &&
        now - stack.lastCoalesceAt < 800 &&
        stack.past.length > 0
      ) {
        stack.lastCoalesceAt = now;
        return;
      }
      stack.past.push(structuredClone(prevPages));
      if (stack.past.length > 80) stack.past.shift();
      stack.future = [];
      stack.lastCoalesceKey = coalesceKey;
      stack.lastCoalesceAt = now;
      setHistoryTick((t) => t + 1);
    },
    []
  );

  const openLightbox = useCallback(
    (target: { pageId: string; blockId: string; paneId: string }) => setLightboxTarget(target),
    []
  );
  const closeLightbox = useCallback(() => setLightboxTarget(null), []);

  // Autosave to localStorage
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // quota exceeded or disabled storage
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [state]);

  const toggleExpand = useCallback((pageId: string) => {
    setState((prev) => ({
      ...prev,
      expandedPageIds: {
        ...prev.expandedPageIds,
        [pageId]: !prev.expandedPageIds[pageId],
      },
    }));
  }, []);

  const setSidebarWidth = useCallback((width: number) => {
    setState((prev) => ({ ...prev, sidebarWidth: Math.max(190, Math.min(440, width)) }));
  }, []);

  const toggleSidebar = useCallback(() => {
    setState((prev) => ({ ...prev, sidebarCollapsed: !prev.sidebarCollapsed }));
  }, []);

  const openPage = useCallback((pageId: string, opts?: NavOptions) => {
    setState((prev) => navigateTo(prev, pageId, opts));
  }, []);

  const createPage = useCallback(
    (parentId: string | null, title = 'Untitled Page', initialBlocks?: PageBlock[], nav?: NavOptions) => {
      const id = newPageId();
      const now = Date.now();
      const firstBlockId = newBlockId();
      // A new page starts as one empty text block, ready to type in
      const blocks: PageBlock[] = initialBlocks ?? [{ id: firstBlockId, type: 'markdown', content: '' }];
      if (!initialBlocks) setAutoEditBlockId(firstBlockId);

      setState((prev) => {
        const siblings = Object.values(prev.pages).filter((p) => p.parentId === parentId);
        const maxOrder = siblings.reduce((m, p) => Math.max(m, p.order), -1);
        // Imported diagrams carry the workspace key in their code; keep only the real overrides
        const ownBlocks = blocks.map((b) =>
          b.type === 'diagram' && b.diagram.legend
            ? { ...b, diagram: { ...b.diagram, legend: stripInheritedLegend(b.diagram.legend, prev.colorKey) } }
            : b
        );
        const page: PageItem = { id, title, parentId, order: maxOrder + 1, blocks: ownBlocks, createdAt: now, updatedAt: now };
        recordUndoSnapshot(prev.pages);
        return navigateTo({ ...prev, pages: { ...prev.pages, [id]: page } }, id, nav);
      });
    },
    [recordUndoSnapshot]
  );

  const renamePage = useCallback((pageId: string, title: string) => {
    const clean = title.trim() || 'Untitled';
    setState((prev) => {
      const page = prev.pages[pageId];
      if (!page || page.title === clean) return prev;
      recordUndoSnapshot(prev.pages, `rename:${pageId}`);
      const pages = { ...prev.pages, [pageId]: { ...page, title: clean, updatedAt: Date.now() } };

      // Keep [[Old Title]] links pointing at this page — but only when the old title was
      // unambiguous and the new one does not collide with another page.
      const sameTitle = (t: string) =>
        Object.values(prev.pages).filter((p) => p.id !== pageId && p.title.trim().toLowerCase() === t.trim().toLowerCase()).length;
      if (sameTitle(page.title) === 0 && sameTitle(clean) === 0) {
        for (const [id, pg] of Object.entries(pages)) {
          let touched = false;
          const blocks = pg.blocks.map((b) => {
            if (b.type !== 'markdown') return b;
            const content = rewriteWikiLinks(b.content, page.title, clean);
            if (content === b.content) return b;
            touched = true;
            return { ...b, content };
          });
          if (touched) pages[id] = { ...pg, blocks };
        }
      }
      return { ...prev, pages };
    });
  }, [recordUndoSnapshot]);

  const deletePage = useCallback((pageId: string) => {
    setState((prev) => {
      if (!prev.pages[pageId]) return prev;
      recordUndoSnapshot(prev.pages);
      // Collect page and all descendants
      const toRemove = new Set<string>([pageId]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const p of Object.values(prev.pages)) {
          if (p.parentId && toRemove.has(p.parentId) && !toRemove.has(p.id)) {
            toRemove.add(p.id);
            changed = true;
          }
        }
      }

      const remaining: Record<string, PageItem> = {};
      for (const [k, v] of Object.entries(prev.pages)) {
        if (!toRemove.has(k)) {
          // Clean up broken drillDownPageId links
          const cleanedBlocks = v.blocks.map((blk) => {
            if (blk.type !== 'diagram') return blk;
            return {
              ...blk,
              diagram: {
                ...blk.diagram,
                nodes: blk.diagram.nodes.map((n) =>
                  n.drillDownPageId && toRemove.has(n.drillDownPageId)
                    ? { ...n, drillDownPageId: undefined }
                    : n
                ),
                subgraphs: blk.diagram.subgraphs.map((s) =>
                  s.drillDownPageId && toRemove.has(s.drillDownPageId)
                    ? { ...s, drillDownPageId: undefined }
                    : s
                ),
              },
            };
          });
          remaining[k] = { ...v, blocks: cleanedBlocks };
        }
      }

      const remainingIds = Object.keys(remaining);
      if (remainingIds.length === 0) {
        return createSeedWorkspace();
      }

      let nextPanes = prev.panes.filter((p) => !toRemove.has(p.pageId));
      if (nextPanes.length === 0) {
        nextPanes = [
          {
            id: newPaneId(),
            pageId: remainingIds[0],
            sticky: false,
            width: 640,
          },
        ];
      }

      const nextActive = nextPanes.some((p) => p.id === prev.activePaneId)
        ? prev.activePaneId
        : nextPanes[0].id;

      return {
        ...prev,
        pages: remaining,
        panes: nextPanes,
        layoutMode: layoutForCount(nextPanes.length, prev.layoutMode),
        activePaneId: nextActive,
      };
    });
  }, [recordUndoSnapshot]);

  const duplicatePage = useCallback((pageId: string) => {
    const id = newPageId();
    const now = Date.now();
    setState((prev) => {
      const src = prev.pages[pageId];
      if (!src) return prev;
      recordUndoSnapshot(prev.pages);
      const clonedBlocks: PageBlock[] = structuredClone(src.blocks).map((b, i) => ({
        ...b,
        id: `blk-${id.slice(3)}-${i}`,
      }));
      const siblings = Object.values(prev.pages).filter((p) => p.parentId === src.parentId);
      const maxOrder = siblings.reduce((m, p) => Math.max(m, p.order), -1);
      const created: PageItem = {
        ...src,
        id,
        title: `${src.title} (Copy)`,
        order: maxOrder + 1,
        blocks: clonedBlocks,
        createdAt: now,
        updatedAt: now,
      };
      return {
        ...prev,
        pages: { ...prev.pages, [id]: created },
      };
    });
  }, [recordUndoSnapshot]);

  const movePage = useCallback((pageId: string, newParentId: string | null) => {
    setState((prev) => {
      const page = prev.pages[pageId];
      if (!page || pageId === newParentId) return prev;
      // Prevent circular nesting
      let cur = newParentId;
      while (cur) {
        if (cur === pageId) return prev;
        cur = prev.pages[cur]?.parentId ?? null;
      }
      const siblings = Object.values(prev.pages).filter((p) => p.parentId === newParentId);
      const maxOrder = siblings.reduce((m, p) => Math.max(m, p.order), -1);
      const expanded = { ...prev.expandedPageIds };
      if (newParentId) expanded[newParentId] = true;
      recordUndoSnapshot(prev.pages);
      return {
        ...prev,
        pages: {
          ...prev.pages,
          [pageId]: { ...page, parentId: newParentId, order: maxOrder + 1, updatedAt: Date.now() },
        },
        expandedPageIds: expanded,
      };
    });
  }, [recordUndoSnapshot]);

  const addBlock = useCallback((pageId: string, type: 'markdown' | 'diagram', afterBlockId?: string) => {
    const id = newBlockId();
    if (type === 'markdown') setAutoEditBlockId(id);
    setState((prev) => {
      const page = prev.pages[pageId];
      if (!page) return prev;
      recordUndoSnapshot(prev.pages);
      const newBlock: PageBlock =
        type === 'markdown'
          ? { id, type: 'markdown', content: '' }
          : {
              id,
              type: 'diagram',
              title: 'New Diagram',
              diagram: makeEmptyDiagram(),
            };

      const blocks = [...page.blocks];
      if (afterBlockId === '__START__') {
        blocks.unshift(newBlock);
      } else if (afterBlockId) {
        const idx = blocks.findIndex((b) => b.id === afterBlockId);
        if (idx >= 0) blocks.splice(idx + 1, 0, newBlock);
        else blocks.push(newBlock);
      } else {
        blocks.push(newBlock);
      }
      return {
        ...prev,
        pages: {
          ...prev.pages,
          [pageId]: { ...page, blocks, updatedAt: Date.now() },
        },
      };
    });
    return id;
  }, [recordUndoSnapshot]);

  const updateMarkdownBlock = useCallback((pageId: string, blockId: string, content: string) => {
    setState((prev) => {
      const page = prev.pages[pageId];
      if (!page) return prev;
      recordUndoSnapshot(prev.pages, `md:${blockId}`);
      return {
        ...prev,
        pages: {
          ...prev.pages,
          [pageId]: {
            ...page,
            updatedAt: Date.now(),
            blocks: page.blocks.map((b) =>
              b.id === blockId && b.type === 'markdown' ? { ...b, content } : b
            ),
          },
        },
      };
    });
  }, [recordUndoSnapshot]);

  const commitMarkdownBlock = useCallback((pageId: string, blockId: string) => {
    setState((prev) => {
      const page = prev.pages[pageId];
      const block = page?.blocks.find((b) => b.id === blockId);
      if (!page || !block || block.type !== 'markdown' || !block.content.includes('```mermaid')) return prev;
      const parts = splitMarkdownIntoBlocks(block.content);
      if (!parts.some((b) => b.type === 'diagram')) return prev;

      recordUndoSnapshot(prev.pages);
      const replacement: PageBlock[] = parts.map((b) =>
        b.type === 'diagram'
          ? {
              ...b,
              diagram: {
                ...resolveDrillTargets(b.diagram, prev.pages, pageId).diagram,
                // Pasted code carries the workspace key too; keep only the real overrides
                legend: stripInheritedLegend(b.diagram.legend, prev.colorKey),
              },
            }
          : b
      );
      return {
        ...prev,
        pages: {
          ...prev.pages,
          [pageId]: {
            ...page,
            updatedAt: Date.now(),
            blocks: page.blocks.flatMap((b) => (b.id === blockId ? replacement : [b])),
          },
        },
      };
    });
  }, [recordUndoSnapshot]);

  const updateDiagramBlockMeta = useCallback(
    (pageId: string, blockId: string, patch: Partial<Pick<DiagramBlock, 'title' | 'height'>>) => {
      setState((prev) => {
        const page = prev.pages[pageId];
        if (!page) return prev;
        if (patch.title !== undefined) {
          recordUndoSnapshot(prev.pages, `diag-title:${blockId}`);
        }
        return {
          ...prev,
          pages: {
            ...prev.pages,
            [pageId]: {
              ...page,
              updatedAt: Date.now(),
              blocks: page.blocks.map((b) =>
                b.id === blockId && b.type === 'diagram' ? { ...b, ...patch } : b
              ),
            },
          },
        };
      });
    },
    [recordUndoSnapshot]
  );

  const updateDiagramData = useCallback(
    (
      pageId: string,
      blockId: string,
      updater: (prev: DiagramData) => DiagramData,
      recordHistory = true
    ) => {
      setState((prev) => {
        const page = prev.pages[pageId];
        if (!page) return prev;
        const block = page.blocks.find((b) => b.id === blockId);
        if (!block || block.type !== 'diagram') return prev;

        const nextDiagram = updater(block.diagram);
        if (nextDiagram === block.diagram) return prev;

        if (recordHistory) {
          recordUndoSnapshot(prev.pages);
        }

        return {
          ...prev,
          pages: {
            ...prev.pages,
            [pageId]: {
              ...page,
              updatedAt: Date.now(),
              blocks: page.blocks.map((b) =>
                b.id === blockId && b.type === 'diagram' ? { ...b, diagram: nextDiagram } : b
              ),
            },
          },
        };
      });
    },
    [recordUndoSnapshot]
  );

  const canUndo = useCallback(() => undoRef.current.past.length > 0, []);
  const canRedo = useCallback(() => undoRef.current.future.length > 0, []);

  const travel = useCallback((from: 'past' | 'future') => {
    const stack = undoRef.current;
    const target = stack[from].pop();
    if (!target) return;
    stack.lastCoalesceKey = undefined;
    stack.lastSource = undefined;
    let saved = false;
    setState((prev) => {
      if (!saved) {
        stack[from === 'past' ? 'future' : 'past'].push(structuredClone(prev.pages));
        saved = true;
      }
      const fallbackId = Object.keys(target)[0];
      return {
        ...prev,
        pages: target,
        panes: prev.panes.map((p) =>
          target[p.pageId] ? p : { ...p, pageId: fallbackId, focusedBlockId: undefined }
        ),
      };
    });
    setHistoryTick((t) => t + 1);
  }, []);

  const undo = useCallback(() => travel('past'), [travel]);
  const redo = useCallback(() => travel('future'), [travel]);

  const deleteBlock = useCallback((pageId: string, blockId: string) => {
    setState((prev) => {
      const page = prev.pages[pageId];
      if (!page) return prev;
      recordUndoSnapshot(prev.pages);
      const blocks = page.blocks.filter((b) => b.id !== blockId);
      return {
        ...prev,
        pages: {
          ...prev.pages,
          [pageId]: { ...page, blocks, updatedAt: Date.now() },
        },
        panes: prev.panes.map((p) =>
          p.pageId === pageId && p.focusedBlockId === blockId
            ? { ...p, focusedBlockId: undefined }
            : p
        ),
      };
    });
  }, [recordUndoSnapshot]);

  const moveBlock = useCallback((pageId: string, blockId: string, direction: 'up' | 'down') => {
    setState((prev) => {
      const page = prev.pages[pageId];
      if (!page) return prev;
      const idx = page.blocks.findIndex((b) => b.id === blockId);
      if (idx < 0) return prev;
      const nextIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (nextIdx < 0 || nextIdx >= page.blocks.length) return prev;
      recordUndoSnapshot(prev.pages);
      const blocks = [...page.blocks];
      const [item] = blocks.splice(idx, 1);
      blocks.splice(nextIdx, 0, item);
      return {
        ...prev,
        pages: {
          ...prev.pages,
          [pageId]: { ...page, blocks, updatedAt: Date.now() },
        },
      };
    });
  }, [recordUndoSnapshot]);

  const canGoBack = useCallback(
    (paneId: string) => {
      const p = state.panes.find((x) => x.id === paneId);
      if (!p || !p.history || p.history.length <= 1) return false;
      const idx = p.historyIndex ?? p.history.length - 1;
      return idx > 0;
    },
    [state.panes]
  );

  const canGoForward = useCallback(
    (paneId: string) => {
      const p = state.panes.find((x) => x.id === paneId);
      if (!p || !p.history) return false;
      const idx = p.historyIndex ?? p.history.length - 1;
      return idx < p.history.length - 1;
    },
    [state.panes]
  );

  const goBackPane = useCallback((paneId: string) => {
    setState((prev) => {
      const pane = prev.panes.find((p) => p.id === paneId);
      if (!pane || !pane.history || pane.history.length <= 1) return prev;
      let idx = (pane.historyIndex ?? pane.history.length - 1) - 1;
      while (idx >= 0 && !prev.pages[pane.history[idx]]) idx--;
      if (idx < 0) return prev;
      const targetId = pane.history[idx];
      return {
        ...prev,
        panes: prev.panes.map((p) =>
          p.id === paneId ? { ...p, pageId: targetId, focusedBlockId: undefined, historyIndex: idx } : p
        ),
        activePaneId: paneId,
      };
    });
  }, []);

  const goForwardPane = useCallback((paneId: string) => {
    setState((prev) => {
      const pane = prev.panes.find((p) => p.id === paneId);
      if (!pane || !pane.history) return prev;
      let idx = (pane.historyIndex ?? pane.history.length - 1) + 1;
      while (idx < pane.history.length && !prev.pages[pane.history[idx]]) idx++;
      if (idx >= pane.history.length) return prev;
      const targetId = pane.history[idx];
      return {
        ...prev,
        panes: prev.panes.map((p) =>
          p.id === paneId ? { ...p, pageId: targetId, focusedBlockId: undefined, historyIndex: idx } : p
        ),
        activePaneId: paneId,
      };
    });
  }, []);

  const setActivePane = useCallback((paneId: string) => {
    setState((prev) => (prev.activePaneId === paneId ? prev : { ...prev, activePaneId: paneId }));
  }, []);

  const togglePaneSticky = useCallback((paneId: string) => {
    setState((prev) => ({
      ...prev,
      panes: prev.panes.map((p) => (p.id === paneId ? { ...p, sticky: !p.sticky } : p)),
    }));
  }, []);

  const setPaneFocusedBlock = useCallback((paneId: string, blockId?: string) => {
    setState((prev) => ({
      ...prev,
      panes: prev.panes.map((p) => (p.id === paneId ? { ...p, focusedBlockId: blockId } : p)),
    }));
  }, []);

  const setPaneWidth = useCallback((paneId: string, width: number) => {
    setState((prev) => ({
      ...prev,
      panes: prev.panes.map((p) =>
        p.id === paneId ? { ...p, width: Math.max(340, Math.min(1400, width)) } : p
      ),
    }));
  }, []);

  const setLayoutMode = useCallback((mode: PaneLayoutMode) => {
    setState((prev) => {
      const targetCount = LAYOUT_SLOT_COUNT[mode];
      let panes = [...prev.panes];

      if (panes.length < targetCount) {
        const allPageIds = Object.keys(prev.pages);
        const openIds = new Set(panes.map((p) => p.pageId));
        while (panes.length < targetCount) {
          const nextPageId =
            allPageIds.find((id) => !openIds.has(id)) ??
            panes[panes.length - 1]?.pageId ??
            allPageIds[0];
          openIds.add(nextPageId);
          panes.push({
            id: newPaneId(),
            pageId: nextPageId,
            sticky: false,
            width: 520,
          });
        }
      } else if (panes.length > targetCount) {
        // Keep active pane & sticky panes prioritized when shrinking layout
        const keep = new Set<string>([prev.activePaneId]);
        for (const p of panes) {
          if (p.sticky && keep.size < targetCount) keep.add(p.id);
        }
        for (const p of panes) {
          if (keep.size < targetCount) keep.add(p.id);
        }
        panes = panes.filter((p) => keep.has(p.id)).slice(0, targetCount);
      }

      const nextActive = panes.some((p) => p.id === prev.activePaneId)
        ? prev.activePaneId
        : panes[0].id;
      return {
        ...prev,
        layoutMode: mode,
        panes,
        activePaneId: nextActive,
      };
    });
  }, []);

  const setSplitRatios = useCallback((col?: number, row?: number) => {
    setState((prev) => ({
      ...prev,
      splitColRatio: col !== undefined ? Math.max(0.2, Math.min(0.8, col)) : prev.splitColRatio,
      splitRowRatio: row !== undefined ? Math.max(0.2, Math.min(0.8, row)) : prev.splitRowRatio,
    }));
  }, []);

  const closePane = useCallback((paneId: string) => {
    setState((prev) => {
      if (prev.panes.length <= 1) return prev;
      const idx = prev.panes.findIndex((p) => p.id === paneId);
      const nextPanes = prev.panes.filter((p) => p.id !== paneId);
      const nextActive =
        prev.activePaneId === paneId
          ? nextPanes[Math.max(0, idx - 1)]?.id ?? nextPanes[0].id
          : prev.activePaneId;
      return {
        ...prev,
        panes: nextPanes,
        layoutMode: layoutForCount(nextPanes.length, prev.layoutMode),
        activePaneId: nextActive,
      };
    });
  }, []);

  const createAndLinkDrillDown = useCallback(
    (
      pageId: string,
      blockId: string,
      target: { kind: 'node'; id: string } | { kind: 'subgraph'; id: string },
      opts?: { newPane?: boolean; sourcePaneId?: string; collapse?: boolean }
    ) => {
      const childPageId = newPageId();
      const textBlockId = newBlockId();
      const diagramBlockId = newBlockId();
      const now = Date.now();

      setState((prev) => {
        const parentPage = prev.pages[pageId];
        const blk = parentPage?.blocks.find((b) => b.id === blockId);
        if (!parentPage || !blk || blk.type !== 'diagram') return prev;

        let title: string;
        let childDiagram: DiagramData;
        let intro: string;
        let nextParentDiagram: DiagramData;

        if (target.kind === 'node') {
          const node = blk.diagram.nodes.find((n) => n.id === target.id);
          if (!node) return prev;
          title = node.label.replace(/\n/g, ' ').trim() || node.id;

          // Seed the child diagram with the node's first upstream and downstream neighbour as context
          const incoming = blk.diagram.edges.find((e) => e.target === node.id);
          const outgoing = blk.diagram.edges.find((e) => e.source === node.id);
          const upstream = incoming && blk.diagram.nodes.find((n) => n.id === incoming.source);
          const downstream = outgoing && blk.diagram.nodes.find((n) => n.id === outgoing.target);

          const nodes: DiagramNode[] = [
            { id: 'in_ctx', label: upstream?.label ?? 'Input', shape: upstream?.shape ?? 'parallelogram', color: 'gray', x: 40, y: 100, width: 152, height: 52 },
            { id: 'step_1', label: `${title} — first step`, shape: 'rect', color: node.color, x: 266, y: 98, width: 176, height: 56 },
            { id: 'out_ctx', label: downstream?.label ?? 'Output', shape: downstream?.shape ?? 'parallelogram-alt', color: 'gray', x: 516, y: 100, width: 152, height: 52 },
          ];
          const edges: DiagramEdge[] = [
            { id: 'e_dd_1', source: 'in_ctx', target: 'step_1', kind: incoming?.kind ?? 'solid', label: incoming?.label },
            { id: 'e_dd_2', source: 'step_1', target: 'out_ctx', kind: outgoing?.kind ?? 'solid', label: outgoing?.label },
          ];
          childDiagram = {
            direction: blk.diagram.direction,
            subgraphs: [],
            nodes,
            edges,
            legend: blk.diagram.legend ? { ...blk.diagram.legend } : undefined,
          };
          intro = `What happens inside **${title}** (a step of [[${parentPage.title}]]). The gray nodes are its neighbours there.`;
          nextParentDiagram = {
            ...blk.diagram,
            nodes: blk.diagram.nodes.map((n) => (n.id === target.id ? { ...n, drillDownPageId: childPageId } : n)),
          };
        } else {
          const sg = blk.diagram.subgraphs.find((s) => s.id === target.id);
          if (!sg) return prev;
          title = sg.title || sg.id;
          // The child page starts as the subgraph's real contents, not a blank template
          childDiagram = buildSubgraphChildDiagram(blk.diagram, sg.id) ?? makeEmptyDiagram(title);
          intro = `Inside the **${title}** group of [[${parentPage.title}]]. Gray nodes are what it connects to out there.`;
          nextParentDiagram = opts?.collapse
            ? collapseSubgraphToNode(blk.diagram, sg.id, childPageId)
            : {
                ...blk.diagram,
                subgraphs: blk.diagram.subgraphs.map((s) =>
                  s.id === target.id ? { ...s, drillDownPageId: childPageId } : s
                ),
              };
        }

        const siblings = Object.values(prev.pages).filter((p) => p.parentId === pageId);
        const maxOrder = siblings.reduce((m, p) => Math.max(m, p.order), -1);
        const child: PageItem = {
          id: childPageId,
          title,
          parentId: pageId,
          order: maxOrder + 1,
          blocks: [
            { id: textBlockId, type: 'markdown', content: intro },
            { id: diagramBlockId, type: 'diagram', title, diagram: childDiagram },
          ],
          createdAt: now,
          updatedAt: now,
        };
        const updatedParent: PageItem = {
          ...parentPage,
          updatedAt: now,
          blocks: parentPage.blocks.map((b) =>
            b.id === blockId && b.type === 'diagram' ? { ...b, diagram: nextParentDiagram } : b
          ),
        };

        recordUndoSnapshot(prev.pages);
        return navigateTo(
          { ...prev, pages: { ...prev.pages, [pageId]: updatedParent, [childPageId]: child } },
          childPageId,
          { newPane: opts?.newPane, sourcePaneId: opts?.sourcePaneId }
        );
      });
    },
    [recordUndoSnapshot]
  );

  const importPage = useCallback(
    (parentId: string | null, title: string, blocks: PageBlock[]) => {
      createPage(parentId, title, blocks);
    },
    [createPage]
  );

  const setColorKeyEntry = useCallback((color: ColorName, meaning: string) => {
    setState((prev) => {
      const next: ColorKey = { ...prev.colorKey };
      const text = meaning.trim();
      if (text) next[color] = text;
      else delete next[color];
      return { ...prev, colorKey: next };
    });
  }, []);

  const setColorKey = useCallback((key: ColorKey) => {
    setState((prev) => ({ ...prev, colorKey: normalizeColorKey(key) }));
  }, []);

  const replaceWorkspace = useCallback((next: WorkspaceState) => {
    undoRef.current = { past: [], future: [] };
    setState({ ...next, pages: normalizePages(next.pages), colorKey: normalizeColorKey(next.colorKey) });
  }, []);

  const resetToSeed = useCallback(() => {
    undoRef.current = { past: [], future: [] };
    setState(createSeedWorkspace());
  }, []);

  const getPagePath = useCallback(
    (pageId: string): PageItem[] => {
      const path: PageItem[] = [];
      const seen = new Set<string>();
      let cur: string | null = pageId;
      while (cur && !seen.has(cur) && state.pages[cur]) {
        seen.add(cur);
        path.unshift(state.pages[cur]);
        cur = state.pages[cur].parentId;
      }
      return path;
    },
    [state.pages]
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      state,
      toggleExpand,
      setSidebarWidth,
      toggleSidebar,
      createPage,
      renamePage,
      deletePage,
      duplicatePage,
      movePage,
      addBlock,
      updateMarkdownBlock,
      commitMarkdownBlock,
      updateDiagramBlockMeta,
      updateDiagramData,
      deleteBlock,
      moveBlock,
      canUndo,
      canRedo,
      undo,
      redo,
      editMode,
      setEditMode,
      toggleEditMode,
      openPage,
      canGoBack,
      canGoForward,
      goBackPane,
      goForwardPane,
      setActivePane,
      togglePaneSticky,
      setPaneFocusedBlock,
      setPaneWidth,
      setLayoutMode,
      setSplitRatios,
      closePane,
      hoveredLinkPageId,
      setHoveredLinkPageId,
      lightboxTarget,
      openLightbox,
      closeLightbox,
      createAndLinkDrillDown,
      autoEditBlockId,
      clearAutoEdit,
      setColorKeyEntry,
      setColorKey,
      importPage,
      replaceWorkspace,
      resetToSeed,
      getPagePath,
    }),
    [
      state,
      toggleExpand,
      setSidebarWidth,
      toggleSidebar,
      createPage,
      renamePage,
      deletePage,
      duplicatePage,
      movePage,
      addBlock,
      updateMarkdownBlock,
      commitMarkdownBlock,
      updateDiagramBlockMeta,
      updateDiagramData,
      deleteBlock,
      moveBlock,
      canUndo,
      canRedo,
      undo,
      redo,
      editMode,
      setEditMode,
      toggleEditMode,
      openPage,
      canGoBack,
      canGoForward,
      goBackPane,
      goForwardPane,
      setActivePane,
      togglePaneSticky,
      setPaneFocusedBlock,
      setPaneWidth,
      setLayoutMode,
      setSplitRatios,
      closePane,
      hoveredLinkPageId,
      setHoveredLinkPageId,
      lightboxTarget,
      openLightbox,
      closeLightbox,
      createAndLinkDrillDown,
      autoEditBlockId,
      clearAutoEdit,
      setColorKeyEntry,
      setColorKey,
      importPage,
      replaceWorkspace,
      resetToSeed,
      getPagePath,
    ]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
};

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
