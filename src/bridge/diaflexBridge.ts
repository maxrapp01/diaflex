import { liveSceneView } from '../scene/liveView';
import { components, loadPresets, savePreset, insertPreset } from '../scene/library';
import { patchScene, readScene } from '../scene/scene';
import type { RenderOptions } from '../scene/geometry';
import { inlineSketches } from '../utils/inlineSketches';
import { importLibrary, readLibrary, placeItems, contactSheet, loadLabelFont, saveItem, searchLibrary, shapesToSave } from '../store/library';
import { readOverlay, replaceOverlay } from '../utils/diagramOverlays';
import { overlayImages } from '../utils/overlayImages';
import type { NestSource } from '../notes/nest';
import { useEffect, useRef } from 'react';
import { stripInheritedLegend } from '../grammar/visualGrammar';
import {
  exportPageToMarkdown,
  hydrateParsedSketchBlocks,
  mermaidWarnings,
  splitMarkdownIntoBlocks,
} from '../mermaid/markdown';
import { parseMermaidToDiagram } from '../mermaid/parser';
import { serializeDiagramToMermaid } from '../mermaid/serializer';
import { resolveDrillTargets } from '../store/drilldown';
import { savePdfFile } from '../store/pdfFilesDb';
import { saveSketchFiles } from '../store/sketchFilesDb';
import { useWorkspace, type WorkspaceContextValue } from '../store/workspaceStore';
import type { PageBlock, PageItem, CanvasBlock, SketchData, CanvasTab } from '../types/model';
import { mapDiagrams, MAIN_SKETCH_TAB_ID, findCanvasTab, listCanvasTabs, isCanvas, canvasView } from '../utils/sketchTabs';
import type { LibraryItem } from '@excalidraw/excalidraw/types';
import type { TogglePosition } from '../utils/insertToggle';
import { findBlockById, flattenLeafBlocks, locateBlock, mapLeafBlocks } from '../utils/pageBlocks';
import { resolvePageRef } from '../utils/pageLinks';
import { findInPages, fitOutline, pagePath } from '../utils/findInPages';
import { blocksOnScreen } from '../notes/captureContext';
import { autoLayoutDiagram } from '../mermaid/layout';
import { getOrExtractPdfTexts, renderPdfPageToPngDataUrl } from '../utils/pdfEngine';
import {
  applySketchPatch,
  hydrateSketchInput,
  sketchToCompactDocument,
  type CompactSketchElement,
  type SketchPatchInput,
} from '../utils/sketchCodec';
import { renderDiagramToPngDataUrl } from '../utils/diagramExport';
import { renderSketchToPngDataUrl } from '../utils/sketchExport';
import { getEffectiveScheme } from '../utils/theme';
import { captureLiveViewportPng, type ScreenshotResult } from '../utils/viewportScreenshot';
import {
  getAllSelections,
  getBlockSelection,
  getLastInteractedBlockId,
  getPdfViewState,
} from './liveContext';

export interface DiaflexLiveApi {
  getContext: (brief?: boolean) => unknown;
  listPages: () => unknown;
  getPage: (ref?: string) => unknown;
  exportPageMarkdown: (ref?: string) => string;
  createPage: (opts: {
    title: string;
    parent?: string | null;
    markdown?: string;
    newPane?: boolean;
    reveal?: boolean;
    linkFrom?: NestSource;
  }) => Promise<{ pageId: string; title: string; blockIds: string[] }>;
  openPage: (
    ref: string,
    opts?: { newPane?: boolean; sticky?: boolean; focusedBlockId?: string; tab?: string }
  ) => { pageId: string; title: string };
  closePane: (paneId?: string) => { closedPaneId: string };
  renamePage: (ref: string, title: string) => { pageId: string; title: string };
  movePage: (ref: string, parent: string | null) => { pageId: string; parentId: string | null };
  deletePage: (ref: string) => { deletedPageId: string };
  insertToggle: (
    pageRef: string,
    opts: TogglePosition & { title: string; markdown: string }
  ) => Promise<{ pageId: string; blockId: string; blockIds: string[] }>;
  addMarkdown: (
    pageRef: string,
    opts: { content: string; afterBlockId?: string }
  ) => { pageId: string; blockId: string };
  updateMarkdown: (
    pageRef: string,
    blockId: string,
    content: string,
    /** The content this replaces. A block that changed in between is left alone. */
    was?: string
  ) => { pageId: string; blockId: string };
  splitBlockIntoColumns: (
    pageRef: string,
    blockId: string,
    content?: string
  ) => { pageId: string; columnsBlockId: string; blockId?: string };
  unwrapColumns: (
    pageRef: string,
    columnsBlockId: string
  ) => { pageId: string; unwrappedBlockId: string };
  upsertDiagram: (
    pageRef: string,
    opts: { blockId?: string; title?: string; tab?: string; mermaid: string; afterBlockId?: string }
  ) => { pageId: string; blockId: string; tabId: string; warnings: string[] };
  upsertSketch: (
    pageRef: string,
    opts: {
      blockId?: string;
      title?: string;
      elements?: CompactSketchElement[];
      appState?: { viewBackgroundColor?: string; gridSize?: number | null; gridStep?: number };
      json?: string | unknown;
      mode?: 'replace' | 'patch';
      afterBlockId?: string;
      /** Tab title or id to draw into; created when it does not exist yet (default: main tab) */
      tab?: string;
    }
  ) => Promise<{ pageId: string; blockId: string; tabId: string; elementCount: number; warnings: string[] }>;
  patchSketch: (
    pageRef: string,
    blockId: string,
    patch: SketchPatchInput & { title?: string },
    opts?: { tab?: string }
  ) => Promise<{ pageId: string; blockId: string; tabId: string; elementCount: number; warnings: string[] }>;
  /** Shows a tab of a sketch block to the user */
  setSketchTab: (pageRef: string, blockId: string, tab: string) => { pageId: string; blockId: string; tabId: string };
  renameSketchTab: (
    pageRef: string,
    blockId: string,
    tab: string,
    title: string
  ) => { pageId: string; blockId: string; tabId: string; title: string };
  deleteSketchTab: (pageRef: string, blockId: string, tab: string) => { pageId: string; blockId: string; deletedTabId: string };
  addImageToSketch: (
    pageRef: string,
    blockId: string,
    opts: {
      dataURL: string;
      mimeType?: string;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      id?: string;
      tab?: string;
    }
  ) => Promise<{ pageId: string; blockId: string; elementId: string; fileId: string }>;
  renderBlock: (
    pageRef?: string,
    blockId?: string,
    opts?: { theme?: 'light' | 'dark'; pdfPage?: number; tab?: string; clean?: boolean; inline?: number;
      /** 3D only: steps and views to draw, slider values to try, or the reader's current camera and step. */
      scene?: RenderOptions & { live?: boolean } }
  ) => Promise<{
    pageId: string;
    blockId: string;
    blockType: CanvasBlock['type'] | 'pdf';
    title: string;
    dataURL: string;
    width: number;
    height: number;
    pdfPage?: number;
    pageCount?: number;
    tabId?: string;
  }>;
  openPdf: (opts: {
    dataBase64: string;
    fileName: string;
    title?: string;
    parent?: string | null;
    newPane?: boolean;
  }) => Promise<{ pageId: string; title: string; fileId: string; fileName: string }>;
  getPdfText: (
    pageRef?: string,
    startPage?: number,
    endPage?: number
  ) => Promise<{
    pageId: string;
    title: string;
    fileName: string;
    pageCount: number;
    pages: Array<{ page: number; text: string }>;
  }>;
  renderSketch: (
    pageRef?: string,
    blockId?: string,
    opts?: { theme?: 'light' | 'dark' }
  ) => Promise<{ pageId: string; blockId: string; dataURL: string; width: number; height: number }>;
  captureScreenshot: (opts?: {
    pane?: string;
    scope?: 'window' | 'workspace' | 'pane';
    scale?: number;
  }) => Promise<ScreenshotResult>;
  moveBlock: (pageRef: string, blockId: string, direction: 'up' | 'down') => {
    pageId: string; blockId: string; index: number;
  };
  deleteBlock: (pageRef: string, blockId: string) => { pageId: string; deletedBlockId: string };
  setEditMode: (editing: boolean) => { editMode: boolean };
}

declare global {
  interface Window {
    diaflex?: DiaflexLiveApi;
  }
}

function findPage(ctx: WorkspaceContextValue, ref?: string): PageItem {
  const { pages, panes, activePaneId } = ctx.state;
  if (!ref || !ref.trim()) {
    const activePane = panes.find((p) => p.id === activePaneId) ?? panes[0];
    const anyOpen = panes.find((p) => p.pageId !== null);
    const activePage =
      (activePane?.pageId ? pages[activePane.pageId] : undefined) ??
      (anyOpen?.pageId ? pages[anyOpen.pageId] : undefined) ??
      Object.values(pages)[0];
    if (!activePage) throw new Error('Workspace has no pages.');
    return activePage;
  }
  const trimmed = ref.trim();
  if (pages[trimmed]) return pages[trimmed];
  const resolved = resolvePageRef(pages, trimmed);
  if (resolved) return resolved;
  throw new Error(`No page found matching "${ref}".`);
}

