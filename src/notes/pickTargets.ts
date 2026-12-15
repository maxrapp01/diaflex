/**
 * Click-to-pick for the capture overlay: finds the smallest meaningful piece under the
 * pointer (a markdown list item or paragraph, a diagram node or edge label, a sketch box,
 * a PDF text line) so the user can grab exact pieces instead of dragging rectangles.
 */

import { scenePicks } from '../scene/picks';
import type { PageItem, WorkspaceState } from '../types/model';
import { findBlockById } from '../utils/pageBlocks';
import { isCanvas, getSketchTabData } from '../utils/sketchTabs';
import type { Rect } from './captureContext';

export interface PickTarget {
  rect: Rect;
  /** Visible text of the piece, trimmed */
  text?: string;
  /** Diagram node/edge id or sketch element id */
  pickedId?: string;
  /** Short label for the hover tag and the AI ("list item", "node", ...) */
  label: string;
}

export interface PickInput {
  state: WorkspaceState;
}

const MD_PIECES = 'li, p, h1, h2, h3, h4, h5, h6, tr, pre, blockquote, img, table, .katex-display';

const MD_LABELS: Record<string, string> = {
  LI: 'list item',
  P: 'paragraph',
  H1: 'heading',
  H2: 'heading',
  H3: 'heading',
  H4: 'heading',
  H5: 'heading',
  H6: 'heading',
  TR: 'table row',
  PRE: 'code',
  BLOCKQUOTE: 'quote',
  IMG: 'image',
  TABLE: 'table',
};

function toRect(r: DOMRect): Rect {
  return { x: r.left, y: r.top, width: r.width, height: r.height };
}

