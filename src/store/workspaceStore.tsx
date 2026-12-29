import { moveInTree, type TreeDrop } from '../utils/treeDrop';
import { useUnopenedPages } from './pageVisits';
import { revealBlock } from '../components/useToggleState';
import { detachPages } from './undoPages';
import { workspaceChange } from './workspaceSaves';
import { migrateMappings } from './migrateMappings';
import { expireTrash, restoreBranch, shelve } from './pageShelf';
import { flipPanes, type FlipAxis } from '../utils/paneFlip';
import { linkCanvasPick, linkHighlight, type NestSource } from '../notes/nest';
import { planPaneDrop } from '../utils/paneDrop';
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GUIDE_ID, guidePages } from '../data/guidePages';
import { createSeedWorkspace, exampleTeamKey } from '../data/seedWorkspace';
import { normalizeColorKey, normalizePages, stripInheritedLegend } from '../grammar/visualGrammar';
import { hydrateParsedSketchBlocks, splitMarkdownIntoBlocks } from '../mermaid/markdown';
import { rewriteWikiLinks } from '../utils/pageLinks';
import { insertToggleIntoBlocks, type TogglePosition } from '../utils/insertToggle';
import {
  deleteBlockById,
  editBlockList,
  findBlockById,
  flattenLeafBlocks,
  mapLeafBlocks,
  normalizeColumnRatios,
  reindexClonedBlocks,
  replaceLeafBlock,
} from '../utils/pageBlocks';
import { buildSubgraphChildDiagram, collapseSubgraphToNode, resolveDrillTargets } from './drilldown';
import { deletePdfFile, syncLocalPdfFilesToServer } from './pdfFilesDb';
import { syncLocalSketchFilesToServer } from './sketchFilesDb';
import type {
  ColorKey,
  ColorName,
  CanvasBlock,
  SceneBlock,
  DiagramBlock,
  DiagramData,
  DiagramEdge,
  DiagramNode,
  LeafBlock,
  ToggleBlock,
  ColumnChild,
  ColumnsBlock,
  PageBlock,
  PageItem,
  PaneItem,
  PaneHistoryView,
  PaneLayoutMode,
  PdfMetadata,
  SketchBlock,
  SketchData,
  WorkspaceState,
} from '../types/model';
import { MAIN_SKETCH_TAB_ID, newSketchTabId, withTabData, findCanvasTab, isCanvas, mapDiagrams, tabAfterDelete } from '../utils/sketchTabs';

const STORAGE_KEY = 'diaflex.workspace.v3';
export const SIDEBAR_WIDTH = { min: 128, default: 232, max: 440 };
const clampSidebarWidth = (width: number) => Math.max(SIDEBAR_WIDTH.min, Math.min(SIDEBAR_WIDTH.max, width));
const CANVAS_TABS_KEY = 'diaflex.canvas-tabs.v1';

// A dev reload can hydrate another browser tab's last shared workspace save.
// Keep navigation local to this tab while still reading the latest page contents.
const PANE_VIEW_KEY = 'diaflex.pane-view.v1';

function restorePaneView(state: WorkspaceState): WorkspaceState {
  try {
    const saved = JSON.parse(sessionStorage.getItem(PANE_VIEW_KEY) ?? 'null');
    if (!saved) return state;
    const { panes, activePaneId, layoutMode, splitColRatio, splitRowRatio, targetPaneId } = saved;
    if (!Array.isArray(panes) || !panes.some(p => p.id === activePaneId) ||
        panes.some(p => p.pageId !== null && !state.pages[p.pageId])) return state;
    return { ...state, panes, activePaneId, layoutMode, splitColRatio, splitRowRatio, targetPaneId };
  } catch {
    return state;
  }
}

function restoreCanvasTabs(): Record<string, string> {
  try {
    const saved = JSON.parse(sessionStorage.getItem(CANVAS_TABS_KEY) ?? '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved) &&
        Object.values(saved).every(id => typeof id === 'string')) return saved;
  } catch {
    // Storage can be unavailable in private browsing.
  }
  return {};
}

const AUTO_ZOOM_KEY = 'diaflex.auto-zoom.v1';
const SERVER_SYNC_MIGRATED_KEY = 'diaflex.server-sync-migrated.v1';
const CLIENT_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