function summarizeBlock(block: PageBlock): Record<string, unknown> {
  if (block.type === 'toggle') return {
    id: block.id, type: block.type, title: block.title, blocks: block.blocks.map(summarizeBlock),
  };
  if (block.type === 'columns') {
    return {
      id: block.id,
      type: 'columns',
      columnCount: block.columns.length,
      ratios: block.ratios,
      columns: block.columns.map((col) => col.map(summarizeBlock)),
    };
  }
  if (block.type === 'markdown') {
    const firstLine = block.content.trim().split('\n')[0] ?? '';
    return {
      id: block.id,
      type: 'markdown',
      preview: firstLine.slice(0, 80),
    };
  }
  if (block.type === 'scene') return {
    id: block.id, type: block.type, title: block.title, objectCount: block.scene.objects.length,
    ...(block.tabs?.length ? { tabs: summarizeCanvasTabs(block) } : {}),
  };
  if (block.type === 'diagram') {
    return {
      id: block.id,
      type: 'diagram',
      title: block.title,
      ...(block.tabs?.length ? { tabs: summarizeCanvasTabs(block) } : {}),
      nodeCount: block.diagram.nodes.length,
      edgeCount: block.diagram.edges.length,
    };
  }
  return {
    id: block.id,
    type: 'sketch',
    title: block.title,
    elementCount: (block.sketch.elements ?? []).filter((e) => !e.isDeleted).length,
    imageCount: block.sketch.fileIds?.length ?? 0,
    ...(block.tabs?.length ? { tabs: summarizeCanvasTabs(block) } : {}),
  };
}

function countSketchElements(sketch: SketchData): number {
  return (sketch.elements ?? []).filter((e) => !e.isDeleted).length;
}

function tabUrl(pageId: string, blockId: string, tabId: string) {
  const url = new URL(location.href);
  url.hash = new URLSearchParams({ canvas: pageId, block: blockId, tab: tabId }).toString();
  return url.href;
}

function activeTabInfo(block: CanvasBlock, activeId?: string) {
  const view = canvasView(block, activeId);
  return { activeTab: view.activeTab.id, activeTabTitle: view.activeTab.title, activeTabType: view.type };
}

function summarizeCanvasTabs(block: CanvasBlock) {
  return listCanvasTabs(block).map((t) => 'diagram' in t
    ? { id: t.id, title: t.title, type: 'diagram', nodeCount: t.diagram.nodes.length }
    : 'scene' in t ? { id: t.id, title: t.title, type: 'scene', objectCount: t.scene.objects.length }
    : { id: t.id, title: t.title, type: 'sketch', elementCount: countSketchElements(t.sketch) });
}

function requireCanvasTab(block: CanvasBlock, ref: string): CanvasTab {
  const tab = findCanvasTab(block, ref);
  if (!tab) {
    const names = listCanvasTabs(block).map((t) => `"${t.title}"`).join(', ');
    throw new Error(`No tab "${ref}" in canvas "${block.title}". Tabs: ${names}.`);
  }
  return tab;
}

/** Computes which blocks inside a pane are currently scrolled into view in the DOM. */
const isTypingIn = (blockId: string) =>
  Boolean(document.activeElement?.closest(`.md-textarea, .md-cell-editor`)?.closest(`[data-block-id="${CSS.escape(blockId)}"]`));

/** Anything else in a Markdown block would break the page for the reader. */
function requireText(content: unknown): asserts content is string {
  if (typeof content !== 'string') throw new Error('Supply the Markdown as "content".');
}

function measureVisibleBlocksInPane(paneId: string): Map<string, number> {
  const out = new Map<string, number>();
  const paneEl = document.querySelector<HTMLElement>(`[data-pane-id="${paneId}"]`);
  if (!paneEl) return out;
  const scrollBody = paneEl.querySelector<HTMLElement>('.pane-body');
  if (!scrollBody) return out;
  const bodyRect = scrollBody.getBoundingClientRect();
  if (bodyRect.height <= 0) return out;

  const wrappers = scrollBody.querySelectorAll<HTMLElement>('[data-block-id]');
  for (const el of wrappers) {
    const id = el.dataset.blockId;
    if (!id) continue;
    const r = el.getBoundingClientRect();
    const overlap = Math.max(0, Math.min(r.bottom, bodyRect.bottom) - Math.max(r.top, bodyRect.top));
    if (overlap > 0 && r.height > 0) {
      const ratio = Math.min(1, Math.round((overlap / Math.min(r.height, bodyRect.height)) * 100) / 100);
      out.set(id, ratio);
    }
  }
  return out;
}

function serializeBlockFull(c: WorkspaceContextValue, block: PageBlock, activeOnly = false, brief = false): Record<string, unknown> {
  if (block.type === 'toggle') return {
    id: block.id, type: block.type, title: block.title,
    blocks: block.blocks.map(inner => serializeBlockFull(c, inner, activeOnly, brief)),
  };
  if (block.type === 'columns') {
    return {
      id: block.id,
      type: 'columns' as const,
      ratios: block.ratios,
      columns: block.columns.map((col) => col.map((inner) => serializeBlockFull(c, inner))),
    };
  }
  if (block.type === 'markdown') {
    return brief ? summarizeBlock(block) : { id: block.id, type: 'markdown' as const, content: block.content };
  }
  const view = canvasView(block, c.activeSketchTabs[block.id]);
  const source = (tab: CanvasTab) => 'scene' in tab ? { type: 'scene', scene: tab.scene } : 'diagram' in tab ? {
    type: 'diagram',
    mermaid: serializeDiagramToMermaid(tab.diagram, {
      includeStyles: true, includePositions: true, colorKey: c.state.colorKey,
    }),
  } : {
    type: 'sketch',
    elementCount: countSketchElements(tab.sketch),
    fileIds: tab.sketch.fileIds ?? [],
    compact: sketchToCompactDocument(tab.sketch),
  };
  if (!block.tabs?.length && !activeOnly) return { id: block.id, title: block.title, ...source(view.activeTab) };
  return {
    id: block.id, title: block.title,
    activeTab: view.activeTab.id, activeTabTitle: view.activeTab.title, activeTabType: view.type,
    ...(activeOnly ? {
      ...(brief ? { type: view.type } : source(view.activeTab)),
      mainType: block.type,
      tabs: summarizeCanvasTabs(block),
      tabActions: {
        add: 'addTab', types: ['sketch', 'diagram', 'scene'], select: 'setTab', read: 'getTab', list: 'listTabs',
      },
    } : {
      type: block.type,
      tabs: view.allTabs.map((t) => ({ id: t.id, title: t.title, ...source(t) })),
    }),
  };
}

/**
 * Mounts `window.diaflex` (always available) and connects to the Vite dev-server SSE bridge
 * (`/__diaflex/events`) in development so CLI / AI agents can read and update Markdown,
 * Mermaid diagrams, and Excalidraw sketches live in place.
 */