function clipTo(r: Rect, clip: DOMRect | null | undefined): Rect {
  if (!clip) return r;
  const left = Math.max(r.x, clip.left);
  const top = Math.max(r.y, clip.top);
  const right = Math.min(r.x + r.width, clip.right);
  const bottom = Math.min(r.y + r.height, clip.bottom);
  return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

function cleanText(t: string | null | undefined): string | undefined {
  const s = (t ?? '').replace(/\s+\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
  if (!s) return undefined;
  return s.length > 1500 ? `${s.slice(0, 1500)}...` : s;
}

/** Visible area that clips a piece: the popped-out dialog, else its pane */
function clipFor(el: Element): DOMRect | undefined {
  const host = el.closest('dialog.diagram-lightbox') ?? el.closest('.pane-body') ?? el.closest('[data-pane-id]');
  return host?.getBoundingClientRect();
}

function pageForEl(input: PickInput, el: Element): PageItem | undefined {
  const pageId = el.closest<HTMLElement>('[data-page-id]')?.dataset.pageId;
  return pageId ? input.state.pages[pageId] : undefined;
}

interface SceneEl {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  containerId?: string | null;
  isDeleted?: boolean;
}

const SKETCH_SHAPES = new Set(['rectangle', 'ellipse', 'diamond', 'text', 'image', 'frame', 'magicframe']);

/** Sketch view mode is a rendered image; map the point into scene space and hit-test elements */
function sketchPick(input: PickInput, img: HTMLImageElement, x: number, y: number): PickTarget | null {
  const blockEl = img.closest<HTMLElement>('[data-block-id]');
  const lightbox = img.closest<HTMLElement>('dialog.diagram-lightbox');
  const blockId = blockEl?.dataset.blockId ?? lightbox?.dataset.blockId;
  const page = pageForEl(input, img) ?? (lightbox?.dataset.pageId ? input.state.pages[lightbox.dataset.pageId] : undefined);
  if (!blockId || !page) return null;
  const block = findBlockById(page.blocks, blockId);
  if (!isCanvas(block)) return null;
  const originX = Number(img.dataset.originX);
  const originY = Number(img.dataset.originY);
  const sceneW = Number(img.dataset.sceneWidth);
  if (![originX, originY, sceneW].every(Number.isFinite) || sceneW <= 0) return null;
  const ir = img.getBoundingClientRect();
  const k = ir.width / sceneW;
  const sx = originX + (x - ir.left) / k;
  const sy = originY + (y - ir.top) / k;
  const els = (getSketchTabData(block, img.dataset.sketchTabId).elements ?? []) as unknown as SceneEl[];
  const live = els.filter((e) => !e.isDeleted);
  const inside = (e: SceneEl, pad = 0) =>
    sx >= Math.min(e.x, e.x + e.width) - pad &&
    sx <= Math.max(e.x, e.x + e.width) + pad &&
    sy >= Math.min(e.y, e.y + e.height) - pad &&
    sy <= Math.max(e.y, e.y + e.height) + pad;
  const hits = live.filter((e) => SKETCH_SHAPES.has(e.type) && !(e.type === 'text' && e.containerId) && inside(e, 4));
  if (hits.length === 0) return null;
  hits.sort((a, b) => Math.abs(a.width * a.height) - Math.abs(b.width * b.height));
  const hit = hits[0];
  // Text of a box: its bound label plus loose text sitting inside it
  const texts: string[] = [];
  if (hit.type === 'text') {
    if (hit.text) texts.push(hit.text);
  } else {
    for (const e of live) {
      if (e.type !== 'text' || !e.text) continue;
      const cx = e.x + e.width / 2;
      const cy = e.y + e.height / 2;
      const within =
        e.containerId === hit.id ||
        (cx >= hit.x && cx <= hit.x + hit.width && cy >= hit.y && cy <= hit.y + hit.height);
      if (within) texts.push(e.text);
    }
  }
  const rect: Rect = {
    x: ir.left + (Math.min(hit.x, hit.x + hit.width) - originX) * k,
    y: ir.top + (Math.min(hit.y, hit.y + hit.height) - originY) * k,
    width: Math.abs(hit.width) * k,
    height: Math.abs(hit.height) * k,
  };
  return {
    rect: clipTo(rect, clipFor(img)),
    text: cleanText(texts.join('\n')),
    pickedId: hit.id,
    label: hit.type === 'text' ? 'sketch text' : hit.type === 'frame' ? 'sketch frame' : 'sketch shape',
  };
}

function blockFallback(el: Element): PickTarget | null {
  const lightbox = el.closest('dialog.diagram-lightbox');
  if (lightbox) {
    const canvas =
      lightbox.querySelector<HTMLElement>('.diagram-canvas-host') ?? lightbox;
    return { rect: toRect(canvas.getBoundingClientRect()), label: 'canvas' };
  }
  const target =
    el.closest<HTMLElement>('[data-pdf-page]') ??
    el.closest<HTMLElement>('[data-block-id]:not([data-block-type="columns"])') ??
    el.closest<HTMLElement>('[data-pane-id]');
  if (!target) return null;
  const label = target.dataset.pdfPage ? `PDF page ${target.dataset.pdfPage}` : target.dataset.blockId ? 'block' : 'pane';
  return { rect: clipTo(toRect(target.getBoundingClientRect()), clipFor(target)), label };
}

/** Smallest meaningful piece under (x, y), ignoring the capture UI itself */
export function pickAt(input: PickInput, x: number, y: number): PickTarget | null {
  const stack = document.elementsFromPoint(x, y);
  for (const el of stack) {
    if (el.closest('.capture-overlay, .ask-popup, .note-toasts')) continue;
    if (!el.closest('.app-shell, dialog.diagram-lightbox')) continue;
    if (el.closest('.pane-header, .pane-toolbar, .canvas-hud, .diagram-toolbar, .sketch-tabs')) continue;

    if (el instanceof HTMLCanvasElement && scenePicks.has(el)) {
      const hit = scenePicks.get(el)!(x, y);
      if (hit) return { ...hit, rect: clipTo(hit.rect, clipFor(el)), label: '3D object' };
      return blockFallback(el);
    }

    // Diagram node or edge (labels are pointer-events: none, so test them by geometry below)
    const node = el.closest<SVGGElement>('[data-node-id]');
    if (node) {
      return {
        rect: clipTo(toRect(node.getBoundingClientRect()), clipFor(node)),
        text: cleanText(node.textContent),
        pickedId: node.dataset.nodeId,
        label: 'node',
      };
    }
    const svg = el.closest('svg');
    if (svg) {
      for (const lbl of svg.querySelectorAll<HTMLElement>('[data-edge-label-id]')) {
        const r = lbl.getBoundingClientRect();
        if (x >= r.left - 3 && x <= r.right + 3 && y >= r.top - 3 && y <= r.bottom + 3) {
          return { rect: toRect(r), text: cleanText(lbl.textContent), pickedId: lbl.dataset.edgeLabelId, label: 'edge label' };
        }
      }
    }
    const edge = el.closest<SVGGElement>('[data-edge-id]');
    if (edge) {
      return {
        rect: clipTo(toRect(edge.getBoundingClientRect()), clipFor(edge)),
        pickedId: edge.dataset.edgeId,
        label: 'edge',
      };
    }

    const group = el.closest<SVGGElement>('[data-subgraph-id]');
    if (group) {
      return {
        rect: clipTo(toRect(group.getBoundingClientRect()), clipFor(group)),
        text: cleanText(group.textContent), pickedId: group.dataset.subgraphId, label: 'subgraph',
      };
    }

    // Sketch in view mode (the preview image itself ignores the pointer, so look it up)
    const sketchImg =
      el instanceof HTMLImageElement && el.classList.contains('sketch-canvas-img')
        ? el
        : el.closest('.sketch-viewport')?.querySelector<HTMLImageElement>('img.sketch-canvas-img');
    if (sketchImg) {
      const hit = sketchPick(input, sketchImg, x, y);
      if (hit) return hit;
      return blockFallback(sketchImg);
    }

    // PDF text line
    const pdfSpan = el.closest<HTMLElement>('.pdf-text-layer span');
    if (pdfSpan && pdfSpan.textContent?.trim()) {
      return { rect: toRect(pdfSpan.getBoundingClientRect()), text: cleanText(pdfSpan.textContent), label: 'PDF line' };
    }

    // Markdown piece
    const md = el.closest<HTMLElement>(MD_PIECES);
    if (md && md.closest('[data-block-id]') && !md.closest('svg')) {
      const r = toRect(md.getBoundingClientRect());
      if (r.width >= 4 && r.height >= 4) {
        return {
          rect: clipTo(r, clipFor(md)),
          text: md.tagName === 'IMG' ? cleanText((md as HTMLImageElement).alt) : cleanText(md.innerText),
          label: MD_LABELS[md.tagName] ?? 'math',
        };
      }
    }

    const fb = blockFallback(el);
    if (fb && fb.rect.width >= 4 && fb.rect.height >= 4) return fb;
  }
  return null;
}