const LAYOUT_SLOT_COUNT: Record<PaneLayoutMode, number> = {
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

type Snapshot = Pick<WorkspaceState, 'pages' | 'pinnedPageIds'>;
interface UndoStack {
  past: Snapshot[];
  future: Snapshot[];
  lastCoalesceKey?: string;
  lastCoalesceAt?: number;
  /** The pages object the newest snapshot was cloned from (guards against double-recording) */
  lastSource?: Record<string, PageItem>;
}

export interface NavOptions {
  /** Create without changing the reader's view. */
  background?: boolean;
  drop?: { target: number; x: number; y: number };
  newPane?: boolean;
  sticky?: boolean;
  focusedBlockId?: string;
  diagramTrail?: PaneItem['diagramTrail'];
  sourcePaneId?: string;
  sourceCanvas?: PaneHistoryView['canvas'];
  /** Open in exactly this pane (empty-pane picker, middle-click into the target pane) */
  inPaneId?: string;
  /** Leave the active pane as it is (middle-click opens "in the background") */
  keepActive?: boolean;
}

const newPaneId = () => `pane-${crypto.randomUUID().slice(0, 8)}`;
const newBlockId = () => `blk-${crypto.randomUUID().slice(0, 8)}`;
const newPageId = () => `pg-${crypto.randomUUID().slice(0, 8)}`;

function pushPaneHistory(pane: PaneItem, nextPageId: string, canvas?: PaneHistoryView['canvas']): PaneItem {
  if (pane.pageId === nextPageId) return pane;
  if (pane.pageId === null) {
    return { ...pane, pageId: nextPageId, focusedBlockId: undefined, history: [nextPageId], historyIndex: 0 };
  }
  const baseHistory = pane.history && pane.history.length > 0 ? pane.history : [pane.pageId];
  const baseIdx = pane.historyIndex ?? baseHistory.length - 1;
  const trimmed = baseHistory.slice(0, baseIdx + 1);
  const keys = baseHistory.slice(0, baseIdx + 1).map((id, i) => pane.historyKeys?.[i] ?? `${i}:${id}`);
  const views = pane.historyViews?.slice(0, baseIdx) ?? [];
  views[baseIdx] = { focusedBlockId: pane.focusedBlockId, diagramTrail: pane.diagramTrail, canvas };
  trimmed.push(nextPageId);
  keys.push(crypto.randomUUID());
  if (trimmed.length > 50) {
    trimmed.shift();
    keys.shift();
    views.shift();
  }
  return {
    ...pane,
    pageId: nextPageId,
    focusedBlockId: undefined,
    history: trimmed,
    historyKeys: keys,
    historyViews: views,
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
  if (opts?.keepActive) {
    const next = navigateTo(prev, pageId, { ...opts, keepActive: false });
    return next.panes.some((p) => p.id === prev.activePaneId) ? { ...next, activePaneId: prev.activePaneId } : next;
  }

  const visit = (pane: PaneItem) => pushPaneHistory(pane, pageId,
    pane.id === opts?.sourcePaneId ? opts.sourceCanvas : undefined);
  const focus = { focusedBlockId: opts?.focusedBlockId, diagramTrail: opts?.diagramTrail };

  // Expand ancestors in sidebar so active page is visible
  const expanded = { ...prev.expandedPageIds };
  let cur = prev.pages[pageId].parentId;
  while (cur && prev.pages[cur]) {
    expanded[cur] = true;
    cur = prev.pages[cur].parentId;
  }

  if (opts?.drop) {
    const { target, x, y } = opts.drop;
    const plan = planPaneDrop(prev, target, x, y);
    if (!plan) return prev;
    const panes = plan.order.map((oldIndex, i) => {
      if (i !== plan.index) return prev.panes[oldIndex];
      if (oldIndex >= 0) return visit(prev.panes[oldIndex]);
      return { id: newPaneId(), pageId, sticky: false, width: 560, history: [pageId], historyIndex: 0 };
    });
    return { ...prev, panes, layoutMode: plan.mode, activePaneId: panes[plan.index].id, expandedPageIds: expanded };
  }

  // Open in a specific pane (picker inside an empty pane, middle-click into the target pane)
  if (opts?.inPaneId && prev.panes.some((p) => p.id === opts.inPaneId)) {
    return {
      ...prev,
      panes: prev.panes.map((p) =>
        p.id === opts.inPaneId ? { ...visit(p), ...focus } : p
      ),
      activePaneId: opts.inPaneId,
      expandedPageIds: expanded,
    };
  }

  // A new pane fills an empty pane first, before splitting
  if (opts?.newPane || opts?.sticky) {
    const empty = prev.panes.find((p) => p.pageId === null);
    if (empty) {
      return {
        ...prev,
        panes: prev.panes.map((p) =>
          p.id === empty.id
            ? {
                ...visit(p),
                ...focus,
                sticky: opts.sticky ? true : p.sticky,
              }
            : p
        ),
        activePaneId: empty.id,
        expandedPageIds: expanded,
      };
    }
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
                ...visit(p),
                ...focus,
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
      ...focus,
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
  // or the first unpinned pane. NEVER overwrite a sticky pane!
  const candidateId = opts?.sourcePaneId ?? prev.activePaneId;
  const candidate = prev.panes.find((p) => p.id === candidateId);

  if (candidate && !candidate.sticky) {
    return {
      ...prev,
      panes: prev.panes.map((p) =>
        p.id === candidate.id
          ? { ...visit(p), ...focus }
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
          ? { ...visit(p), ...focus }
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
      ...focus,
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
        ? { ...visit(p), ...focus }
        : p
    ),
    activePaneId: last.id,
    expandedPageIds: expanded,
  };
}

// Old snapshots shipped the Order Platform example's key as a workspace default.
// Only retire the complete, unchanged preset. Later edits can use those same labels.
function migrateWorkspaceColorKey(state: WorkspaceState): WorkspaceState {
  const key = normalizeColorKey(state.colorKey);
  const legacy = !state.colorKeyVersion &&
    Object.keys(key).length === Object.keys(exampleTeamKey).length &&
    Object.entries(exampleTeamKey).every(([color, label]) => key[color as ColorName] === label);
  if (!legacy) return { ...state, colorKey: key, colorKeyVersion: 1 };

  // Edited starter pages and imported backups may still rely on inheritance.
  const localize = (pages: WorkspaceState['pages']) => {
    const result = { ...pages };
    for (const [id, blockId] of [['pg-order', 'blk-order-diag'], ['pg-colors', 'blk-colors-nodes-diag']]) {
      const page = pages[id];
      if (!page) continue;
      const blocks = mapLeafBlocks(page.blocks, b => b.type === 'diagram' && b.id === blockId
        ? { ...b, diagram: { ...b.diagram, legend: { ...key, ...b.diagram.legend } } }
        : b);
      result[id] = { ...page, blocks };
    }
    return result;
  };
  return {
    ...state, colorKey: {}, colorKeyVersion: 1, pages: localize(state.pages),
    shelf: state.shelf?.map(item => ({ ...item, pages: localize(item.pages) })),
  };
}

function parseAndMigrateState(parsed: Partial<WorkspaceState>): WorkspaceState | null {
  if (!parsed || !parsed.pages || (!Object.keys(parsed.pages).length && !parsed.shelf) || !Array.isArray(parsed.panes)) {
    return null;
  }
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
  // Upgrade the original built-in tutorials in place. Never restore shelved pages.
  const expanded = { ...(parsed.expandedPageIds ?? {}) };
  const pins = Array.isArray(parsed.pinnedPageIds) ? [...parsed.pinnedPageIds] : [];
  const legacyGuide = ['pg-grammar', 'pg-sketches'].some(id =>
    parsed.pages?.[id]?.parentId === null && migratedPages[id]?.parentId === GUIDE_ID
  );
  if (legacyGuide && !migratedPages[GUIDE_ID]) {
    if (parsed.shelf?.some(item => item.pages[GUIDE_ID])) {
      for (const page of Object.values(migratedPages)) {
        if (page.parentId === GUIDE_ID) page.parentId = null;
      }
    } else {
      for (const id of Object.keys(guidePages)) {
        const page = seed.pages[id];
        if (page.parentId && page.parentId !== GUIDE_ID && !migratedPages[page.parentId]) continue;
        if (!parsed.shelf?.some(item => item.pages[id])) migratedPages[id] ??= page;
      }
      expanded[GUIDE_ID] = true;
      pins.unshift(GUIDE_ID);
    }
  }

  const panes = parsed.panes
    .slice(0, 4)
    .map((p) => ({ ...p, pageId: p.pageId ?? null }))
    .filter((p) => p.pageId === null || migratedPages[p.pageId]);
  if (panes.length === 0) return seed;
  const topLevel = (id: string) => Boolean(migratedPages[id] && !migratedPages[id].parentId);
  return migrateWorkspaceColorKey({
    pages: normalizePages(migrateMappings(migratedPages)),
    shelf: parsed.shelf?.map(item => ({ ...item, pages: migrateMappings(item.pages) })),
    panes,
    activePaneId: panes.some((p) => p.id === parsed.activePaneId) ? parsed.activePaneId! : panes[0].id,
    layoutMode: parsed.layoutMode ?? layoutForCount(panes.length, 'cols-2'),
    splitColRatio: parsed.splitColRatio ?? 0.42,
    splitRowRatio: parsed.splitRowRatio ?? 0.5,
    expandedPageIds: expanded,
    sidebarWidth: clampSidebarWidth(parsed.sidebarWidth ?? SIDEBAR_WIDTH.default),
    sidebarCollapsed: parsed.sidebarCollapsed ?? false,
    colorKey: parsed.colorKey,
    colorKeyVersion: parsed.colorKeyVersion,
    pinnedPageIds: [...new Set(pins)].filter(topLevel),
    targetPaneId: panes.some((p) => p.id === parsed.targetPaneId) ? parsed.targetPaneId! : null,
  });
}

function mergeUnmigratedLocalPages(
  serverState: WorkspaceState,
  localState: WorkspaceState
): { merged: WorkspaceState; changed: boolean } {
  const seed = createSeedWorkspace();
  const isBlankUntitled = (pg: PageItem): boolean =>
    pg.title === 'Untitled Page' &&
    pg.blocks.length === 1 &&
    pg.blocks[0].type === 'markdown' &&
    !pg.blocks[0].content.trim();
  const isUnmodifiedSeed = (pg: PageItem): boolean =>
    Boolean(seed.pages[pg.id] && pg.updatedAt === seed.pages[pg.id].updatedAt);

  const pages: Record<string, PageItem> = { ...serverState.pages };
  let changed = false;

  for (const [pid, localPg] of Object.entries(localState.pages)) {
    if (serverState.shelf?.some(b => b.pages[pid]) || isBlankUntitled(localPg) || isUnmodifiedSeed(localPg)) continue;
    const existing = pages[pid];
    if (!existing) {
      pages[pid] = localPg;
      changed = true;
    } else if (seed.pages[pid] && localPg.updatedAt > existing.updatedAt && isUnmodifiedSeed(existing)) {
      pages[pid] = localPg;
      changed = true;
    }
  }

  if (!changed) {
    return { merged: serverState, changed: false };
  }

  for (const [pid, pg] of Object.entries(pages)) {
    if (pg.parentId && !pages[pg.parentId]) {
      pages[pid] = { ...pg, parentId: null };
    }
  }

  return {
    merged: {
      ...serverState,
      pages: normalizePages(pages),
      expandedPageIds: { ...serverState.expandedPageIds, ...localState.expandedPageIds },
    },
    changed: true,
  };
}

function loadInitialState(): WorkspaceState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WorkspaceState>;
      const migrated = parseAndMigrateState(parsed);
      if (migrated) return restorePaneView(migrated);
    }
  } catch {
    // ignore corrupted localStorage
  }
  return createSeedWorkspace();
}

export interface WorkspaceContextValue {
  workspaceReady: boolean;
  state: WorkspaceState;
  // Tree navigation
  toggleExpand: (pageId: string) => void;
  setSidebarWidth: (width: number) => void;
  toggleSidebar: () => void;
  // Page CRUD
  createPage: (parentId: string | null, title?: string, initialBlocks?: PageBlock[], nav?: NavOptions, linkFrom?: NestSource) => string;
  renamePage: (pageId: string, title: string) => void;
  deletePage: (pageId: string) => void;
  archivePage: (pageId: string) => void;
  restorePage: (pageId: string) => void;
  recentPages: string[];
  unopenedPages: ReadonlySet<string>;
  duplicatePage: (pageId: string) => void;
  movePage: (pageId: string, newParentId: string | null) => void;
  // Block CRUD
  /** opts.autoEdit (default true) opens a new text block ready to type in; the AI bridge passes false */
  addBlock: (
    pageId: string,
    type: PageBlock['type'],
    afterBlockId?: string,
    opts?: { autoEdit?: boolean; parentToggleId?: string }
  ) => string;
  addBlockToColumn: (
    pageId: string,
    columnsBlockId: string,
    colIndex: number,
    type: ColumnChild['type']
  ) => string;
  setToggleTitle: (pageId: string, blockId: string, title: string) => void;
  wrapInToggle: (pageId: string, blockId: string, title?: string) => string;
  unwrapToggle: (pageId: string, blockId: string) => void;
  insertToggle: (pageId: string, toggle: ToggleBlock, opts: TogglePosition) => void;
  splitBlockIntoColumns: (pageId: string, blockId: string, opts?: { content?: string }) => { columnsBlockId: string; blockId?: string };
  unwrapColumnsBlock: (pageId: string, columnsBlockId: string) => void;
  addColumnToColumnsBlock: (pageId: string, columnsBlockId: string) => void;
  removeColumnFromColumnsBlock: (pageId: string, columnsBlockId: string, colIndex: number) => void;
  setColumnsRatios: (pageId: string, columnsBlockId: string, ratios: number[]) => void;
  moveBlockInColumns: (
    pageId: string,
    columnsBlockId: string,
    colIndex: number,
    blockId: string,
    direction: 'up' | 'down' | 'left' | 'right'
  ) => void;
  updateMarkdownBlock: (pageId: string, blockId: string, content: string) => void;
  /** Called when a text block stops being edited: turns any ```mermaid flowchart or ```excalidraw fence into a live block */
  commitMarkdownBlock: (pageId: string, blockId: string) => void;
  updateDiagramBlockMeta: (pageId: string, blockId: string, patch: Partial<Pick<DiagramBlock, 'title' | 'height'>>) => void;
  updateDiagramData: (pageId: string, blockId: string, updater: (prev: DiagramData) => DiagramData, recordHistory?: boolean, tabId?: string) => void;
  updateSketchBlockMeta: (pageId: string, blockId: string, patch: Partial<Pick<SketchBlock, 'title' | 'height'>>) => void;
  /** Replaces the drawing of one tab of a sketch block (the main tab when tabId is omitted) */
  updateScene: (pageId: string, blockId: string, tabId: string, scene: SceneBlock['scene']) => void;
  updateSketchData: (pageId: string, blockId: string, sketch: SketchData, recordHistory?: boolean, tabId?: string) => void;
  /** Which tab each canvas block is showing (blockId -> tabId) in this browser tab */
  activeSketchTabs: Record<string, string>;
  setActiveSketchTab: (blockId: string, tabId: string) => void;
  /** Adds a tab to a canvas block, makes it the visible one, and returns its id */
  addSketchTab: (pageId: string, blockId: string, opts?: { title?: string; sketch?: SketchData; scene?: SceneBlock['scene']; diagram?: DiagramData; type?: CanvasBlock['type']; background?: boolean }) => string;
  renameSketchTab: (pageId: string, blockId: string, tabId: string, title: string) => void;
  /** Deletes a tab. Deleting the main tab promotes the next tab to main. */
  deleteSketchTab: (pageId: string, blockId: string, tabId: string) => void;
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
  // Auto-Zoom switch: when ON, wheel zooms any hovered canvas; when OFF, click a canvas to arm wheel zoom
  autoZoom: boolean;
  setAutoZoom: (enabled: boolean) => void;
  toggleAutoZoom: () => void;
  armedCanvasId: string | null;
  setArmedCanvasId: (blockId: string | null) => void;
  // Multi-pane & Sticky panes (1–4 pane 2D grid) + Back/Forward navigation
  openPage: (pageId: string, opts?: NavOptions) => void;
  canGoBack: (paneId: string) => boolean;
  canGoForward: (paneId: string) => boolean;
  goPaneHistory: (paneId: string, delta: number) => void;
  setActivePane: (paneId: string) => void;
  togglePaneSticky: (paneId: string) => void;
  dropPage: (pageId: string, drop: TreeDrop) => void;
  /** Make a pane THE target pane for middle-click (null clears it) */
  setTargetPane: (paneId: string | null) => void;
  setPaneFocusedBlock: (paneId: string, blockId?: string) => void;
  setPaneWidth: (paneId: string, width: number) => void;
  setLayoutMode: (mode: PaneLayoutMode) => void;
  flipLayout: (axis: FlipAxis) => void;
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
    opts?: { newPane?: boolean; sourcePaneId?: string; collapse?: boolean; tabId?: string }
  ) => void;
  /** Id of a block that was just added and should open ready to type in */
  autoEditBlockId: string | null;
  clearAutoEdit: () => void;
  // Workspace default colour key (every diagram inherits it unless it overrides a colour)
  setColorKeyEntry: (color: ColorName, meaning: string) => void;
  setColorKey: (key: ColorKey) => void;
  // Workspace utilities
  importPage: (parentId: string | null, title: string, blocks: PageBlock[]) => void;
  importPdfPage: (parentId: string | null, title: string, pdf: PdfMetadata, nav?: NavOptions) => string;
  updatePdfMeta: (pageId: string, patch: Partial<PdfMetadata>) => void;
  replaceWorkspace: (next: WorkspaceState) => void;
  resetToSeed: () => void;
  // Ancestor breadcrumb helper
  getPagePath: (pageId: string) => PageItem[];
}

