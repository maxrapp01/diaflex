/**
 * Lightweight mutable registry of live UI focus and selection state so `getContext()`
 * always knows what diagram nodes, edges, subgraphs, or Excalidraw elements the user
 * currently has selected without triggering extra React re-renders.
 */

export type BlockSelectionSnapshot =
  | { kind: 'diagram'; selectionKind: 'nodes' | 'edge' | 'subgraph'; ids: string[] }
  | { kind: 'sketch' | 'scene'; ids: string[] };

export interface PdfViewSnapshot {
  pageId: string;
  fileId: string;
  fileName: string;
  currentPage: number;
  visiblePages: number[];
  pageCount: number;
  selectedText?: string;
  currentPageText?: string;
}

const selections = new Map<string, BlockSelectionSnapshot>();
const pdfViews = new Map<string, PdfViewSnapshot>();
let lastInteractedBlockId: string | null = null;

export function reportDiagramSelection(
  blockId: string,
  selection:
    | { kind: 'none' }
    | { kind: 'nodes'; ids: string[] }
    | { kind: 'edge'; id: string }
    | { kind: 'subgraph'; id: string }
): void {
  if (selection.kind === 'none') {
    selections.delete(blockId);
    return;
  }
  const ids = selection.kind === 'nodes' ? selection.ids : [selection.id];
  if (ids.length === 0) {
    selections.delete(blockId);
    return;
  }
  selections.set(blockId, { kind: 'diagram', selectionKind: selection.kind, ids });
  lastInteractedBlockId = blockId;
}

export function reportSketchSelection(blockId: string, selectedElementIds: string[], kind: 'sketch' | 'scene' = 'sketch'): void {
  if (selectedElementIds.length === 0) {
    selections.delete(blockId);
    return;
  }
  selections.set(blockId, { kind, ids: selectedElementIds });
  lastInteractedBlockId = blockId;
}

export function reportBlockInteraction(blockId: string): void {
  lastInteractedBlockId = blockId;
}

export function clearBlockSelection(blockId: string): void {
  selections.delete(blockId);
}

export function getBlockSelection(blockId: string): BlockSelectionSnapshot | null {
  return selections.get(blockId) ?? null;
}

export function getLastInteractedBlockId(): string | null {
  return lastInteractedBlockId;
}

export function getAllSelections(): Record<string, BlockSelectionSnapshot> {
  return Object.fromEntries(selections.entries());
}

export function reportPdfViewState(pageId: string, snapshot: PdfViewSnapshot): void {
  pdfViews.set(pageId, snapshot);
}

export function clearPdfViewState(pageId: string): void {
  pdfViews.delete(pageId);
}

export function getPdfViewState(pageId: string): PdfViewSnapshot | null {
  return pdfViews.get(pageId) ?? null;
}
