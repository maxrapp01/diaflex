import { useEffect, useRef } from 'react';
import { stripInheritedLegend } from '../grammar/visualGrammar';
import {
  exportPageToMarkdown,
  hydrateParsedSketchBlocks,
  splitMarkdownIntoBlocks,
} from '../mermaid/markdown';
import { parseMermaidToDiagram } from '../mermaid/parser';
import { serializeDiagramToMermaid } from '../mermaid/serializer';
import { resolveDrillTargets } from '../store/drilldown';
import { savePdfFile } from '../store/pdfFilesDb';
import { saveSketchFiles } from '../store/sketchFilesDb';
import { useWorkspace, type WorkspaceContextValue } from '../store/workspaceStore';
import type { PageBlock, PageItem, SketchBlock, SketchData, SketchTab } from '../types/model';
import { MAIN_SKETCH_TAB_ID, findSketchTab, getSketchTabData, listSketchTabs } from '../utils/sketchTabs';
import { findBlockById, flattenLeafBlocks } from '../utils/pageBlocks';
import { resolvePageRef } from '../utils/pageLinks';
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
  getContext: () => unknown;
  listPages: () => unknown;
  getPage: (ref?: string) => unknown;
  exportPageMarkdown: (ref?: string) => string;
  createPage: (opts: {
    title: string;
    parent?: string | null;
    markdown?: string;
    newPane?: boolean;
  }) => Promise<{ pageId: string; title: string; blockIds: string[] }>;
  openPage: (
    ref: string,
    opts?: { newPane?: boolean; sticky?: boolean; focusedBlockId?: string }
  ) => { pageId: string; title: string };
  closePane: (paneId?: string) => { closedPaneId: string };
  renamePage: (ref: string, title: string) => { pageId: string; title: string };
  movePage: (ref: string, parent: string | null) => { pageId: string; parentId: string | null };
  deletePage: (ref: string) => { deletedPageId: string };
  addMarkdown: (
    pageRef: string,
    opts: { content: string; afterBlockId?: string }
  ) => { pageId: string; blockId: string };
  updateMarkdown: (
    pageRef: string,
    blockId: string,
    content: string
  ) => { pageId: string; blockId: string };
  splitBlockIntoColumns: (
    pageRef: string,
    blockId: string
  ) => { pageId: string; columnsBlockId: string };
  unwrapColumns: (
    pageRef: string,
    columnsBlockId: string
  ) => { pageId: string; unwrappedBlockId: string };
  upsertDiagram: (
    pageRef: string,
    opts: { blockId?: string; title?: string; mermaid: string; afterBlockId?: string }
  ) => { pageId: string; blockId: string; warnings: string[] };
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
    opts?: { theme?: 'light' | 'dark'; pdfPage?: number; tab?: string }
  ) => Promise<{
    pageId: string;
    blockId: string;
    blockType: 'diagram' | 'sketch' | 'pdf';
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
  if (block.type === 'diagram') {
    return {
      id: block.id,
      type: 'diagram',
      title: block.title,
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
    ...(block.tabs?.length ? { tabs: summarizeSketchTabs(block) } : {}),
  };
}

function countSketchElements(sketch: SketchData): number {
  return (sketch.elements ?? []).filter((e) => !e.isDeleted).length;
}

function summarizeSketchTabs(block: SketchBlock): Array<{ id: string; title: string; elementCount: number }> {
  return listSketchTabs(block).map((t) => ({ id: t.id, title: t.title, elementCount: countSketchElements(t.sketch) }));
}

/** Resolves a tab ref (id or title) on a sketch block; throws with the available tabs when unknown */
function requireSketchTab(block: SketchBlock, ref: string): SketchTab {
  const tab = findSketchTab(block, ref);
  if (!tab) {
    const names = listSketchTabs(block).map((t) => `"${t.title}"`).join(', ');
    throw new Error(`No tab "${ref}" in sketch "${block.title}". Tabs: ${names}.`);
  }
  return tab;
}

/** Computes which blocks inside a pane are currently scrolled into view in the DOM. */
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

function serializeBlockFull(c: WorkspaceContextValue, block: PageBlock): Record<string, unknown> {
  if (block.type === 'columns') {
    return {
      id: block.id,
      type: 'columns' as const,
      ratios: block.ratios,
      columns: block.columns.map((col) => col.map((inner) => serializeBlockFull(c, inner))),
    };
  }
  if (block.type === 'markdown') {
    return { id: block.id, type: 'markdown' as const, content: block.content };
  }
  if (block.type === 'diagram') {
    return {
      id: block.id,
      type: 'diagram' as const,
      title: block.title,
      mermaid: serializeDiagramToMermaid(block.diagram, {
        includeStyles: true,
        includePositions: true,
        colorKey: c.state.colorKey,
      }),
    };
  }
  const activeTabId = c.activeSketchTabs[block.id] ?? MAIN_SKETCH_TAB_ID;
  if (block.tabs?.length) {
    // Multi-tab sketch: every tab with its own compact source, plus which one the user is looking at
    return {
      id: block.id,
      type: 'sketch' as const,
      title: block.title,
      activeTab: findSketchTab(block, activeTabId)?.id ?? MAIN_SKETCH_TAB_ID,
      tabs: listSketchTabs(block).map((t) => ({
        id: t.id,
        title: t.title,
        elementCount: countSketchElements(t.sketch),
        fileIds: t.sketch.fileIds ?? [],
        compact: sketchToCompactDocument(t.sketch),
      })),
    };
  }
  return {
    id: block.id,
    type: 'sketch' as const,
    title: block.title,
    elementCount: countSketchElements(block.sketch),
    fileIds: block.sketch.fileIds ?? [],
    compact: sketchToCompactDocument(block.sketch),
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
        if (leaves[0]) return { page: activePage, block: leaves[0] };
      }
      return null;
    };

    const api: DiaflexLiveApi = {
      getContext() {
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
                currentPageText: pdfView?.currentPageText,
              },
              focusedBlockId: null,
              visibleBlocks: [],
            };
          }

          const vis = measureVisibleBlocksInPane(pane.id);
          const visibleBlocks = flattenLeafBlocks(pg?.blocks ?? [])
            .filter((b) => (pane.focusedBlockId ? b.id === pane.focusedBlockId : (vis.get(b.id) ?? 0) > 0))
            .map((b) => ({
              ...summarizeBlock(b),
              visibility: pane.focusedBlockId === b.id ? 1 : vis.get(b.id) ?? 0,
              selection: getBlockSelection(b.id),
            }));

          return {
            paneId: pane.id,
            isActive: pane.id === c.state.activePaneId,
            sticky: pane.sticky,
            pageId: pane.pageId,
            pageTitle: pg?.title ?? '',
            kind: 'page' as const,
            focusedBlockId: pane.focusedBlockId ?? null,
            visibleBlocks,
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
                ...serializeBlockFull(c, primary.block),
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

        const pageId = c.createPage(parentId, opts.title || 'Untitled Page', blocks, {
          newPane: opts.newPane,
        });
        return {
          pageId,
          title: opts.title || 'Untitled Page',
          blockIds: (blocks ?? []).map((b) => b.id),
        };
      },

      openPage(ref, opts) {
        const c = ctxRef.current;
        const page = findPage(c, ref);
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
        const c = ctxRef.current;
        const page = findPage(c, ref);
        c.deletePage(page.id);
        return { deletedPageId: page.id };
      },

      addMarkdown(pageRef, opts) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        // AI-added text renders right away instead of opening in the editor
        const blockId = c.addBlock(page.id, 'markdown', opts.afterBlockId, { autoEdit: false });
        c.updateMarkdownBlock(page.id, blockId, opts.content);
        return { pageId: page.id, blockId };
      },

      updateMarkdown(pageRef, blockId, content) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        const found = findBlockById(page.blocks, blockId);
        if (!found || found.type !== 'markdown') {
          throw new Error(`No markdown block "${blockId}" on page "${page.title}".`);
        }
        c.updateMarkdownBlock(page.id, blockId, content);
        return { pageId: page.id, blockId };
      },

      splitBlockIntoColumns(pageRef, blockId) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        const columnsBlockId = c.splitBlockIntoColumns(page.id, blockId, { autoEdit: false });
        return { pageId: page.id, columnsBlockId };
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
        const existingBlock = rawExisting?.type === 'diagram' ? rawExisting : undefined;

        if (!targetId) {
          targetId = c.addBlock(page.id, 'diagram', opts.afterBlockId, { autoEdit: false });
        } else if (!existingBlock) {
          throw new Error(`No diagram block "${targetId}" on page "${page.title}".`);
        }

        const parsed = parseMermaidToDiagram(
          opts.mermaid,
          existingBlock?.type === 'diagram' ? existingBlock.diagram : undefined
        );
        const own = {
          ...parsed.diagram,
          legend: stripInheritedLegend(parsed.diagram.legend, c.state.colorKey),
        };
        const { diagram: resolved, unresolved } = resolveDrillTargets(own, c.state.pages, page.id);

        if (opts.title !== undefined) {
          c.updateDiagramBlockMeta(page.id, targetId, { title: opts.title });
        }
        c.updateDiagramData(page.id, targetId, () => resolved, true);
        return {
          pageId: page.id,
          blockId: targetId,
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
        const existingBlock = rawExisting?.type === 'sketch' ? rawExisting : undefined;

        if (!targetId) {
          targetId = c.addBlock(page.id, 'sketch', opts.afterBlockId, { autoEdit: false });
        } else if (!existingBlock) {
          throw new Error(`No sketch block "${targetId}" on page "${page.title}".`);
        }

        // Resolve (or create) the tab to draw into
        let tabId: string = MAIN_SKETCH_TAB_ID;
        if (opts.tab && opts.tab.trim()) {
          const found = existingBlock ? findSketchTab(existingBlock, opts.tab) : undefined;
          tabId = found ? found.id : c.addSketchTab(page.id, targetId, { title: opts.tab });
        }
        const existingSketch =
          existingBlock && findSketchTab(existingBlock, tabId)
            ? getSketchTabData(existingBlock, tabId)
            : { elements: [] };
        const rawPayload =
          opts.json !== undefined
            ? opts.json
            : {
                elements: opts.elements ?? [],
                ...(opts.appState ? { appState: opts.appState } : {}),
              };

        const hydrated = await hydrateSketchInput(rawPayload, existingSketch);

        if (opts.title !== undefined) {
          c.updateSketchBlockMeta(page.id, targetId, { title: opts.title });
        }
        c.updateSketchData(page.id, targetId, hydrated.sketch, true, tabId);
        if (opts.tab) c.setActiveSketchTab(targetId, tabId);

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
        if (!block || block.type !== 'sketch') {
          throw new Error(`No sketch block "${blockId}" on page "${page.title}".`);
        }

        const { title, ...sketchPatch } = patch;
        delete (sketchPatch as { tab?: unknown }).tab;
        // A patch to a tab that does not exist yet starts it as a new, empty tab
        let tabId: string = MAIN_SKETCH_TAB_ID;
        if (opts?.tab && opts.tab.trim()) {
          const found = findSketchTab(block, opts.tab);
          tabId = found ? found.id : c.addSketchTab(page.id, blockId, { title: opts.tab });
        }
        const base = findSketchTab(block, tabId) ? getSketchTabData(block, tabId) : { elements: [] };
        const res = await applySketchPatch(base, sketchPatch);
        if (title !== undefined) {
          c.updateSketchBlockMeta(page.id, blockId, { title });
        }
        c.updateSketchData(page.id, blockId, res.sketch, true, tabId);
        if (opts?.tab) c.setActiveSketchTab(blockId, tabId);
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
        if (!block || block.type !== 'sketch') {
          throw new Error(`No sketch block "${blockId}" on page "${page.title}".`);
        }
        const found = requireSketchTab(block, tab);
        c.setActiveSketchTab(blockId, found.id);
        return { pageId: page.id, blockId, tabId: found.id };
      },

      renameSketchTab(pageRef, blockId, tab, title) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        const block = findBlockById(page.blocks, blockId);
        if (!block || block.type !== 'sketch') {
          throw new Error(`No sketch block "${blockId}" on page "${page.title}".`);
        }
        const found = requireSketchTab(block, tab);
        c.renameSketchTab(page.id, blockId, found.id, title);
        return { pageId: page.id, blockId, tabId: found.id, title: title.trim() };
      },

      deleteSketchTab(pageRef, blockId, tab) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        const block = findBlockById(page.blocks, blockId);
        if (!block || block.type !== 'sketch') {
          throw new Error(`No sketch block "${blockId}" on page "${page.title}".`);
        }
        const found = requireSketchTab(block, tab);
        if (found.id === MAIN_SKETCH_TAB_ID && !block.tabs?.length) {
          throw new Error('A sketch keeps at least one tab: delete the block instead.');
        }
        c.deleteSketchTab(page.id, blockId, found.id);
        return { pageId: page.id, blockId, deletedTabId: found.id };
      },

      async addImageToSketch(pageRef, blockId, opts) {
        const c = ctxRef.current;
        const page = findPage(c, pageRef);
        const block = findBlockById(page.blocks, blockId);
        if (!block || block.type !== 'sketch') {
          throw new Error(`No sketch block "${blockId}" on page "${page.title}".`);
        }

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

        const imageTab = opts.tab ? requireSketchTab(block, opts.tab) : undefined;
        const res = await applySketchPatch(imageTab?.sketch ?? block.sketch, {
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
        c.updateSketchData(page.id, blockId, res.sketch, true, imageTab?.id);
        return { pageId: page.id, blockId, elementId, fileId };
      },

      async renderBlock(pageRef, blockId, opts) {
        const c = ctxRef.current;
        const theme = opts?.theme ?? getEffectiveScheme();

        let targetPage: PageItem | undefined;
        let targetBlock: PageBlock | undefined;

        if (!pageRef && !blockId) {
          const primary = resolvePrimaryTarget(c);
          if (primary && (primary.block.type === 'diagram' || primary.block.type === 'sketch')) {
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
            : flattenLeafBlocks(targetPage.blocks).find(
                (b) => b.type === 'sketch' || b.type === 'diagram'
              );
          targetBlock =
            found && (found.type === 'diagram' || found.type === 'sketch') ? found : undefined;
        }

        if (!targetBlock || (targetBlock.type !== 'diagram' && targetBlock.type !== 'sketch')) {
          throw new Error(
            blockId
              ? `No diagram or sketch block "${blockId}" on page "${targetPage.title}".`
              : `No diagram or sketch block found on page "${targetPage.title}".`
          );
        }

        if (targetBlock.type === 'sketch') {
          // Render the requested tab, else the one the user is looking at
          const tab = opts?.tab
            ? requireSketchTab(targetBlock, opts.tab)
            : findSketchTab(targetBlock, c.activeSketchTabs[targetBlock.id] ?? MAIN_SKETCH_TAB_ID) ??
              listSketchTabs(targetBlock)[0];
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
          targetBlock.diagram,
          theme,
          c.state.colorKey
        );
        if (!rendered) {
          throw new Error(`Diagram "${targetBlock.title}" is empty and cannot be rendered.`);
        }
        return {
          pageId: targetPage.id,
          blockId: targetBlock.id,
          blockType: 'diagram',
          title: targetBlock.title,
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
              result = api.getContext();
              break;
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
                args as { newPane?: boolean; sticky?: boolean; focusedBlockId?: string }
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
            case 'addMarkdown':
              result = api.addMarkdown(String(args.pageRef ?? args.page ?? ''), {
                content: String(args.content ?? ''),
                afterBlockId: args.afterBlockId as string | undefined,
              });
              break;
            case 'updateMarkdown':
              result = api.updateMarkdown(
                String(args.pageRef ?? args.page ?? ''),
                String(args.blockId ?? ''),
                String(args.content ?? '')
              );
              break;
            case 'splitBlockIntoColumns':
              result = api.splitBlockIntoColumns(
                String(args.pageRef ?? args.page ?? ''),
                String(args.blockId ?? '')
              );
              break;
            case 'unwrapColumns':
              result = api.unwrapColumns(
                String(args.pageRef ?? args.page ?? ''),
                String(args.blockId ?? args.columnsBlockId ?? '')
              );
              break;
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
            case 'setSketchTab':
              result = api.setSketchTab(
                String(args.pageRef ?? args.page ?? ''),
                String(args.blockId ?? ''),
                String(args.tab ?? '')
              );
              break;
            case 'renameSketchTab':
              result = api.renameSketchTab(
                String(args.pageRef ?? args.page ?? ''),
                String(args.blockId ?? ''),
                String(args.tab ?? ''),
                String(args.title ?? '')
              );
              break;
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
                  ...(typeof args.pdfPage === 'number' ? { pdfPage: args.pdfPage } : {}),
                  ...(typeof args.tab === 'string' && args.tab ? { tab: args.tab } : {}),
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
  }, []);
}