// Preserve context identity across Vite HMR reloads so consumers never lose their Provider
const WORKSPACE_CTX_KEY = '__diaflex_workspace_context__';
const WorkspaceContext: React.Context<WorkspaceContextValue | null> =
  ((globalThis as Record<string, unknown>)[WORKSPACE_CTX_KEY] as React.Context<WorkspaceContextValue | null>) ??
  (((globalThis as Record<string, unknown>)[WORKSPACE_CTX_KEY] =
    createContext<WorkspaceContextValue | null>(null)) as React.Context<WorkspaceContextValue | null>);

export const makeNewLeafBlock = (id: string, type: 'markdown' | CanvasBlock['type']): LeafBlock =>
    type === 'markdown'
      ? { id, type: 'markdown', content: '' }
      : type === 'scene' ? { id, type, title: '3D scene', scene: { objects: [] } }
      : type === 'sketch'
      ? { id, type: 'sketch', title: 'New Sketch', sketch: { elements: [] } }
      : { id, type: 'diagram', title: 'New Diagram', diagram: makeEmptyDiagram() };

const makeColumnChild = (id: string, type: ColumnChild['type']): ColumnChild =>
  type === 'toggle' ? { id, type, title: 'Explanation', blocks: [] } : makeNewLeafBlock(id, type);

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
  const [autoZoom, setAutoZoomState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTO_ZOOM_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [armedCanvasId, setArmedCanvasId] = useState<string | null>(null);
  const [activeSketchTabs, setActiveSketchTabs] = useState(restoreCanvasTabs);
  useLayoutEffect(() => {
    // Keep this view preference out of shared workspace edits and undo history.
    try {
      sessionStorage.setItem(CANVAS_TABS_KEY, JSON.stringify(activeSketchTabs));
    } catch {
      // The in-memory selection still works when storage is disabled.
    }
  }, [activeSketchTabs]);
  const setActiveSketchTab = useCallback((blockId: string, tabId: string) => {
    setActiveSketchTabs((prev) => (prev[blockId] === tabId ? prev : { ...prev, [blockId]: tabId }));
  }, []);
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
  const [workspaceReady, setWorkspaceReady] = useState(!import.meta.env.DEV);
  const serverAvailableRef = useRef(false);
  const serverSyncReadyRef = useRef(false);
  const skipNextServerSaveRef = useRef(false);
  /** The newest edit that is not on disk yet */
  const pendingServerSaveRef = useRef<WorkspaceState | null>(null);
  /** The state the server holds, and its name for it. Null means the next save sends everything. */
  const savedRef = useRef<{ state: WorkspaceState; revision: string } | null>(null);
  const saveQueueRef = useRef<{ last: Promise<boolean>; turn: number }>({ last: Promise.resolve(true), turn: 0 });
  const localCopyFitsRef = useRef(true);
  const [saveFailed, setSaveFailed] = useState(false);
  const latestStateRef = useRef(state);
  latestStateRef.current = state;

  useLayoutEffect(() => {
    if (!workspaceReady) return;
    const { panes, activePaneId, layoutMode, splitColRatio, splitRowRatio, targetPaneId } = state;
    try {
      sessionStorage.setItem(PANE_VIEW_KEY, JSON.stringify({
        panes, activePaneId, layoutMode, splitColRatio, splitRowRatio, targetPaneId,
      }));
    } catch { /* Storage can be disabled. */ }
  }, [workspaceReady, state.panes, state.activePaneId, state.layoutMode, state.splitColRatio, state.splitRowRatio, state.targetPaneId]);

  const sendWorkspace = useCallback(async (state: WorkspaceState, leaving = false) => {
    const put = async (method: 'PUT' | 'PATCH', payload: object) => {
      const revision = crypto.randomUUID();
      const previous = savedRef.current;
      const body = JSON.stringify({ clientId: CLIENT_ID, revision, ...payload });
      // Name this save before it lands, so one sent while leaving can build on it.
      if (method === 'PATCH') savedRef.current = { state, revision };
      try {
        const res = await fetch('/__diaflex/storage/workspace', {
          method, body,
          headers: { 'Content-Type': 'application/json' },
          // Browsers refuse to keep a request over 64 KB alive after the page is gone.
          keepalive: leaving && body.length < 20_000,
        });
        if (res.ok && method === 'PUT' && savedRef.current === previous) savedRef.current = { state, revision };
        if (!res.ok) savedRef.current = null;
        return res.ok;
      } catch (error) {
        savedRef.current = null;
        throw error;
      }
    };
    try {
      const saved = savedRef.current;
      // The server refuses a change when another tab saved in between or it restarted.
      const ok = Boolean(saved && await put('PATCH', workspaceChange(saved.state, state, saved.revision))) ||
        await put('PUT', { state });
      setSaveFailed(!ok);
      return ok;
    } catch {
      setSaveFailed(true);
      return false;
    }
  }, []);

  // One save at a time, in order. A newer state replaces any that is still waiting.
  const pushWorkspaceToServer = useCallback((state: WorkspaceState) => {
    const queue = saveQueueRef.current;
    const turn = ++queue.turn;
    queue.last = queue.last.then(() => turn === queue.turn ? sendWorkspace(state) : false);
    return queue.last;
  }, [sendWorkspace]);

  // Keep trying while the dev server is down, and ask before a reload drops the edits.
  useEffect(() => {
    if (!saveFailed) return;
    const retry = window.setInterval(() => void pushWorkspaceToServer(latestStateRef.current), 2000);
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => {
      window.clearInterval(retry);
      window.removeEventListener('beforeunload', ask);
    };
  }, [saveFailed, pushWorkspaceToServer]);

  const toggleEditMode = useCallback(() => setEditMode((v) => !v), []);

  const setAutoZoom = useCallback((enabled: boolean) => {
    setAutoZoomState(enabled);
    if (enabled) setArmedCanvasId(null);
    try {
      localStorage.setItem(AUTO_ZOOM_KEY, enabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleAutoZoom = useCallback(() => {
    setAutoZoomState((prev) => {
      const next = !prev;
      if (next) setArmedCanvasId(null);
      try {
        localStorage.setItem(AUTO_ZOOM_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const lightboxPageRef = useRef<string | undefined>(undefined);
  lightboxPageRef.current = lightboxTarget?.pageId;
  const shownPages = (panes: PaneItem[]) => [lightboxPageRef.current, ...panes.map(p => p.pageId)];

  // A canvas that opens now can reach objects that older undo steps still share.
  const shownKey = shownPages(state.panes).join('/');
  const detachedRef = useRef<Set<string | null | undefined>>(new Set());
  useLayoutEffect(() => {
    const shown = shownPages(latestStateRef.current.panes);
    const opened = shown.filter(id => !detachedRef.current.has(id));
    detachedRef.current = new Set(shown);
    if (!opened.length) return;
    for (const step of [...undoRef.current.past, ...undoRef.current.future]) step.pages = detachPages(step.pages, opened);
  }, [shownKey]);

  const recordUndoSnapshot = useCallback(
    ({ pages: prevPages, pinnedPageIds, panes }: WorkspaceState, coalesceKey?: string) => {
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
      stack.past.push({ pages: detachPages(prevPages, shownPages(panes)), pinnedPageIds });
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

  // Initial hydration + live cross-tab sync with the local Vite disk store (`.diaflex-data/`)
  useEffect(() => {
    if (!import.meta.env.DEV || typeof fetch === 'undefined') return;
    let cancelled = false;

    const hydrateFromServer = async () => {
      try {
        const res = await fetch('/__diaflex/storage/workspace');
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          exists?: boolean;
          state?: Partial<WorkspaceState>;
        };
        if (cancelled || !data?.ok) return;
        serverAvailableRef.current = true;

        if (!data.exists || !data.state) {
          await pushWorkspaceToServer(latestStateRef.current);
          void syncLocalSketchFilesToServer();
          void syncLocalPdfFilesToServer();
          try {
            localStorage.setItem(SERVER_SYNC_MIGRATED_KEY, '1');
          } catch {
            // ignore
          }
          serverSyncReadyRef.current = true;
          return;
        }

        const serverState = parseAndMigrateState(data.state);
        if (serverState) {
          let alreadyMigrated = false;
          try {
            alreadyMigrated = localStorage.getItem(SERVER_SYNC_MIGRATED_KEY) === '1';
          } catch {
            alreadyMigrated = true;
          }

          if (!alreadyMigrated) {
            const { merged, changed } = mergeUnmigratedLocalPages(serverState, latestStateRef.current);
            try {
              localStorage.setItem(SERVER_SYNC_MIGRATED_KEY, '1');
            } catch {
              // ignore
            }
            skipNextServerSaveRef.current = true;
            setState(restorePaneView(merged));
            if (changed) {
              await pushWorkspaceToServer(merged);
              void syncLocalSketchFilesToServer();
              void syncLocalPdfFilesToServer();
            }
          } else {
            skipNextServerSaveRef.current = true;
            setState(restorePaneView(serverState));
          }
        }
        serverSyncReadyRef.current = true;
      } catch {
        // Static build or offline: stay in localStorage-only mode
      }
    };

    void hydrateFromServer().finally(() => {
      if (!cancelled) setWorkspaceReady(true);
    });

    const handleRemoteUpdate = async (ev: Event) => {
      const detail = (ev as CustomEvent<{ clientId?: string }>).detail;
      if (detail?.clientId === CLIENT_ID) return;
      try {
        const res = await fetch('/__diaflex/storage/workspace');
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          exists?: boolean;
          state?: Partial<WorkspaceState>;
        };
        if (cancelled || !data?.ok || !data.exists || !data.state) return;
        const serverState = parseAndMigrateState(data.state);
        if (!serverState) return;
        savedRef.current = null;
        skipNextServerSaveRef.current = true;
        setState((prev) => {
          const validPanes = prev.panes.filter((p) => p.pageId === null || serverState.pages[p.pageId]);
          const nextPanes = validPanes.length > 0 ? validPanes : serverState.panes;
          const nextActivePaneId = nextPanes.some((p) => p.id === prev.activePaneId)
            ? prev.activePaneId
            : nextPanes[0].id;
          return {
            ...prev,
            pages: serverState.pages,
            shelf: serverState.shelf,
            colorKey: serverState.colorKey,
            pinnedPageIds: serverState.pinnedPageIds,
            targetPaneId: nextPanes.some((p) => p.id === prev.targetPaneId) ? prev.targetPaneId : null,
            expandedPageIds: { ...prev.expandedPageIds, ...serverState.expandedPageIds },
            panes: nextPanes,
            activePaneId: nextActivePaneId,
          };
        });
      } catch {
        // ignore
      }
    };

    const flushPendingSave = () => {
      if (pendingServerSaveRef.current && serverAvailableRef.current && serverSyncReadyRef.current) {
        pendingServerSaveRef.current = null;
        void sendWorkspace(latestStateRef.current, true);
      }
    };

    window.addEventListener('diaflex:server-workspace-updated', handleRemoteUpdate);
    window.addEventListener('pagehide', flushPendingSave);
    window.addEventListener('beforeunload', flushPendingSave);
    return () => {
      cancelled = true;
      window.removeEventListener('diaflex:server-workspace-updated', handleRemoteUpdate);
      window.removeEventListener('pagehide', flushPendingSave);
      window.removeEventListener('beforeunload', flushPendingSave);
    };
  }, [pushWorkspaceToServer, sendWorkspace]);

  // Autosave to localStorage + shared local Vite disk store
  useEffect(() => {
    const shouldPushServer =
      serverAvailableRef.current && serverSyncReadyRef.current && !skipNextServerSaveRef.current;
    if (skipNextServerSaveRef.current) {
      skipNextServerSaveRef.current = false;
    }
    if (shouldPushServer) {
      pendingServerSaveRef.current = state;
    }
    const timer = window.setTimeout(() => {
      // Past the browser's quota every attempt fails, after encoding the whole workspace.
      // Stop trying once the disk store has the pages.
      if (localCopyFitsRef.current || !serverAvailableRef.current) {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch {
          localCopyFitsRef.current = false;
        }
      }
      if (shouldPushServer) {
        void pushWorkspaceToServer(state).then(ok => {
          if (ok && pendingServerSaveRef.current === state) pendingServerSaveRef.current = null;
        });
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [state, pushWorkspaceToServer]);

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
    setState((prev) => ({ ...prev, sidebarWidth: clampSidebarWidth(width) }));
  }, []);

  const toggleSidebar = useCallback(() => {
    setState((prev) => ({ ...prev, sidebarCollapsed: !prev.sidebarCollapsed }));
  }, []);

  const openPage = useCallback((pageId: string, opts?: NavOptions) => {
    setState((prev) => navigateTo(prev, pageId, opts));
  }, []);

  // Resolve after hydration, before pane history copies the current URL.
  useLayoutEffect(() => {
    if (!workspaceReady) return;
    const followCanvasLink = () => {
      // Copied Markdown links use #page:<id>, including when opened outside the editor.
      const hash = location.hash.slice(1);
      const params = new URLSearchParams(hash.startsWith('page:') ? 'canvas=' + hash.slice(5) : hash);
      const pageId = params.get('canvas');
      if (!pageId) return;
      // A page link is a one-time request. Reloads should restore the saved panes.
      history.replaceState(history.state, '', location.pathname + location.search);
      const page = latestStateRef.current.pages[pageId];
      if (!page) return;
      const block = findBlockById(page.blocks, params.get('block') ?? '');
      const tab = isCanvas(block) && findCanvasTab(block, params.get('tab') ?? MAIN_SKETCH_TAB_ID);
      window.dispatchEvent(new Event('diaflex:page-link'));
      closeLightbox();
      if (tab) setActiveSketchTab(block.id, tab.id);
      openPage(pageId, { focusedBlockId: tab ? block.id : undefined });
      if (block && !tab) revealBlock(pageId, block.id);
    };
    followCanvasLink();
    window.addEventListener('hashchange', followCanvasLink);
    return () => window.removeEventListener('hashchange', followCanvasLink);
  }, [workspaceReady, closeLightbox, openPage, setActiveSketchTab]);

  const createPage = useCallback(
    (parentId: string | null, title = 'Untitled Page', initialBlocks?: PageBlock[], nav?: NavOptions, linkFrom?: NestSource) => {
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
        const ownBlocks = mapLeafBlocks(blocks, (b) =>
          mapDiagrams(b, (diagram) => ({ ...diagram, legend: stripInheritedLegend(diagram.legend, prev.colorKey) }))
        );
        const page: PageItem = { id, title, parentId, order: maxOrder + 1, blocks: ownBlocks, createdAt: now, updatedAt: now };
        const pages = { ...prev.pages, [id]: page };
        if (linkFrom && parentId) {
          const parent = prev.pages[parentId];
          const source = parent && findBlockById(parent.blocks, linkFrom.blockId);
          if (!source || source.type === 'columns' || source.type === 'toggle') return prev;
          const linked = source.type === 'markdown' && linkHighlight(source.content, linkFrom, id);
          const tab = isCanvas(source) && linkFrom.tabId
            ? findCanvasTab(source, linkFrom.tabId) : undefined;
          const pick = tab && tab.id === linkFrom.tabId && linkFrom.pickedId
            ? linkCanvasPick(tab, linkFrom.pickedId, id) : null;
          const replacement: PageBlock[] = pick && tab && isCanvas(source)
            ? [withTabData(source, tab.id, pick)]
            : linked && source.type === 'markdown'
            ? [{ ...source, content: linked }]
            : [source, { id: firstBlockId, type: 'markdown', content: `[[${id}|${title}]]` }];
          pages[parentId] = {
            ...parent, updatedAt: now, blocks: replaceLeafBlock(parent.blocks, source.id, replacement),
          };
        }
        recordUndoSnapshot(prev);
        const next = { ...prev, pages };
        return nav?.background ? next : navigateTo(next, id, nav);
      });
      return id;
    },
    [recordUndoSnapshot]
  );

  const renamePage = useCallback((pageId: string, title: string) => {
    const clean = title.trim() || 'Untitled';
    setState((prev) => {
      const page = prev.pages[pageId];
      if (!page || page.title === clean) return prev;
      recordUndoSnapshot(prev, `rename:${pageId}`);
      const pages = { ...prev.pages, [pageId]: { ...page, title: clean, updatedAt: Date.now() } };

      // Keep [[Old Title]] links pointing at this page, but only when the old title was
      // unambiguous and the new one does not collide with another page.
      const sameTitle = (t: string) =>
        Object.values(prev.pages).filter((p) => p.id !== pageId && p.title.trim().toLowerCase() === t.trim().toLowerCase()).length;
      if (sameTitle(page.title) === 0 && sameTitle(clean) === 0) {
        for (const [id, pg] of Object.entries(pages)) {
          let touched = false;
          const blocks = mapLeafBlocks(pg.blocks, (b) => {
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

  // Ordinary undo snapshots only hold active pages. Never resurrect a second
  // copy of a shelved branch by replaying a snapshot across a shelf change.
  const shelfKey = state.shelf?.map(b => b.id + '/' + b.expires).join(',');
  useEffect(() => {
    undoRef.current = { past: [], future: [] };
    setHistoryTick(t => t + 1);
  }, [shelfKey]);

  const archivePage = useCallback((id: string) => setState(prev => shelve(prev, id, false)), []);
  const deletePage = useCallback((id: string) => setState(prev => shelve(prev, id, true)), []);
  const restorePage = useCallback((id: string) => setState(prev => restoreBranch(prev, id)), []);

  useEffect(() => {
    if (!workspaceReady || !state.shelf?.some(b => b.expires)) return;
    const check = () => {
      const current = latestStateRef.current;
      const next = expireTrash(current);
      if (next === current) return;
      const kept = [next.pages, ...next.shelf?.map(b => b.pages) ?? []];
      const files = new Set(kept.flatMap(pages => Object.values(pages).map(p => p.pdf?.fileId)));
      for (const entry of current.shelf ?? []) {
        if (next.shelf?.some(item => item.id === entry.id)) continue;
        for (const page of Object.values(entry.pages)) {
          if (page.pdf && !files.has(page.pdf.fileId)) void deletePdfFile(page.pdf.fileId);
        }
      }
      setState(prev => prev === current ? next : expireTrash(prev));
    };
    check();
    const timer = window.setInterval(check, 60_000);
    return () => clearInterval(timer);
  }, [state.shelf, workspaceReady]);

  const [recentPages, setRecentPages] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('diaflex.recent') ?? '[]'); } catch { return []; }
  });
  const unopenedPages = useUnopenedPages(workspaceReady, state.panes, recentPages, state.pages);
  const currentPageId = state.panes.find(p => p.id === state.activePaneId)?.pageId;
  useEffect(() => {
    if (!workspaceReady || !currentPageId || recentPages[0] === currentPageId) return;
    const next = [currentPageId, ...recentPages.filter(id => id !== currentPageId)].slice(0, 20);
    setRecentPages(next);
    try { localStorage.setItem('diaflex.recent', JSON.stringify(next)); } catch { /* session only */ }
  }, [currentPageId, recentPages, workspaceReady]);

  const duplicatePage = useCallback((pageId: string) => {
    const id = newPageId();
    const now = Date.now();
    setState((prev) => {
      const src = prev.pages[pageId];
      if (!src) return prev;
      recordUndoSnapshot(prev);
      const clonedBlocks: PageBlock[] = reindexClonedBlocks(structuredClone(src.blocks), id.slice(3));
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

  const dropPage = useCallback((pageId: string, drop: TreeDrop) => {
    setState(prev => {
      const next = moveInTree(prev, pageId, drop);
      if (next !== prev) recordUndoSnapshot(prev);
      return next;
    });
  }, [recordUndoSnapshot]);

  const movePage = useCallback((pageId: string, parentId: string | null) => {
    // Bridge moves to the root retain any existing pin and its position.
    if (!parentId && latestStateRef.current.pinnedPageIds?.includes(pageId)) return;
    dropPage(pageId, parentId ? { id: parentId, position: 'inside' } : { section: 'pages' });
  }, [dropPage]);

  // All structural edits share recursive lookup, undo and focus cleanup.
  const editPageBlocks = useCallback((
    pageId: string,
    edit: (blocks: PageBlock[]) => PageBlock[],
    undoKey?: string | false
  ) => {
    setState(prev => {
      const page = prev.pages[pageId];
      if (!page) return prev;
      const blocks = edit(page.blocks);
      if (blocks === page.blocks) return prev;
      if (undoKey !== false) recordUndoSnapshot(prev, undoKey);
      return {
        ...prev,
        pages: { ...prev.pages, [pageId]: { ...page, blocks, updatedAt: Date.now() } },
        panes: prev.panes.map(p =>
          p.pageId === pageId && p.focusedBlockId && !findBlockById(blocks, p.focusedBlockId)
            ? { ...p, focusedBlockId: undefined, diagramTrail: undefined }
            : p
        ),
      };
    });
  }, [recordUndoSnapshot]);

  const addBlock = useCallback((
    pageId: string,
    type: PageBlock['type'],
    afterBlockId?: string,
    opts?: { autoEdit?: boolean; parentToggleId?: string }
  ) => {
    const id = newBlockId();
    if (opts?.autoEdit !== false && (type === 'markdown' || type === 'toggle')) setAutoEditBlockId(id);
    const next: PageBlock = type === 'columns'
      ? { id, type, columns: [[], []], ratios: [0.5, 0.5] }
      : makeColumnChild(id, type);
    const insert = (blocks: PageBlock[]) => {
      if (!afterBlockId) return [...blocks, next];
      if (afterBlockId === '__START__') return [next, ...blocks];
      return editBlockList(blocks, afterBlockId, (items, index, inColumn) =>
        inColumn && next.type === 'columns' ? items : items.toSpliced(index + 1, 0, next));
    };
    editPageBlocks(pageId, blocks => {
      if (!opts?.parentToggleId) return insert(blocks);
      const parent = findBlockById(blocks, opts.parentToggleId);
      if (parent?.type !== 'toggle') return blocks;
      const nested = insert(parent.blocks);
      return nested === parent.blocks ? blocks : replaceLeafBlock(blocks, parent.id, [{ ...parent, blocks: nested }]);
    });
    return id;
  }, [editPageBlocks]);

  const setToggleTitle = useCallback((pageId: string, blockId: string, title: string) => {
    editPageBlocks(pageId, blocks => {
      const toggle = findBlockById(blocks, blockId);
      if (toggle?.type !== 'toggle' || toggle.title === title) return blocks;
      return replaceLeafBlock(blocks, blockId, [{ ...toggle, title }]);
    }, 'toggle-title:' + blockId);
  }, [editPageBlocks]);

  const wrapInToggle = useCallback((pageId: string, blockId: string, title = 'Explanation') => {
    const id = newBlockId();
    setAutoEditBlockId(id);
    editPageBlocks(pageId, blocks => {
      const target = findBlockById(blocks, blockId);
      if (!target) return blocks;
      return replaceLeafBlock(blocks, blockId, [{ id, type: 'toggle', title, blocks: [target] }]);
    });
    return id;
  }, [editPageBlocks]);

  const unwrapToggle = useCallback((pageId: string, blockId: string) => {
    editPageBlocks(pageId, blocks => {
      const toggle = findBlockById(blocks, blockId);
      return toggle?.type === 'toggle' ? replaceLeafBlock(blocks, blockId, toggle.blocks) : blocks;
    });
  }, [editPageBlocks]);

  const insertToggle = useCallback((pageId: string, toggle: ToggleBlock, opts: TogglePosition) => {
    // Validate the anchor before scheduling React work so callers get synchronous errors.
    const page = latestStateRef.current.pages[pageId];
    if (!page || page.pdf) throw new Error('Choose a non-PDF page for the toggle.');
    const next = insertToggleIntoBlocks(page.blocks, toggle, opts);
    editPageBlocks(pageId, blocks => {
      if (blocks === page.blocks) return next;
      // An earlier queued edit may have changed this page. Never overwrite it with a stale tree.
      try { return insertToggleIntoBlocks(blocks, toggle, opts); }
      catch { return blocks; }
    });
  }, [editPageBlocks]);

  const editColumns = useCallback((
    pageId: string, columnsBlockId: string,
    edit: (target: ColumnsBlock) => PageBlock[],
    undoKey?: false
  ) => {
    editPageBlocks(pageId, blocks => {
      const target = findBlockById(blocks, columnsBlockId);
      if (target?.type !== 'columns') return blocks;
      const replacement = edit(target);
      return replacement.length === 1 && replacement[0] === target
        ? blocks : replaceLeafBlock(blocks, columnsBlockId, replacement);
    }, undoKey);
  }, [editPageBlocks]);

  const addBlockToColumn = useCallback((
    pageId: string, columnsBlockId: string, colIndex: number, type: ColumnChild['type']
  ) => {
    const id = newBlockId();
    if (type === 'markdown' || type === 'toggle') setAutoEditBlockId(id);
    const child = makeColumnChild(id, type);
    editColumns(pageId, columnsBlockId, target => {
      if (!target.columns[colIndex]) return [target];
      const columns = target.columns.map((col, i) => i === colIndex ? [...col, child] : col);
      return [{ ...target, columns }];
    });
    return id;
  }, [editColumns]);

  const splitBlockIntoColumns = useCallback((pageId: string, blockId: string, opts?: { content?: string }) => {
    const columnsBlockId = newBlockId();
    const content = opts?.content ?? '';
    const rightBlockId = content.trim() ? newBlockId() : undefined;
    editPageBlocks(pageId, blocks => editBlockList(blocks, blockId, (items, index, inColumn) => {
      const target = items[index];
      if (inColumn || target.type === 'columns') return items;
      return items.toSpliced(index, 1, {
        id: columnsBlockId,
        type: 'columns',
        columns: [[target], rightBlockId ? [{ id: rightBlockId, type: 'markdown', content }] : []],
        ratios: [0.5, 0.5],
      });
    }));
    return { columnsBlockId, blockId: rightBlockId };
  }, [editPageBlocks]);

  const unwrapColumnsBlock = useCallback((pageId: string, columnsBlockId: string) => {
    editColumns(pageId, columnsBlockId, target => target.columns.flat());
  }, [editColumns]);

  const addColumnToColumnsBlock = useCallback((pageId: string, columnsBlockId: string) => {
    editColumns(pageId, columnsBlockId, target => {
      if (target.columns.length >= 3) return [target];
      const columns = [...target.columns, []];
      return [{ ...target, columns, ratios: normalizeColumnRatios(columns.length) }];
    });
  }, [editColumns]);

  const removeColumnFromColumnsBlock = useCallback((pageId: string, columnsBlockId: string, colIndex: number) => {
    editColumns(pageId, columnsBlockId, target => {
      if (!target.columns[colIndex]) return [target];
      const columns = target.columns.filter((_, i) => i !== colIndex);
      return columns.length <= 1 ? columns[0] ?? [] : [{ ...target, columns, ratios: normalizeColumnRatios(columns.length) }];
    });
  }, [editColumns]);

  const setColumnsRatios = useCallback((pageId: string, columnsBlockId: string, ratios: number[]) => {
    editColumns(pageId, columnsBlockId, target => [
      { ...target, ratios: normalizeColumnRatios(target.columns.length, ratios) },
    ], false);
  }, [editColumns]);

  const moveBlockInColumns = useCallback((
    pageId: string,
    columnsBlockId: string,
    colIndex: number,
    blockId: string,
    direction: 'up' | 'down' | 'left' | 'right'
  ) => {
    editColumns(pageId, columnsBlockId, target => {
      const col = target.columns[colIndex];
      const idx = col?.findIndex(inner => inner.id === blockId) ?? -1;
      if (idx < 0) return [target];
      const columns = target.columns.map(c => [...c]);
      if (direction === 'up' || direction === 'down') {
        const nextIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (nextIdx < 0 || nextIdx >= col.length) return [target];
        const [moved] = columns[colIndex].splice(idx, 1);
        columns[colIndex].splice(nextIdx, 0, moved);
      } else {
        const destCol = direction === 'left' ? colIndex - 1 : colIndex + 1;
        if (!columns[destCol]) return [target];
        const [moved] = columns[colIndex].splice(idx, 1);
        columns[destCol].push(moved);
      }
      return [{ ...target, columns }];
    });
  }, [editColumns]);

  const updateMarkdownBlock = useCallback((pageId: string, blockId: string, content: string) => {
    setState((prev) => {
      const page = prev.pages[pageId];
      if (!page) return prev;
      recordUndoSnapshot(prev, `md:${blockId}`);
      return {
        ...prev,
        pages: {
          ...prev.pages,
          [pageId]: {
            ...page,
            updatedAt: Date.now(),
            blocks: mapLeafBlocks(page.blocks, (b) =>
              b.id === blockId && b.type === 'markdown' ? { ...b, content } : b
            ),
          },
        },
      };
    });
  }, [recordUndoSnapshot]);

  const commitMarkdownBlock = useCallback((pageId: string, blockId: string) => {
    const snapshot = latestStateRef.current;
    const page = snapshot.pages[pageId];
    const source = page && findBlockById(page.blocks, blockId);
    if (source?.type !== 'markdown' ||
        !/```(?:mermaid|excalidraw|scene|sketch)|<!--\s*(?:columns|toggle)\b/.test(source.content)) return;
    const parts = splitMarkdownIntoBlocks(source.content);
    if (!parts.some(b => b.type !== 'markdown')) return;
    // Keep the original text anchor when inserting a toggle or canvas into a paragraph.
    if (parts[0].type === 'markdown') parts[0].id = blockId;
    const apply = (ready: PageBlock[]) => {
      const replacement = mapLeafBlocks(ready, b => mapDiagrams(b, diagram => ({
        ...resolveDrillTargets(diagram, snapshot.pages, pageId).diagram,
        legend: stripInheritedLegend(diagram.legend, snapshot.colorKey),
      })));
      editPageBlocks(pageId, blocks => {
        const current = findBlockById(blocks, blockId);
        // Loading Excalidraw can take a moment. Never overwrite a subsequent edit.
        return current?.type === 'markdown' && current.content === source.content
          ? replaceLeafBlock(blocks, blockId, replacement) : blocks;
      });
    };
    // Keep ordinary paste synchronous. Hydrate nested sketches before mounting any of them.
    const hasSketch = flattenLeafBlocks(parts).some(b =>
      isCanvas(b) && (b.type === 'sketch' || b.tabs?.some(t => 'sketch' in t)));
    if (hasSketch) void hydrateParsedSketchBlocks(parts).then(apply);
    else apply(parts);
  }, [editPageBlocks]);

  const updateDiagramBlockMeta = useCallback(
    (pageId: string, blockId: string, patch: Partial<Pick<DiagramBlock, 'title' | 'height'>>) => {
      setState((prev) => {
        const page = prev.pages[pageId];
        if (!page) return prev;
        if (patch.title !== undefined) {
          recordUndoSnapshot(prev, `diag-title:${blockId}`);
        }
        return {
          ...prev,
          pages: {
            ...prev.pages,
            [pageId]: {
              ...page,
              updatedAt: Date.now(),
              blocks: mapLeafBlocks(page.blocks, (b) =>
                b.id === blockId && isCanvas(b) ? { ...b, ...patch } : b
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
      recordHistory = true,
      tabId = MAIN_SKETCH_TAB_ID
    ) => {
      setState((prev) => {
        const page = prev.pages[pageId];
        if (!page) return prev;
        const block = findBlockById(page.blocks, blockId);
        if (!isCanvas(block)) return prev;
        const tab = findCanvasTab(block, tabId);
        if (!tab || !('diagram' in tab)) return prev;
        let nextDiagram = updater(tab.diagram);
        if (nextDiagram === tab.diagram) return prev;
        if (nextDiagram.overlays?.length) {
          const ids = new Set([...nextDiagram.nodes, ...nextDiagram.subgraphs].map(item => item.id));
          const kept = nextDiagram.overlays.filter(layer => ids.has(layer.anchor));
          if (kept.length !== nextDiagram.overlays.length)
            nextDiagram = { ...nextDiagram, overlays: kept.length ? kept : undefined };
        }

        if (recordHistory) {
          recordUndoSnapshot(prev);
        }

        return {
          ...prev,
          pages: {
            ...prev.pages,
            [pageId]: {
              ...page,
              updatedAt: Date.now(),
              blocks: mapLeafBlocks(page.blocks, (b) =>
                b.id === blockId && isCanvas(b) ? withTabData(b, tabId, { diagram: nextDiagram }) : b
              ),
            },
          },
        };
      });
    },
    [recordUndoSnapshot]
  );

  const updateSketchBlockMeta = updateDiagramBlockMeta;

  const updateSketchData = useCallback(
    (pageId: string, blockId: string, sketch: SketchData, recordHistory = true, tabId?: string) => {
      setState((prev) => {
        const page = prev.pages[pageId];
        if (!page) return prev;
        const block = findBlockById(page.blocks, blockId);
        if (!isCanvas(block)) return prev;

        if (recordHistory) {
          recordUndoSnapshot(prev, `sketch:${blockId}:${tabId}`);
        }

        return {
          ...prev,
          pages: {
            ...prev.pages,
            [pageId]: {
              ...page,
              updatedAt: Date.now(),
              blocks: mapLeafBlocks(page.blocks, (b) =>
                b.id === blockId && isCanvas(b) ? withTabData(b, tabId ?? MAIN_SKETCH_TAB_ID, { sketch }) : b
              ),
            },
          },
        };
      });
    },
    [recordUndoSnapshot]
  );

  /** Applies `fn` to one canvas block on a page, recording an undo snapshot */
  const mutateCanvasBlock = useCallback(
    (pageId: string, blockId: string, fn: (b: CanvasBlock) => CanvasBlock, undoKey?: string) => {
      setState((prev) => {
        const page = prev.pages[pageId];
        if (!page) return prev;
        const block = findBlockById(page.blocks, blockId);
        if (!isCanvas(block)) return prev;
        recordUndoSnapshot(prev, undoKey);
        return {
          ...prev,
          pages: {
            ...prev.pages,
            [pageId]: {
              ...page,
              updatedAt: Date.now(),
              blocks: mapLeafBlocks(page.blocks, (b) => (b.id === blockId && isCanvas(b) ? fn(b) : b)),
            },
          },
        };
      });
    },
    [recordUndoSnapshot]
  );

  const updateScene = useCallback(
    (pageId: string, blockId: string, tabId: string, scene: SceneBlock['scene']) =>
      mutateCanvasBlock(pageId, blockId, b => withTabData(b, tabId, { scene }), 'scene:' + blockId + ':' + tabId),
    [mutateCanvasBlock]
  );

  const addSketchTab = useCallback(
    (pageId: string, blockId: string, opts?: { title?: string; sketch?: SketchData; scene?: SceneBlock['scene']; diagram?: DiagramData; type?: CanvasBlock['type']; background?: boolean }) => {
      const id = newSketchTabId();
      mutateCanvasBlock(pageId, blockId, (b) => {
        const title = opts?.title?.trim() || `${opts?.type === 'scene' ? '3D' : 'Tab'} ${(b.tabs?.length ?? 0) + 2}`;
        const tab = opts?.type === 'scene' || opts?.scene
          ? { id, title, scene: opts.scene ?? { objects: [] } }
          : opts?.type === 'diagram' || opts?.diagram
          ? { id, title, diagram: opts.diagram ?? makeEmptyDiagram() }
          : { id, title, sketch: opts?.sketch ?? { elements: [] } };
        return { ...b, tabs: [...(b.tabs ?? []), tab] };
      });
      if (!opts?.background) setActiveSketchTab(blockId, id);
      return id;
    },
    [mutateCanvasBlock, setActiveSketchTab]
  );

  const renameSketchTab = useCallback(
    (pageId: string, blockId: string, tabId: string, title: string) => {
      const clean = title.trim();
      if (!clean) return;
      mutateCanvasBlock(pageId, blockId, (b) =>
        tabId === MAIN_SKETCH_TAB_ID
          ? { ...b, mainTabTitle: clean }
          : { ...b, tabs: (b.tabs ?? []).map((t) => (t.id === tabId ? { ...t, title: clean } : t)) }
      );
    },
    [mutateCanvasBlock]
  );

  const deleteSketchTab = useCallback(
    (pageId: string, blockId: string, tabId: string) => {
      mutateCanvasBlock(pageId, blockId, (b) => {
        const rest = b.tabs ?? [];
        if (tabId !== MAIN_SKETCH_TAB_ID) {
          return { ...b, tabs: rest.filter((t) => t.id !== tabId) };
        }
        if (rest.length === 0) return b; // a sketch always keeps one drawing
        const [next, ...others] = rest;
        const base = { id: b.id, title: b.title, height: b.height, mainTabTitle: next.title, tabs: others };
        return 'scene' in next ? { ...base, type: 'scene', scene: next.scene } : 'diagram' in next
          ? { ...base, type: 'diagram', diagram: next.diagram }
          : { ...base, type: 'sketch', sketch: next.sketch };
      });
      const block = findBlockById(latestStateRef.current.pages[pageId]?.blocks ?? [], blockId);
      setActiveSketchTabs((prev) => {
        const next = isCanvas(block) ? tabAfterDelete(block, tabId, prev[blockId]) : MAIN_SKETCH_TAB_ID;
        return prev[blockId] === next ? prev : { ...prev, [blockId]: next };
      });
    },
    [mutateCanvasBlock]
  );

  const canUndo = useCallback(() => undoRef.current.past.length > 0, []);
  const canRedo = useCallback(() => undoRef.current.future.length > 0, []);

  const travel = useCallback((from: 'past' | 'future') => {
    const stack = undoRef.current;
    const snapshot = stack[from].pop();
    if (!snapshot) return;
    const target = detachPages(snapshot.pages, shownPages(latestStateRef.current.panes));
    stack.lastCoalesceKey = undefined;
    stack.lastSource = undefined;
    let saved = false;
    setState((prev) => {
      if (!saved) {
        stack[from === 'past' ? 'future' : 'past'].push({
          pages: detachPages(prev.pages, shownPages(prev.panes)), pinnedPageIds: prev.pinnedPageIds,
        });
        saved = true;
      }
      const fallbackId = Object.keys(target)[0];
      return {
        ...prev,
        pages: target,
        pinnedPageIds: snapshot.pinnedPageIds,
        panes: prev.panes.map((p) =>
          p.pageId === null ? p : !target[p.pageId]
            ? { ...p, pageId: fallbackId, focusedBlockId: undefined, diagramTrail: undefined }
            : p.focusedBlockId && !findBlockById(target[p.pageId].blocks, p.focusedBlockId)
            ? { ...p, focusedBlockId: undefined, diagramTrail: undefined }
            : p
        ),
      };
    });
    setHistoryTick((t) => t + 1);
  }, []);

  const undo = useCallback(() => travel('past'), [travel]);
  const redo = useCallback(() => travel('future'), [travel]);

  const deleteBlock = useCallback((pageId: string, blockId: string) => {
    editPageBlocks(pageId, blocks => deleteBlockById(blocks, blockId));
  }, [editPageBlocks]);

  const moveBlock = useCallback((pageId: string, blockId: string, direction: 'up' | 'down') => {
    editPageBlocks(pageId, blocks => editBlockList(blocks, blockId, (items, index) => {
      const next = direction === 'up' ? index - 1 : index + 1;
      if (next < 0 || next >= items.length) return items;
      const moved = [...items];
      [moved[index], moved[next]] = [moved[next], moved[index]];
      return moved;
    }));
  }, [editPageBlocks]);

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

  const goPaneHistory = useCallback((paneId: string, delta: number) => {
    const pane = state.panes.find(p => p.id === paneId);
    if (!pane?.history || !delta) return;
    const index = pane.historyIndex ?? pane.history.length - 1;
    let next = index + delta;
    while (next >= 0 && next < pane.history.length && !state.pages[pane.history[next]]) next += Math.sign(delta);
    const pageId = pane.history[next];
    if (!pageId) return;

    // Save the view we are leaving too, so Forward can retrace a drill.
    const views = pane.historyViews?.slice() ?? [];
    const dialog = lightboxTarget?.paneId === paneId ? lightboxTarget : null;
    const blockId = dialog?.blockId ?? pane.focusedBlockId ?? views[index]?.canvas?.blockId;
    views[index] = {
      focusedBlockId: pane.focusedBlockId, diagramTrail: pane.diagramTrail,
      canvas: blockId && pane.pageId ? {
        pageId: dialog?.pageId ?? pane.pageId, blockId,
        tabId: activeSketchTabs[blockId] ?? MAIN_SKETCH_TAB_ID, lightbox: !!dialog,
      } : undefined,
    };
    const view = views[next];
    const focus = view?.focusedBlockId;
    const focusedBlockId = focus && isCanvas(findBlockById(state.pages[pageId].blocks, focus)) ? focus : undefined;
    const canvas = view?.canvas;
    const block = canvas && findBlockById(state.pages[canvas.pageId]?.blocks ?? [], canvas.blockId);
    if (canvas && isCanvas(block)) {
      if (findCanvasTab(block, canvas.tabId)?.id === canvas.tabId) setActiveSketchTab(canvas.blockId, canvas.tabId);
      setLightboxTarget(canvas.lightbox ? { paneId, pageId: canvas.pageId, blockId: canvas.blockId } : null);
    } else closeLightbox();
    setState(prev => ({
      ...prev, activePaneId: paneId,
      panes: prev.panes.map(p => p.id === paneId ? {
        ...p, pageId, focusedBlockId, diagramTrail: focusedBlockId ? view?.diagramTrail : undefined,
        historyIndex: next, historyViews: views,
      } : p),
    }));
  }, [state.panes, state.pages, activeSketchTabs, lightboxTarget, setActiveSketchTab, closeLightbox]);

  const setActivePane = useCallback((paneId: string) => {
    setState((prev) => (prev.activePaneId === paneId ? prev : { ...prev, activePaneId: paneId }));
  }, []);

  const togglePaneSticky = useCallback((paneId: string) => {
    setState((prev) => ({
      ...prev,
      panes: prev.panes.map((p) => (p.id === paneId ? { ...p, sticky: !p.sticky } : p)),
    }));
  }, []);

  const setTargetPane = useCallback((paneId: string | null) => {
    setState((prev) => ({
      ...prev,
      targetPaneId: paneId && prev.panes.some((p) => p.id === paneId) ? paneId : null,
    }));
  }, []);

  const setPaneFocusedBlock = useCallback((paneId: string, blockId?: string) => {
    setState((prev) => ({
      ...prev,
      panes: prev.panes.map((p) => (p.id === paneId ? { ...p, focusedBlockId: blockId, diagramTrail: undefined } : p)),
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

  const flipLayout = useCallback((axis: FlipAxis) => {
    setState((prev) => flipPanes(prev, axis));
  }, []);

  const setLayoutMode = useCallback((mode: PaneLayoutMode) => {
    setState((prev) => {
      const targetCount = LAYOUT_SLOT_COUNT[mode];
      let panes = [...prev.panes];

      if (panes.length < targetCount) {
        // New panes start empty and show a page picker
        while (panes.length < targetCount) {
          panes.push({ id: newPaneId(), pageId: null, sticky: false, width: 520 });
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
        targetPaneId: panes.some((p) => p.id === prev.targetPaneId) ? prev.targetPaneId : null,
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
        targetPaneId: prev.targetPaneId === paneId ? null : prev.targetPaneId,
      };
    });
  }, []);

  const createAndLinkDrillDown = useCallback(
    (
      pageId: string,
      blockId: string,
      target: { kind: 'node'; id: string } | { kind: 'subgraph'; id: string },
      opts?: { newPane?: boolean; sourcePaneId?: string; collapse?: boolean; tabId?: string }
    ) => {
      const childPageId = newPageId();
      const textBlockId = newBlockId();
      const diagramBlockId = newBlockId();
      const now = Date.now();

      setState((prev) => {
        const parentPage = prev.pages[pageId];
        const canvas = parentPage ? findBlockById(parentPage.blocks, blockId) : undefined;
        const tabId = opts?.tabId ?? MAIN_SKETCH_TAB_ID;
        const blk = isCanvas(canvas) ? findCanvasTab(canvas, tabId) : undefined;
        if (!parentPage || !blk || !('diagram' in blk)) return prev;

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
            { id: 'step_1', label: `${title}: first step`, shape: 'rect', color: node.color, x: 266, y: 98, width: 176, height: 56 },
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
            { id: diagramBlockId, type: 'diagram', title, diagram: childDiagram },
            { id: textBlockId, type: 'markdown', content: intro },
          ],
          createdAt: now,
          updatedAt: now,
        };
        const updatedParent: PageItem = {
          ...parentPage,
          updatedAt: now,
          blocks: mapLeafBlocks(parentPage.blocks, (b) =>
            b.id === blockId && isCanvas(b) ? withTabData(b, tabId, { diagram: nextParentDiagram }) : b
          ),
        };

        recordUndoSnapshot(prev);
        return navigateTo(
          { ...prev, pages: { ...prev.pages, [pageId]: updatedParent, [childPageId]: child } },
          childPageId,
          {
            newPane: opts?.newPane, sourcePaneId: opts?.sourcePaneId, focusedBlockId: diagramBlockId,
            diagramTrail: [...(prev.panes.find(p => p.id === opts?.sourcePaneId &&
              p.focusedBlockId === blockId)?.diagramTrail ?? []), { pageId, blockId, tabId }],
          }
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

  const importPdfPage = useCallback(
    (parentId: string | null, title: string, pdf: PdfMetadata, nav?: NavOptions): string => {
      const id = newPageId();
      const now = Date.now();
      const cleanTitle = title.trim() || pdf.fileName.replace(/\.pdf$/i, '') || 'PDF Document';

      setState((prev) => {
        const siblings = Object.values(prev.pages).filter((p) => p.parentId === parentId);
        const maxOrder = siblings.reduce((m, p) => Math.max(m, p.order), -1);
        const page: PageItem = {
          id,
          title: cleanTitle,
          parentId,
          order: maxOrder + 1,
          blocks: [],
          pdf,
          createdAt: now,
          updatedAt: now,
        };
        recordUndoSnapshot(prev);
        return navigateTo({ ...prev, pages: { ...prev.pages, [id]: page } }, id, nav);
      });
      return id;
    },
    [recordUndoSnapshot]
  );

  const updatePdfMeta = useCallback((pageId: string, patch: Partial<PdfMetadata>) => {
    setState((prev) => {
      const page = prev.pages[pageId];
      if (!page?.pdf) return prev;
      const nextPdf: PdfMetadata = { ...page.pdf, ...patch };
      if (
        nextPdf.fileId === page.pdf.fileId &&
        nextPdf.fileName === page.pdf.fileName &&
        nextPdf.pageCount === page.pdf.pageCount &&
        nextPdf.sizeBytes === page.pdf.sizeBytes &&
        nextPdf.lastPage === page.pdf.lastPage
      ) {
        return prev;
      }
      return {
        ...prev,
        pages: {
          ...prev.pages,
          [pageId]: { ...page, pdf: nextPdf },
        },
      };
    });
  }, []);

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
    setState(migrateWorkspaceColorKey({ ...next, pages: normalizePages(next.pages) }));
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
      workspaceReady,
      toggleExpand,
      setSidebarWidth,
      toggleSidebar,
      createPage,
      renamePage,
      deletePage,
      archivePage,
      restorePage,
      recentPages,
      unopenedPages,
      duplicatePage,
      movePage,
      addBlock,
      addBlockToColumn,
      setToggleTitle,
      wrapInToggle,
      unwrapToggle,
      insertToggle,
      splitBlockIntoColumns,
      unwrapColumnsBlock,
      addColumnToColumnsBlock,
      removeColumnFromColumnsBlock,
      setColumnsRatios,
      moveBlockInColumns,
      updateMarkdownBlock,
      commitMarkdownBlock,
      updateDiagramBlockMeta,
      updateDiagramData,
      updateSketchBlockMeta,
      updateScene,
      updateSketchData,
      activeSketchTabs,
      setActiveSketchTab,
      addSketchTab,
      renameSketchTab,
      deleteSketchTab,
      deleteBlock,
      moveBlock,
      canUndo,
      canRedo,
      undo,
      redo,
      editMode,
      setEditMode,
      toggleEditMode,
      autoZoom,
      setAutoZoom,
      toggleAutoZoom,
      armedCanvasId,
      setArmedCanvasId,
      openPage,
      canGoBack,
      canGoForward,
      goPaneHistory,
      setActivePane,
      togglePaneSticky,
      dropPage,
      setTargetPane,
      setPaneFocusedBlock,
      setPaneWidth,
      setLayoutMode,
      flipLayout,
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
      importPdfPage,
      updatePdfMeta,
      replaceWorkspace,
      resetToSeed,
      getPagePath,
    }),
    [
      state,
      workspaceReady,
      toggleExpand,
      setSidebarWidth,
      toggleSidebar,
      createPage,
      renamePage,
      deletePage,
      archivePage,
      restorePage,
      recentPages,
      unopenedPages,
      duplicatePage,
      movePage,
      addBlock,
      addBlockToColumn,
      setToggleTitle,
      wrapInToggle,
      unwrapToggle,
      insertToggle,
      splitBlockIntoColumns,
      unwrapColumnsBlock,
      addColumnToColumnsBlock,
      removeColumnFromColumnsBlock,
      setColumnsRatios,
      moveBlockInColumns,
      updateMarkdownBlock,
      commitMarkdownBlock,
      updateDiagramBlockMeta,
      updateDiagramData,
      updateSketchBlockMeta,
      updateScene,
      updateSketchData,
      activeSketchTabs,
      setActiveSketchTab,
      addSketchTab,
      renameSketchTab,
      deleteSketchTab,
      deleteBlock,
      moveBlock,
      canUndo,
      canRedo,
      undo,
      redo,
      editMode,
      setEditMode,
      toggleEditMode,
      autoZoom,
      setAutoZoom,
      toggleAutoZoom,
      armedCanvasId,
      setArmedCanvasId,
      openPage,
      canGoBack,
      canGoForward,
      goPaneHistory,
      setActivePane,
      togglePaneSticky,
      dropPage,
      setTargetPane,
      setPaneFocusedBlock,
      setPaneWidth,
      setLayoutMode,
      flipLayout,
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
      importPdfPage,
      updatePdfMeta,
      replaceWorkspace,
      resetToSeed,
      getPagePath,
    ]
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
      {saveFailed && (
        <div className="save-warning" role="alert">
          <strong>Not saving.</strong> Is <code>pnpm dev</code> still running? Keep this tab open: your edits are here and Diaflex keeps trying.
        </div>
      )}
    </WorkspaceContext.Provider>
  );
};

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