export function useDiaflexLiveBridge(): void {
  const ctx = useWorkspace();
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;

  useEffect(() => {
    // Do not accept agent edits against the starter pages while disk storage is loading.
    if (!ctx.workspaceReady) return;
    const resolvePrimaryTarget = (
      c: WorkspaceContextValue
    ): { page: PageItem; block: PageBlock } | null => {
      const findByBlockId = (pageId: string | null, blockId: string) => {
        if (!pageId) return null;
        const pg = c.state.pages[pageId];
        const blk = pg ? findBlockById(pg.blocks, blockId) : undefined;
        return pg && blk ? { page: pg, block: blk } : null;
      };

      // 1. Open lightbox takes top priority
      if (c.lightboxTarget) {
        const hit = findByBlockId(c.lightboxTarget.pageId, c.lightboxTarget.blockId);
        if (hit) return hit;
      }

      const activePane = c.state.panes.find((p) => p.id === c.state.activePaneId) ?? c.state.panes[0];
      const activePage = activePane?.pageId ? c.state.pages[activePane.pageId] : undefined;

      // 2. Focused block in active pane
      if (activePane?.focusedBlockId && activePage) {
        const hit = findByBlockId(activePage.id, activePane.focusedBlockId);
        if (hit) return hit;
      }

      // 3. Armed click-to-zoom canvas in any open pane
      if (c.armedCanvasId) {
        for (const pane of c.state.panes) {
          const hit = findByBlockId(pane.pageId, c.armedCanvasId);
          if (hit) return hit;
        }
      }

      // 4. Block with an active selection in any open pane
      const allSels = getAllSelections();
      for (const blockId of Object.keys(allSels)) {
        for (const pane of c.state.panes) {
          const hit = findByBlockId(pane.pageId, blockId);
          if (hit) return hit;
        }
      }

      // 5. Most visible leaf block in the active pane (preferring diagram/sketch if tied)
      if (activePane && activePage) {
        const vis = measureVisibleBlocksInPane(activePane.id);
        const leaves = flattenLeafBlocks(activePage.blocks);
        let best: { block: PageBlock; score: number } | null = null;
        for (const b of leaves) {
          const v = vis.get(b.id) ?? 0;
          if (v <= 0) continue;
          const bonus = b.type === 'markdown' ? 0 : 0.05;
          if (!best || v + bonus > best.score) {
            best = { block: b, score: v + bonus };
          }
        }
        if (best) return { page: activePage, block: best.block };
        // A page containing only collapsed prompts has no visible leaves.
        for (const id of vis.keys()) {
          const block = findBlockById(activePage.blocks, id);
          if (block?.type === 'toggle') return { page: activePage, block };
        }
        if (leaves[0]) return { page: activePage, block: leaves[0] };
      }
      return null;
    };

    const api: DiaflexLiveApi = {
      getContext(brief = false) {
        const c = ctxRef.current;
        const activePane = c.state.panes.find((p) => p.id === c.state.activePaneId) ?? c.state.panes[0];
        const activePage = activePane?.pageId ? c.state.pages[activePane.pageId] : undefined;
        const primary = resolvePrimaryTarget(c);

        const openPanes = c.state.panes.map((pane) => {
          if (pane.pageId === null) {
            return {
              paneId: pane.id,
              isActive: pane.id === c.state.activePaneId,
              empty: true as const,
              ...(c.state.targetPaneId === pane.id ? { target: true } : {}),
            };
          }
          const pg = c.state.pages[pane.pageId];
          if (pg?.pdf) {
            const pdfView = getPdfViewState(pg.id);
            return {
              paneId: pane.id,
              isActive: pane.id === c.state.activePaneId,
              sticky: pane.sticky,
              pageId: pane.pageId,
              pageTitle: pg.title,
              kind: 'pdf' as const,
              pdf: {
                fileName: pg.pdf.fileName,
                currentPage: pdfView?.currentPage ?? pg.pdf.lastPage ?? 1,
                visiblePages: pdfView?.visiblePages ?? [pg.pdf.lastPage ?? 1],
                pageCount: pdfView?.pageCount ?? pg.pdf.pageCount ?? 0,
                selectedText: pdfView?.selectedText,
                currentPageText: brief ? undefined : pdfView?.currentPageText,
              },
              focusedBlockId: null,
              visibleBlocks: [],
            };
          }

          const vis = measureVisibleBlocksInPane(pane.id);
          const el = document.querySelector<HTMLElement>(`.app-shell [data-pane-id="${CSS.escape(pane.id)}"]`);
          const seen = new Map(el && pg ? blocksOnScreen(el, pg).map(hit => [hit.blockId, hit]) : []);
          const visibleBlocks = flattenLeafBlocks(pg?.blocks ?? [])
            .filter((b) => (pane.focusedBlockId ? b.id === pane.focusedBlockId : (vis.get(b.id) ?? 0) > 0))
            .map((b) => ({
              ...summarizeBlock(b),
              ...(isCanvas(b) ? activeTabInfo(b, c.activeSketchTabs[b.id]) : {}),
              // The part being read, which on a long page is not the block's first line.
              ...(seen.get(b.id)?.text ? { section: seen.get(b.id)!.title, text: seen.get(b.id)!.text } : {}),
              visibility: pane.focusedBlockId === b.id ? 1 : vis.get(b.id) ?? 0,
              selection: getBlockSelection(b.id),
              liveScene: liveSceneView(b.id, pane.id),
            }));

          return {
            paneId: pane.id,
            isActive: pane.id === c.state.activePaneId,
            sticky: pane.sticky,
            pageId: pane.pageId,
            pageTitle: pg?.title ?? '',
            ...(pg?.parentId ? { path: pagePath(c.state.pages, pg.id).join(' › '), parentId: pg.parentId } : {}),
            kind: 'page' as const,
            focusedBlockId: pane.focusedBlockId ?? null,
            visibleBlocks,
            ...([...seen.values()].some(hit => hit.blockType === 'toggle')
              ? { closedToggles: [...seen.values()].filter(hit => hit.blockType === 'toggle').map(hit => ({ id: hit.blockId, title: hit.title })) }
              : {}),
          };
        });

        return {
          theme: getEffectiveScheme(),
          editMode: c.editMode,
          autoZoom: c.autoZoom,
          activePaneId: c.state.activePaneId,
          activePage: activePage ? { id: activePage.id, title: activePage.title } : null,
          lightbox: c.lightboxTarget,
          armedBlockId: c.armedCanvasId,
          lastInteractedBlockId: getLastInteractedBlockId(),
          primaryBlock: primary
            ? {
                pageId: primary.page.id,
                pageTitle: primary.page.title,
                selection: getBlockSelection(primary.block.id),
                liveScene: liveSceneView(primary.block.id, activePane?.id, Boolean(c.lightboxTarget)),
                ...serializeBlockFull(c, primary.block, true, brief),
              }
            : null,
          openPanes,
        };
      },

      listPages() {
        const c = ctxRef.current;
        const activePane = c.state.panes.find((p) => p.id === c.state.activePaneId) ?? c.state.panes[0];
        return {
          editMode: c.editMode,
          activePaneId: c.state.activePaneId,
          activePageId: activePane?.pageId ?? null,
          openPanes: c.state.panes.map((p) => ({
            paneId: p.id,
            pageId: p.pageId,
            pageTitle: p.pageId ? c.state.pages[p.pageId]?.title ?? '' : '',
            ...(p.pageId === null ? { empty: true } : {}),
            focusedBlockId: p.focusedBlockId ?? null,
            sticky: p.sticky,
          })),
          pages: Object.values(c.state.pages)
            .sort((a, b) => a.order - b.order)
            .map((p) => ({
              id: p.id,
              title: p.title,
              parentId: p.parentId,
              kind: p.pdf ? 'pdf' : 'page',
              ...(p.pdf ? { pdf: p.pdf } : {}),
              blocks: p.blocks.map(summarizeBlock),
            })),
        };
      },

      getPage(ref?: string) {
        const c = ctxRef.current;
        const page = findPage(c, ref);
        if (page.pdf) {
          const pdfView = getPdfViewState(page.id);
          return {
            id: page.id,
            title: page.title,
            parentId: page.parentId,
            kind: 'pdf',
            pdf: {
              ...page.pdf,
              currentPage: pdfView?.currentPage ?? page.pdf.lastPage ?? 1,
              visiblePages: pdfView?.visiblePages ?? [page.pdf.lastPage ?? 1],
              selectedText: pdfView?.selectedText,
              currentPageText: pdfView?.currentPageText,
            },
            blocks: [],
          };
        }
        return {
          id: page.id,
          title: page.title,
          parentId: page.parentId,
          kind: 'page',
          blocks: page.blocks.map((b) => serializeBlockFull(c, b)),
        };
      },

      exportPageMarkdown(ref?: string) {
        const c = ctxRef.current;
        const page = findPage(c, ref);
        return exportPageToMarkdown(page, c.state.pages, {
          includeLayoutComments: true,
          includeStyles: true,
          colorKey: c.state.colorKey,
        });
      },

      async createPage(opts) {
        const c = ctxRef.current;
        const parentId =
          opts.parent === null || opts.parent === undefined || opts.parent === ''
            ? null
            : findPage(c, opts.parent).id;

        // Always pass blocks so an AI-created page never opens its first block in the editor
        let blocks: PageBlock[] = [{ id: `blk-${crypto.randomUUID().slice(0, 8)}`, type: 'markdown', content: '' }];
        if (typeof opts.markdown === 'string') {
          const rawBlocks = splitMarkdownIntoBlocks(opts.markdown);
          blocks = await hydrateParsedSketchBlocks(
            rawBlocks.length > 0 ? rawBlocks : [{ id: `blk-${crypto.randomUUID().slice(0, 8)}`, type: 'markdown', content: '' }]
          );
        }

        if (opts.linkFrom) {
          const parent = parentId && ctxRef.current.state.pages[parentId];
          const source = parent && findBlockById(parent.blocks, opts.linkFrom.blockId);
          if (!parent || parent.pdf || !source || source.type === 'columns') throw new Error('The captured block is unavailable.');
          if (!opts.title?.trim() || /[\n\r[\]|]/.test(opts.title)) throw new Error('Choose a plain child page title.');
          if (Object.values(ctxRef.current.state.pages).some((p) =>
            p.parentId === parentId && p.title.trim().toLowerCase() === opts.title.trim().toLowerCase()
          )) throw new Error('A child already has this title. Check the existing page before adding another.');
        }
        const pageId = c.createPage(parentId, opts.title || 'Untitled Page', blocks, {
          newPane: opts.newPane,
          background: !opts.newPane && !opts.reveal,
        }, opts.linkFrom);
        return {
          pageId,
          title: opts.title || 'Untitled Page',
          blockIds: (blocks ?? []).map((b) => b.id),
        };
      },

      openPage(ref, opts) {
        const c = ctxRef.current;
        const page = findPage(c, ref);
        if (opts?.tab) {
          const block = opts.focusedBlockId && findBlockById(page.blocks, opts.focusedBlockId);
          if (!block || !isCanvas(block)) throw new Error('Pass focusedBlockId to open a specific tab.');
          c.setActiveSketchTab(block.id, requireCanvasTab(block, opts.tab).id);
        }
        c.openPage(page.id, {
          newPane: opts?.newPane,
          sticky: opts?.sticky,
          focusedBlockId: opts?.focusedBlockId,
        });
        return { pageId: page.id, title: page.title };
      },

      closePane(paneId) {
        const c = ctxRef.current;
        const targetId = paneId || c.state.activePaneId;
        c.closePane(targetId);
        return { closedPaneId: targetId };
      },

      renamePage(ref, title) {
        const c = ctxRef.current;
        const page = findPage(c, ref);
        c.renamePage(page.id, title);
        return { pageId: page.id, title };
      },

      movePage(ref, parent) {
        const c = ctxRef.current;
        const page = findPage(c, ref);
        const parentId = parent ? findPage(c, parent).id : null;
        c.movePage(page.id, parentId);
        return { pageId: page.id, parentId };
      },

      deletePage(ref) {
        // An empty ref means the active page elsewhere. Never guess what to delete.
        if (!ref?.trim()) throw new Error('Supply ref with the page ID or title to delete.');
        const c = ctxRef.current;
        const page = findPage(c, ref);
        c.deletePage(page.id);
        return { deletedPageId: page.id };
      },

      async insertToggle(pageRef, opts) {
        const page = findPage(ctxRef.current, pageRef);
        if (page.pdf) throw new Error('Choose a page with editable blocks.');
        const title = opts.title?.trim();
        if (!title || /[\r\n]/.test(title)) throw new Error('Give the toggle a one-line title.');
        if (!opts.markdown?.trim()) throw new Error('Supply Markdown for the toggle body.');
        const body = await hydrateParsedSketchBlocks(splitMarkdownIntoBlocks(opts.markdown));
        const c = ctxRef.current;
        const blocks = mapLeafBlocks(body, block => mapDiagrams(block, diagram =>
          resolveDrillTargets({ ...diagram, legend: stripInheritedLegend(diagram.legend, c.state.colorKey) },
            c.state.pages, page.id).diagram));
        const blockId = 'blk-' + crypto.randomUUID().slice(0, 8);
        c.insertToggle(page.id, { id: blockId, type: 'toggle', title, blocks }, opts);
        return { pageId: page.id, blockId, blockIds: blocks.map(b => b.id) };
      },

      addMarkdown(pageRef, opts) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        requireText(opts?.content);
        // AI-added text renders right away instead of opening in the editor
        const blockId = c.addBlock(page.id, 'markdown', opts.afterBlockId, { autoEdit: false });
        c.updateMarkdownBlock(page.id, blockId, opts.content);
        return { pageId: page.id, blockId };
      },

      updateMarkdown(pageRef, blockId, content, was) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        const found = findBlockById(page.blocks, blockId);
        if (!found || found.type !== 'markdown') {
          throw new Error(`No markdown block "${blockId}" on page "${page.title}".`);
        }
        requireText(content);
        // Never replace words the reader typed after the agent last read the block.
        if (was !== undefined ? found.content !== was : isTypingIn(blockId)) {
          throw new Error(was !== undefined ? 'The block changed since it was read. Run the command again.'
            : 'The reader is typing in this block. Change just your part with pnpm diaflex edit, which keeps their words.');
        }
        c.updateMarkdownBlock(page.id, blockId, content);
        return { pageId: page.id, blockId };
      },

      splitBlockIntoColumns(pageRef, blockId, content) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        const target = locateBlock(page.blocks, blockId);
        if (!target || target.block.type === 'columns' || target.inColumn)
          throw new Error('Choose a block outside a column.');
        return { pageId: page.id, ...c.splitBlockIntoColumns(page.id, blockId, { content }) };
      },

      unwrapColumns(pageRef, columnsBlockId) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        c.unwrapColumnsBlock(page.id, columnsBlockId);
        return { pageId: page.id, unwrappedBlockId: columnsBlockId };
      },

      upsertDiagram(pageRef, opts) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        let targetId = opts.blockId;
        const rawExisting = targetId ? findBlockById(page.blocks, targetId) : undefined;
        if (targetId && !isCanvas(rawExisting)) throw new Error('Expected a canvas blockId.');
        if (!targetId && opts.tab) throw new Error('Supply blockId when targeting a tab. Use title for a new block.');
        const tab = isCanvas(rawExisting) ? findCanvasTab(rawExisting, opts.tab?.trim() || MAIN_SKETCH_TAB_ID) : undefined;
        if (tab && !('diagram' in tab)) throw new Error('Choose a diagram tab or a new tab title.');
        if (typeof opts.mermaid !== 'string' || !opts.mermaid.trim()) throw new Error('Supply mermaid with the full diagram source.');
        const parsed = parseMermaidToDiagram(opts.mermaid, tab?.diagram);
        // Positions made for one direction do not fit another. The editor's direction switch does the same.
        const turned = tab?.diagram && !parsed.diagram.sequence && parsed.diagram.direction !== tab.diagram.direction &&
          !/^\s*%%\s*@(pos|sg)\s/m.test(opts.mermaid);
        const placed = turned ? autoLayoutDiagram(parsed.diagram) : parsed.diagram;
        const own = {
          ...placed,
          legend: stripInheritedLegend(placed.legend, c.state.colorKey),
        };
        const { diagram: resolved, unresolved } = resolveDrillTargets(own, c.state.pages, page.id);

        targetId ??= c.addBlock(page.id, 'diagram', opts.afterBlockId, { autoEdit: false });
        const tabId = opts.tab?.trim() && !tab
          ? c.addSketchTab(page.id, targetId, { title: opts.tab, diagram: resolved, background: true })
          : tab?.id ?? MAIN_SKETCH_TAB_ID;
        if (tab || !opts.tab?.trim()) c.updateDiagramData(page.id, targetId, () => resolved, true, tabId);
        if (opts.title !== undefined && tabId === MAIN_SKETCH_TAB_ID) c.updateDiagramBlockMeta(page.id, targetId, { title: opts.title });
        return {
          pageId: page.id,
          blockId: targetId,
          tabId,
          warnings: [
            ...parsed.warnings,
            ...unresolved.map((u) => `@drill: no page called "${u}"`),
          ],
        };
      },

      async upsertSketch(pageRef, opts) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        let targetId = opts.blockId;
        const rawExisting = targetId ? findBlockById(page.blocks, targetId) : undefined;
        if (targetId && !isCanvas(rawExisting)) throw new Error('Expected a canvas blockId.');
        if (!targetId && opts.tab) throw new Error('Supply blockId when targeting a tab. Use title for a new block.');
        const tab = isCanvas(rawExisting) ? findCanvasTab(rawExisting, opts.tab?.trim() || MAIN_SKETCH_TAB_ID) : undefined;
        if (tab && !('sketch' in tab)) throw new Error('Choose a sketch tab or a new tab title.');
        const existingSketch = tab?.sketch ?? { elements: [] };
        const rawPayload =
          opts.json !== undefined
            ? opts.json
            : {
                elements: opts.elements ?? [],
                ...(opts.appState ? { appState: opts.appState } : {}),
              };

        const hydrated = await hydrateSketchInput(rawPayload, existingSketch);

        targetId ??= c.addBlock(page.id, 'sketch', opts.afterBlockId, { autoEdit: false });
        const tabId = opts.tab?.trim() && !tab
          ? c.addSketchTab(page.id, targetId, { title: opts.tab, sketch: hydrated.sketch, background: true })
          : tab?.id ?? MAIN_SKETCH_TAB_ID;
        if (opts.title !== undefined && tabId === MAIN_SKETCH_TAB_ID) c.updateSketchBlockMeta(page.id, targetId, { title: opts.title });
        if (tab || !opts.tab?.trim()) c.updateSketchData(page.id, targetId, hydrated.sketch, true, tabId);

        return {
          pageId: page.id,
          blockId: targetId,
          tabId,
          elementCount: hydrated.sketch.elements.length,
          warnings: hydrated.warnings,
        };
      },

      async patchSketch(pageRef, blockId, patch, opts) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        const block = findBlockById(page.blocks, blockId);
        if (!isCanvas(block)) {
          throw new Error(`No canvas block "${blockId}" on page "${page.title}".`);
        }

        const { title, ...sketchPatch } = patch;
        delete (sketchPatch as { tab?: unknown }).tab;
        const tab = findCanvasTab(block, opts?.tab?.trim() || MAIN_SKETCH_TAB_ID);
        if (tab && !('sketch' in tab)) throw new Error('Cannot patch a diagram as a sketch. Supply a sketch tab title or id.');
        const res = await applySketchPatch(tab?.sketch ?? { elements: [] }, sketchPatch);
        const tabId = tab ? tab.id : c.addSketchTab(page.id, blockId, { title: opts?.tab, sketch: res.sketch, background: true });
        if (title !== undefined && tabId === MAIN_SKETCH_TAB_ID) c.updateSketchBlockMeta(page.id, blockId, { title });
        if (tab) c.updateSketchData(page.id, blockId, res.sketch, true, tabId);
        return {
          pageId: page.id,
          blockId,
          tabId,
          elementCount: res.sketch.elements.length,
          warnings: res.warnings,
        };
      },

      setSketchTab(pageRef, blockId, tab) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        const block = findBlockById(page.blocks, blockId);
        if (!isCanvas(block)) {
          throw new Error(`No canvas block "${blockId}" on page "${page.title}".`);
        }
        const found = requireCanvasTab(block, tab);
        c.setActiveSketchTab(blockId, found.id);
        return { pageId: page.id, blockId, tabId: found.id };
      },

      renameSketchTab(pageRef, blockId, tab, title) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        const block = findBlockById(page.blocks, blockId);
        if (!isCanvas(block)) {
          throw new Error(`No canvas block "${blockId}" on page "${page.title}".`);
        }
        const found = requireCanvasTab(block, tab);
        c.renameSketchTab(page.id, blockId, found.id, title);
        return { pageId: page.id, blockId, tabId: found.id, title: title.trim() };
      },

      deleteSketchTab(pageRef, blockId, tab) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        const block = findBlockById(page.blocks, blockId);
        if (!isCanvas(block)) {
          throw new Error(`No canvas block "${blockId}" on page "${page.title}".`);
        }
        const found = requireCanvasTab(block, tab);
        if (found.id === MAIN_SKETCH_TAB_ID && !block.tabs?.length) {
          throw new Error('A canvas must keep at least one tab.');
        }
        c.deleteSketchTab(page.id, blockId, found.id);
        return { pageId: page.id, blockId, deletedTabId: found.id };
      },

      async addImageToSketch(pageRef, blockId, opts) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        const block = findBlockById(page.blocks, blockId);
        if (!isCanvas(block)) {
          throw new Error(`No canvas block "${blockId}" on page "${page.title}".`);
        }

        const imageTab = requireCanvasTab(block, opts.tab ?? MAIN_SKETCH_TAB_ID);
        if (!('sketch' in imageTab)) throw new Error('Select a sketch tab for the image.');
        const mimeMatch = opts.dataURL.match(/^data:([^;]+);/);
        const mimeType = opts.mimeType ?? mimeMatch?.[1] ?? 'image/png';
        const fileId = `img_${crypto.randomUUID().slice(0, 10)}`;
        const elementId = opts.id ?? `el_${crypto.randomUUID().slice(0, 8)}`;

        await saveSketchFiles({
          [fileId]: {
            id: fileId,
            mimeType,
            dataURL: opts.dataURL,
            created: Date.now(),
          },
        });

        const res = await applySketchPatch(imageTab.sketch, {
          add: [
            {
              id: elementId,
              type: 'image',
              fileId,
              x: opts.x ?? 80,
              y: opts.y ?? 80,
              width: opts.width ?? 360,
              height: opts.height ?? 240,
            },
          ],
        });
        c.updateSketchData(page.id, blockId, res.sketch, true, imageTab.id);
        return { pageId: page.id, blockId, elementId, fileId };
      },

      async renderBlock(pageRef, blockId, opts) {
        const c = ctxRef.current;
        const theme = opts?.theme ?? getEffectiveScheme();

        let targetPage: PageItem | undefined;
        let targetBlock: PageBlock | undefined;

        if (!pageRef && !blockId) {
          const primary = resolvePrimaryTarget(c);
          if (primary && isCanvas(primary.block)) {
            targetPage = primary.page;
            targetBlock = primary.block;
          }
        }

        if (!targetPage) {
          targetPage = findPage(c, pageRef);
        }

        // If the target page is a PDF page, render its active (or requested) page as PNG!
        if (targetPage.pdf) {
          const pdfView = getPdfViewState(targetPage.id);
          const targetPdfPage =
            opts?.pdfPage ?? pdfView?.currentPage ?? targetPage.pdf.lastPage ?? 1;
          const rendered = await renderPdfPageToPngDataUrl(targetPage.pdf.fileId, targetPdfPage);
          if (!rendered) {
            throw new Error(`PDF "${targetPage.title}" binary was not found in IndexedDB.`);
          }
          return {
            pageId: targetPage.id,
            blockId: `pdf-page-${rendered.pageNumber}`,
            blockType: 'pdf',
            title: `${targetPage.title} (p.${rendered.pageNumber}/${rendered.pageCount})`,
            dataURL: rendered.dataURL,
            width: rendered.width,
            height: rendered.height,
            pdfPage: rendered.pageNumber,
            pageCount: rendered.pageCount,
          };
        }

        if (!targetBlock) {
          const found = blockId
            ? findBlockById(targetPage.blocks, blockId)
            : flattenLeafBlocks(targetPage.blocks).find(isCanvas);
          if (opts?.inline !== undefined) {
            const scene = found?.type === 'markdown' && inlineSketches(found.content)[opts.inline - 1];
            if (!scene || !found) throw new Error('Choose a Markdown block and inline sketch number, starting at 1.');
            const { sketch } = await hydrateSketchInput(scene.json);
            const rendered = await renderSketchToPngDataUrl(sketch, theme);
            if (!rendered) throw new Error('Inline sketch is empty.');
            return { pageId: targetPage.id, blockId: found.id, blockType: 'sketch', title: 'Inline sketch', ...rendered };
          }
          targetBlock = isCanvas(found) ? found : undefined;
        }

        if (!isCanvas(targetBlock)) {
          throw new Error(
            blockId
              ? `No canvas block "${blockId}" on page "${targetPage.title}".`
              : `No canvas block found on page "${targetPage.title}".`
          );
        }

        const tab = opts?.tab
          ? requireCanvasTab(targetBlock, opts.tab)
          : canvasView(targetBlock, c.activeSketchTabs[targetBlock.id]).activeTab;
        if ('scene' in tab) {
          const { renderScene } = await import('../scene/geometry');
          const { live, ...how } = opts?.scene ?? {};
          if (live) {
            const view = liveSceneView(targetBlock.id) ?? liveSceneView(targetBlock.id, undefined, true);
            if (view?.tabId !== tab.id || !view.camera) throw new Error('Open this 3D tab in a pane to render the live view.');
            how.camera = view.camera;
            how.frames ??= [view.frame];
          }
          return { pageId: targetPage.id, blockId: targetBlock.id, tabId: tab.id, blockType: 'scene',
            title: tab.title, ...renderScene(tab.scene, theme, c.state.pages, how) };
        }
        if ('sketch' in tab) {
          const rendered = await renderSketchToPngDataUrl(tab.sketch, theme, { padding: 24 });
          if (!rendered) {
            throw new Error(`Sketch "${targetBlock.title}" (tab "${tab.title}") is empty and cannot be rendered.`);
          }
          return {
            pageId: targetPage.id,
            blockId: targetBlock.id,
            tabId: tab.id,
            blockType: 'sketch',
            title: targetBlock.tabs?.length ? `${targetBlock.title} / ${tab.title}` : targetBlock.title,
            dataURL: rendered.dataURL,
            width: rendered.width,
            height: rendered.height,
          };
        }

        const rendered = await renderDiagramToPngDataUrl(
          opts?.clean ? { ...tab.diagram, overlays: undefined } : tab.diagram,
          theme,
          c.state.colorKey,
          c.state.pages
        );
        if (!rendered) {
          throw new Error(`Diagram "${targetBlock.title}" is empty and cannot be rendered.`);
        }
        return {
          pageId: targetPage.id,
          blockId: targetBlock.id,
          blockType: 'diagram',
          tabId: tab.id,
          title: targetBlock.tabs?.length ? `${targetBlock.title} / ${tab.title}` : targetBlock.title,
          dataURL: rendered.dataURL,
          width: rendered.width,
          height: rendered.height,
        };
      },

      async openPdf(opts) {
        const c = ctxRef.current;
        const parentId =
          opts.parent === null || opts.parent === undefined || opts.parent === ''
            ? null
            : findPage(c, opts.parent).id;
        const raw = atob(opts.dataBase64);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        const fileId = `pdf-${crypto.randomUUID().slice(0, 10)}`;
        const fileName = opts.fileName || 'document.pdf';
        await savePdfFile({
          id: fileId,
          fileName,
          data: bytes.buffer,
          sizeBytes: bytes.byteLength,
          createdAt: Date.now(),
        });
        const title =
          opts.title?.trim() || fileName.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim() || 'PDF Document';
        const pageId = c.importPdfPage(
          parentId,
          title,
          { fileId, fileName, sizeBytes: bytes.byteLength, lastPage: 1 },
          opts.newPane ? { newPane: true } : undefined
        );
        return { pageId, title, fileId, fileName };
      },

      async getPdfText(pageRef, startPage, endPage) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        if (!page.pdf) {
          throw new Error(`Page "${page.title}" is not a PDF page.`);
        }
        const extracted = await getOrExtractPdfTexts(page.pdf.fileId);
        if (!extracted) {
          throw new Error(`PDF "${page.title}" binary was not found in IndexedDB.`);
        }
        const pdfView = getPdfViewState(page.id);
        const cur = pdfView?.currentPage ?? page.pdf.lastPage ?? 1;
        const from = Math.max(1, Math.min(extracted.pageCount, startPage ?? cur));
        const to = Math.max(from, Math.min(extracted.pageCount, endPage ?? Math.min(extracted.pageCount, from + 4)));
        const pages: Array<{ page: number; text: string }> = [];
        for (let p = from; p <= to; p++) {
          pages.push({ page: p, text: extracted.pageTexts[p - 1] ?? '' });
        }
        return {
          pageId: page.id,
          title: page.title,
          fileName: page.pdf.fileName,
          pageCount: extracted.pageCount,
          pages,
        };
      },

      async renderSketch(pageRef, blockId, opts) {
        const res = await api.renderBlock(pageRef, blockId, opts);
        return {
          pageId: res.pageId,
          blockId: res.blockId,
          dataURL: res.dataURL,
          width: res.width,
          height: res.height,
        };
      },

      async captureScreenshot(opts) {
        const c = ctxRef.current;
        let paneId: string | undefined;
        if (opts?.pane === 'active') {
          paneId = c.state.activePaneId;
        } else if (typeof opts?.pane === 'string' && opts.pane.trim()) {
          const matched = c.state.panes.find(
            (p) =>
              p.id === opts.pane ||
              p.pageId === opts.pane ||
              (p.pageId !== null && c.state.pages[p.pageId]?.title.toLowerCase() === opts.pane!.toLowerCase())
          );
          paneId = matched?.id ?? opts.pane;
        }
        return captureLiveViewportPng({
          scope: paneId ? 'pane' : opts?.scope ?? 'window',
          paneId,
          scale: opts?.scale,
        });
      },

      moveBlock(pageRef, blockId, direction) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        if (direction !== 'up' && direction !== 'down') throw new Error('Use direction "up" or "down".');
        const target = locateBlock(page.blocks, blockId);
        if (!target) throw new Error('Expected a block on this page.');
        const index = target.siblings.indexOf(target.block);
        const next = index + (direction === 'up' ? -1 : 1);
        if (next < 0 || next >= target.siblings.length) return { pageId: page.id, blockId, index };
        c.moveBlock(page.id, blockId, direction);
        return { pageId: page.id, blockId, index: next };
      },

      deleteBlock(pageRef, blockId) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        c.deleteBlock(page.id, blockId);
        return { pageId: page.id, deletedBlockId: blockId };
      },

      setEditMode(editing: boolean) {
        ctxRef.current.setEditMode(Boolean(editing));
        return { editMode: Boolean(editing) };
      },
    };

    window.diaflex = api;

    // In dev mode, connect to Vite's local AI bridge SSE endpoint so terminal AI agents
    // can inspect & update pages/diagrams/sketches live in place.
    let es: EventSource | null = null;
    let stopActiveReports: (() => void) | null = null;
    if (import.meta.env.DEV && typeof EventSource !== 'undefined') {
      // Each tab has an id and reports when the user uses it, so agent commands reach the
      // tab the user is actually looking at when several Diaflex tabs are open.
      const tabId = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      es = new EventSource(`/__diaflex/events?tab=${tabId}`);
      let lastReport = 0;
      const reportActive = () => {
        if (document.visibilityState !== 'visible') return;
        const now = Date.now();
        if (now - lastReport < 1500) return;
        lastReport = now;
        void fetch('/__diaflex/tab-active', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tab: tabId }),
        }).catch(() => undefined);
      };
      window.addEventListener('focus', reportActive);
      window.addEventListener('pointerdown', reportActive, true);
      window.addEventListener('keydown', reportActive, true);
      document.addEventListener('visibilitychange', reportActive);
      // Tells the toolbar whether agents follow this tab ('here'), another tab ('other') or nothing ('offline')
      const setLink = (status: 'here' | 'other' | 'offline') => {
        (window as Window & { __diaflexAiLink?: string }).__diaflexAiLink = status;
        window.dispatchEvent(new CustomEvent('diaflex:ai-link', { detail: { status } }));
      };
      es.addEventListener('ai-target', (ev: MessageEvent) => {
        try {
          const { tab } = JSON.parse(ev.data) as { tab?: string | null };
          setLink(tab === tabId ? 'here' : 'other');
        } catch {
          // ignore malformed events
        }
      });
      es.onerror = () => setLink('offline');
      es.addEventListener('connected', () => {
        lastReport = 0;
        if (document.hasFocus()) reportActive();
      });
      stopActiveReports = () => {
        window.removeEventListener('focus', reportActive);
        window.removeEventListener('pointerdown', reportActive, true);
        window.removeEventListener('keydown', reportActive, true);
        document.removeEventListener('visibilitychange', reportActive);
      };
      es.addEventListener('workspace-updated', (ev: MessageEvent) => {
        try {
          const detail = JSON.parse(ev.data) as { clientId?: string; updatedAt?: number };
          window.dispatchEvent(new CustomEvent('diaflex:server-workspace-updated', { detail }));
        } catch {
          // ignore malformed events
        }
      });
      es.addEventListener('notes-updated', () => {
        window.dispatchEvent(new CustomEvent('diaflex:notes-updated'));
      });
      es.addEventListener('command', async (ev: MessageEvent) => {
        let requestId = '';
        try {
          const msg = JSON.parse(ev.data) as {
            requestId: string;
            action: string;
            args?: Record<string, unknown>;
          };
          requestId = msg.requestId;
          const args = msg.args ?? {};
          window.dispatchEvent(new CustomEvent('diaflex:ai-command', { detail: { action: msg.action } }));
          let result: unknown;

          switch (msg.action) {
            case 'getContext':
              result = api.getContext(Boolean(args.brief));
              break;
            case 'find': {
              const { pages } = ctxRef.current.state;
              result = findInPages(pages, String(args.query ?? ''), {
                root: args.root ? findPage(ctxRef.current, String(args.root)).id : undefined,
                limit: Number(args.limit) || undefined,
              });
              break;
            }
            case 'mappings': {
              const { pages } = ctxRef.current.state;
              const root = Object.values(pages).find(p => !p.parentId && p.title.trim().toLowerCase() === 'mappings');
              const query = String(args.query ?? '').trim();
              result = !root ? { rootId: null, lines: [] } : query
                ? { rootId: root.id, ...findInPages(pages, query, { root: root.id }) }
                : { rootId: root.id, ...fitOutline(pages, args.page ? findPage(ctxRef.current, String(args.page)).id : root.id) };
              break;
            }
            case 'listPages':
              result = api.listPages();
              break;
            case 'getPage':
              result = api.getPage(args.ref as string | undefined);
              break;
            case 'exportPageMarkdown':
              result = api.exportPageMarkdown(args.ref as string | undefined);
              break;
            case 'createPage':
              result = await api.createPage(args as Parameters<DiaflexLiveApi['createPage']>[0]);
              break;
            case 'openPage':
              result = api.openPage(
                String(args.ref ?? ''),
                args as { newPane?: boolean; sticky?: boolean; focusedBlockId?: string; tab?: string }
              );
              break;
            case 'closePane':
              result = api.closePane(args.paneId as string | undefined);
              break;
            case 'renamePage':
              result = api.renamePage(String(args.ref ?? ''), String(args.title ?? ''));
              break;
            case 'movePage':
              result = api.movePage(
                String(args.ref ?? ''),
                args.parent == null || args.parent === '' ? null : String(args.parent)
              );
              break;
            case 'deletePage':
              result = api.deletePage(String(args.ref ?? ''));
              break;
            case 'insertToggle':
              result = await api.insertToggle(String(args.pageRef ?? args.page ?? ''), {
                title: String(args.title ?? ''), markdown: String(args.markdown ?? ''),
                afterBlockId: args.afterBlockId as string | undefined,
                afterText: args.afterText as string | undefined,
                textOffset: args.textOffset as number | undefined,
                parentToggleId: args.parentToggleId as string | undefined,
              });
              break;
            case 'addMarkdown':
              result = api.addMarkdown(String(args.pageRef ?? args.page ?? ''), {
                content: args.content as string,
                afterBlockId: args.afterBlockId as string | undefined,
              });
              break;
            case 'updateMarkdown':
              result = api.updateMarkdown(
                String(args.pageRef ?? args.page ?? ''),
                String(args.blockId ?? ''),
                args.content as string,
                args.was as string | undefined
              );
              break;
            case 'splitBlockIntoColumns':
              result = api.splitBlockIntoColumns(
                String(args.pageRef ?? args.page ?? ''),
                String(args.blockId ?? ''),
                typeof args.content === 'string' ? args.content : undefined
              );
              break;
            case 'unwrapColumns':
              result = api.unwrapColumns(
                String(args.pageRef ?? args.page ?? ''),
                String(args.blockId ?? args.columnsBlockId ?? '')
              );
              break;
            case 'listTabs':
            case 'getTab': {
              const c = ctxRef.current;
              const primary = resolvePrimaryTarget(c);
              const page = args.pageRef ? findPage(c, String(args.pageRef)) : primary?.page ?? findPage(c);
              const canvases = flattenLeafBlocks(page.blocks).filter(isCanvas);
              const block = args.blockId ? findBlockById(page.blocks, String(args.blockId))
                : primary?.page.id === page.id && isCanvas(primary.block) ? primary.block
                : canvases.length === 1 ? canvases[0] : undefined;
              if (!isCanvas(block)) {
                const choices = canvases.map((b) => `${b.id} (${b.title})`).join(', ');
                throw new Error(choices ? `Specify --block on "${page.title}". Choices: ${choices}` : `No canvas on "${page.title}".`);
              }
              const view = canvasView(block, c.activeSketchTabs[block.id]);
              const ref = { pageId: page.id, blockId: block.id, activeTab: view.activeTab.id };
              if (msg.action === 'listTabs') {
                result = { ...ref, tabs: summarizeCanvasTabs(block).map((t) => ({
                  ...t, url: tabUrl(page.id, block.id, t.id),
                })) };
              } else {
                const tab = args.tab ? requireCanvasTab(block, String(args.tab)) : view.activeTab;
                result = {
                  ...ref, tabId: tab.id, title: tab.title, url: tabUrl(page.id, block.id, tab.id),
                  ...('scene' in tab ? { type: 'scene', scene: tab.scene } : 'diagram' in tab
                    ? { type: 'diagram', mermaid: serializeDiagramToMermaid(tab.diagram, {
                        includeStyles: true, includePositions: true, colorKey: c.state.colorKey,
                      }) }
                    : { type: 'sketch', compact: sketchToCompactDocument(tab.sketch) }),
                };
              }
              break;
            }
            case 'listScenePresets':
              result = { builtIn: components, saved: loadPresets() };
              break;
            case 'saveScenePreset':
            case 'insertScenePreset': {
              if (msg.action === 'saveScenePreset' && args.object !== undefined) {
                const data = readScene({ objects: [args.object] });
                result = savePreset(data, data.objects[0].id);
                break;
              }
              const c = ctxRef.current;
              const page = findPage(c, String(args.pageRef ?? ''));
              const block = findBlockById(page.blocks, String(args.blockId ?? ''));
              if (!isCanvas(block)) throw Error('Supply an existing canvas blockId.');
              const tab = requireCanvasTab(block, String(args.tab ?? MAIN_SKETCH_TAB_ID));
              if (!('scene' in tab)) throw Error('Choose a 3D tab.');
              if (msg.action === 'saveScenePreset') {
                result = savePreset(tab.scene, String(args.objectId ?? ''));
              } else {
                const { scene, objectId } = insertPreset(tab.scene, String(args.id ?? ''), args.position);
                c.updateScene(page.id, block.id, tab.id, scene);
                result = { pageId: page.id, blockId: block.id, tabId: tab.id, objectId };
              }
              break;
            }
            case 'importLibrary': {
              const added = await importLibrary(new Blob([JSON.stringify(args.pack)], { type: 'application/json' }));
              result = { added, total: (await readLibrary()).length };
              break;
            }
            case 'saveLibraryItem': {
              const page = findPage(ctxRef.current, String(args.pageRef ?? ''));
              const block = findBlockById(page.blocks, String(args.blockId ?? ''));
              if (!isCanvas(block)) throw new Error('Supply the pageRef and blockId of a sketch.');
              const tab = requireCanvasTab(block, String(args.tab ?? MAIN_SKETCH_TAB_ID));
              if (!('sketch' in tab)) throw new Error(`"${tab.title}" is not a sketch.`);
              const shapes = tab.sketch.elements as unknown as LibraryItem['elements'];
              result = await saveItem(String(args.name), shapesToSave(shapes, args.ids as string[] | undefined), Boolean(args.replace));
              break;
            }
            case 'searchLibrary':
              result = searchLibrary(await readLibrary(), String(args.query ?? ''));
              break;
            case 'previewLibrary':
            case 'insertLibrary': {
              // Each entry is a saved item by id, or an item the CLI just downloaded from the catalog.
              type Pick = { id?: string; label?: string; title?: string; item?: LibraryItem & { catalog?: { name: string } } };
              const picks = (Array.isArray(args.items) ? args.items : [args]) as Pick[];
              if (!picks.length) throw new Error('Supply an id or items.');
              const saved = picks.some(p => !p.item) ? await readLibrary() : [];
              const chosen = picks.map(({ id, label, title, item }) => {
                const found = item ?? saved.find(i => i.id === id) as typeof item;
                if (!found) throw new Error(`No saved library item "${id ?? ''}". Find one with: pnpm diaflex library <words>.`);
                return { found, title: title || found.name || found.id, elements: found.elements,
                  ...(label ? { label: String(label) } : {}), ...(found.catalog ? { from: found.catalog.name } : {}) };
              });
              const kit = await import('@excalidraw/excalidraw');
              if (msg.action === 'previewLibrary') {
                const [first] = chosen;
                const [left, top, right, bottom] = kit.getCommonBounds(first.elements);
                const one = chosen.length === 1;
                const image = await renderSketchToPngDataUrl({ elements: one ? [...first.elements] as unknown as SketchData['elements'] : contactSheet(kit, chosen) });
                if (!image) throw new Error('The saved item is empty.');
                result = { title: one ? first.title : chosen.length + ' items', blockType: 'library', ...image,
                  ...(one ? { id: first.found.id, size: { width: right - left, height: bottom - top } } : {}) };
                break;
              }
              const place = { size: args.size, x: args.x, y: args.y } as { size?: number; x?: number; y?: number };
              if (Object.values(place).some(n => n !== undefined && !Number.isFinite(n)) || Number(place.size ?? 1) <= 0) throw new Error('Expected finite x, y and a positive size.');
              // Downloaded items join the shared library, so the reader can reuse them in the editor.
              const fresh = chosen.flatMap((c, i) => picks[i].item ? [c.found] : []);
              if (fresh.length) await importLibrary(new Blob([JSON.stringify({ type: 'excalidrawlib', version: 2, libraryItems: fresh })], { type: 'application/json' }));
              await loadLabelFont(kit, chosen.flatMap(p => p.label ?? []));
              const c = ctxRef.current;
              const page = findPage(c, String(args.pageRef ?? ''));
              const block = args.blockId ? findBlockById(page.blocks, String(args.blockId)) : undefined;
              if (args.blockId && !isCanvas(block)) throw new Error(`No canvas block "${args.blockId}" on page "${page.title}".`);
              const wanted = String(args.tab ?? '').trim();
              if (!isCanvas(block) && wanted) throw new Error('Supply blockId when targeting a tab.');
              const tab = isCanvas(block) ? findCanvasTab(block, wanted || MAIN_SKETCH_TAB_ID) : undefined;
              if (tab && !('sketch' in tab)) throw new Error(`"${tab.title}" is not a sketch. Choose a sketch tab, or pass a new tab title to add one.`);
              const sketch: SketchData = tab?.sketch ?? { elements: [] };
              const placed = placeItems(kit, chosen, sketch.elements, place);
              const elements = kit.restoreElements([...sketch.elements, ...placed.elements] as unknown as Parameters<typeof kit.restoreElements>[0], null);
              const next = { ...sketch, elements } as unknown as SketchData;
              const blockId = isCanvas(block) ? block.id : c.addBlock(page.id, 'sketch', undefined, { autoEdit: false });
              let tabId = tab?.id ?? MAIN_SKETCH_TAB_ID;
              if (isCanvas(block) && !tab) tabId = c.addSketchTab(page.id, blockId, { title: wanted, sketch: next, background: true });
              else c.updateSketchData(page.id, blockId, next, true, tabId);
              if (!isCanvas(block) && args.title) c.updateSketchBlockMeta(page.id, blockId, { title: String(args.title) });
              result = { pageId: page.id, blockId, tabId, items: placed.items };
              break;
            }
            case 'setOverlay': {
              const c = ctxRef.current;
              const page = findPage(c, String(args.pageRef ?? ''));
              const block = findBlockById(page.blocks, String(args.blockId ?? ''));
              if (!isCanvas(block) || !args.tab) throw new Error('Supply a diagram blockId and tab ID.');
              const tab = requireCanvasTab(block, String(args.tab));
              if (!('diagram' in tab)) throw new Error('Choose a Mermaid diagram tab.');
              const layer = readOverlay(args);
              replaceOverlay(tab.diagram, layer);
              if (layer.elements.length) await overlayImages([layer], getEffectiveScheme());
              const live = ctxRef.current;
              const current = findBlockById(live.state.pages[page.id]?.blocks ?? [], block.id);
              const active = isCanvas(current) && findCanvasTab(current, tab.id);
              if (!active || !('diagram' in active) || active.diagram !== tab.diagram)
                throw new Error('Diagram changed. Read the tab again before drawing.');
              live.updateDiagramData(page.id, block.id, d => replaceOverlay(d, layer), true, tab.id);
              result = { pageId: page.id, blockId: block.id, tabId: tab.id, anchor: layer.anchor,
                elementCount: layer.elements.length, url: tabUrl(page.id, block.id, tab.id) };
              break;
            }
            case 'patchScene': {
              // Applied to the scene as it is now, so a move the reader just made survives the edit.
              const c = ctxRef.current;
              const page = findPage(c, String(args.pageRef ?? args.page ?? ''));
              const block = findBlockById(page.blocks, String(args.blockId ?? ''));
              if (!isCanvas(block)) throw Error('Use context to find a canvas blockId.');
              const tab = requireCanvasTab(block, String(args.tab ?? 'main'));
              if (!('scene' in tab)) throw Error('Choose a 3D tab.');
              const scene = patchScene(tab.scene, args.patch);
              c.updateScene(page.id, block.id, tab.id, scene);
              result = { pageId: page.id, blockId: block.id, tabId: tab.id, objectIds: scene.objects.map(o => o.id),
                url: tabUrl(page.id, block.id, tab.id) };
              break;
            }
            case 'upsertScene':
            case 'addTab': {
              if (msg.action === 'upsertScene' || args.type === 'scene') {
                const c = ctxRef.current;
                const page = findPage(c, String(args.pageRef ?? args.page ?? ''));
                const raw = args.blockId ? findBlockById(page.blocks, String(args.blockId)) : undefined;
                const scene = readScene(args.scene);
                let blockId: string, tabId: string;
                if (msg.action === 'addTab') {
                  if (!isCanvas(raw)) throw Error('Specify a canvas blockId.');
                  const title = String(args.title ?? '').trim();
                  if (!title || findCanvasTab(raw, title)) throw Error('Supply a unique new tab title.');
                  blockId = raw.id;
                  tabId = c.addSketchTab(page.id, blockId, { title, scene, background: true });
                } else {
                  if (args.blockId && !isCanvas(raw)) throw Error('Unknown canvas blockId.');
                  if (args.tab && !raw) throw Error('Specify blockId with tab.');
                  const tab = isCanvas(raw) ? requireCanvasTab(raw, String(args.tab ?? 'main')) : undefined;
                  if (tab && !('scene' in tab)) throw Error('Choose a 3D tab or use addTab.');
                  blockId = isCanvas(raw) ? raw.id : c.addBlock(page.id, 'scene', typeof args.afterBlockId === 'string' ? args.afterBlockId : undefined, { autoEdit: false });
                  tabId = tab?.id ?? 'main';
                  c.updateScene(page.id, blockId, tabId, scene);
                  if (args.title && tabId === 'main') c.updateDiagramBlockMeta(page.id, blockId, { title: String(args.title) });
                }
                result = { pageId: page.id, blockId, tabId, url: tabUrl(page.id, blockId, tabId) };
                break;
              }
              const c = ctxRef.current;
              const page = findPage(c, String(args.pageRef ?? args.page ?? ''));
              const block = findBlockById(page.blocks, String(args.blockId ?? ''));
              if (!isCanvas(block)) throw new Error('Use context to find a canvas blockId.');
              const title = String(args.title ?? args.tab ?? '').trim();
              if (!title || findCanvasTab(block, title)) throw new Error('Supply a unique new tab title.');
              const ref = { pageRef: page.id, blockId: block.id, tab: title };
              if (args.type === 'sketch') {
                const added = await api.upsertSketch(page.id, { ...args, ...ref, title: undefined });
                result = { ...added, url: tabUrl(page.id, block.id, added.tabId) };
              } else if (args.type === 'diagram' && typeof args.mermaid === 'string') {
                const added = api.upsertDiagram(page.id, { ...ref, mermaid: args.mermaid });
                result = { ...added, url: tabUrl(page.id, block.id, added.tabId) };
              } else {
                throw new Error('Use type "sketch" with elements, "diagram" with mermaid or "scene" with scene.');
              }
              break;
            }
            case 'upsertDiagram':
              result = api.upsertDiagram(
                String(args.pageRef ?? args.page ?? ''),
                args as Parameters<DiaflexLiveApi['upsertDiagram']>[1]
              );
              break;
            case 'upsertSketch':
              result = await api.upsertSketch(
                String(args.pageRef ?? args.page ?? ''),
                args as Parameters<DiaflexLiveApi['upsertSketch']>[1]
              );
              break;
            case 'patchSketch': {
              const patchArg = (args.patch ?? args) as Parameters<DiaflexLiveApi['patchSketch']>[2] & { tab?: string };
              result = await api.patchSketch(
                String(args.pageRef ?? args.page ?? ''),
                String(args.blockId ?? ''),
                patchArg,
                { tab: (args.tab as string | undefined) ?? patchArg.tab }
              );
              break;
            }
            case 'setTab':
            case 'setSketchTab':
              result = api.setSketchTab(
                String(args.pageRef ?? args.page ?? ''),
                String(args.blockId ?? ''),
                String(args.tab ?? '')
              );
              break;
            case 'renameTab':
            case 'renameSketchTab':
              result = api.renameSketchTab(
                String(args.pageRef ?? args.page ?? ''),
                String(args.blockId ?? ''),
                String(args.tab ?? ''),
                String(args.title ?? '')
              );
              break;
            case 'deleteTab':
            case 'deleteSketchTab':
              result = api.deleteSketchTab(
                String(args.pageRef ?? args.page ?? ''),
                String(args.blockId ?? ''),
                String(args.tab ?? '')
              );
              break;
            case 'addImageToSketch':
              result = await api.addImageToSketch(
                String(args.pageRef ?? args.page ?? ''),
                String(args.blockId ?? ''),
                args as Parameters<DiaflexLiveApi['addImageToSketch']>[2]
              );
              break;
            case 'renderBlock':
              result = await api.renderBlock(
                (args.pageRef as string | undefined) ?? (args.page as string | undefined),
                args.blockId as string | undefined,
                {
                  ...(args.theme ? { theme: args.theme === 'dark' ? 'dark' : 'light' } : {}),
                  clean: Boolean(args.clean),
                  inline: args.inline === undefined ? undefined : Number(args.inline),
                  ...(typeof args.pdfPage === 'number' ? { pdfPage: args.pdfPage } : {}),
                  ...(typeof args.tab === 'string' && args.tab ? { tab: args.tab } : {}),
                  ...(args.scene && typeof args.scene === 'object' ? { scene: args.scene as RenderOptions } : {}),
                }
              );
              break;
            case 'openPdf':
              result = await api.openPdf(args as Parameters<DiaflexLiveApi['openPdf']>[0]);
              break;
            case 'getPdfText':
              result = await api.getPdfText(
                (args.pageRef as string | undefined) ?? (args.page as string | undefined),
                typeof args.startPage === 'number' ? args.startPage : undefined,
                typeof args.endPage === 'number' ? args.endPage : undefined
              );
              break;
            case 'renderSketch':
              result = await api.renderSketch(
                (args.pageRef as string | undefined) ?? (args.page as string | undefined),
                args.blockId as string | undefined,
                args.theme ? { theme: args.theme === 'dark' ? 'dark' : 'light' } : undefined
              );
              break;
            case 'captureScreenshot':
              result = await api.captureScreenshot({
                pane: args.pane as string | undefined,
                scope: args.scope as 'window' | 'workspace' | 'pane' | undefined,
                scale: typeof args.scale === 'number' ? args.scale : undefined,
              });
              break;
            case 'moveBlock':
              result = api.moveBlock(
                String(args.pageRef ?? args.page ?? ''),
                String(args.blockId ?? ''),
                args.direction as 'up' | 'down'
              );
              break;
            case 'deleteBlock':
              result = api.deleteBlock(
                String(args.pageRef ?? args.page ?? ''),
                String(args.blockId ?? '')
              );
              break;
            case 'setEditMode':
              result = api.setEditMode(Boolean(args.editing));
              break;
            default:
              throw new Error(`Unknown action "${msg.action}".`);
          }

          const lost = mermaidWarnings(String(args.markdown ?? args.content ?? ''));
          if (lost.length && result && typeof result === 'object') {
            result = { ...result, warnings: [...((result as { warnings?: string[] }).warnings ?? []), ...lost] };
          }

          await fetch('/__diaflex/reply', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ requestId, ok: true, result }),
          });
        } catch (err) {
          if (requestId) {
            await fetch('/__diaflex/reply', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                requestId,
                ok: false,
                error: err instanceof Error ? err.message : String(err),
              }),
            });
          }
        }
      });
    }

    return () => {
      es?.close();
      stopActiveReports?.();
      if (window.diaflex === api) {
        delete window.diaflex;
      }
    };
  }, [ctx.workspaceReady]);
}
