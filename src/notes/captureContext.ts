import { liveSceneView } from '../scene/liveView';
/**
 * Turns what the user grabbed (a text selection or a screen region with marks) into
 * compact, AI-friendly metadata: which pane, page, block, sketch tab, PDF page and
 * selected ids it is about, plus a cropped PNG with the marks burned in.
 */

import { getBlockSelection, getPdfViewState } from '../bridge/liveContext';
import type { PageBlock, PageItem, WorkspaceState } from '../types/model';
import { findBlockById, isColumnChild } from '../utils/pageBlocks';
import { canvasView, isCanvas } from '../utils/sketchTabs';
import type { NoteAnchor, NoteBlockHit } from './notesTypes';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type MarkTool = 'pen' | 'arrow' | 'box';
export type MarkPoint = [number, number];

/** A mark drawn on the capture overlay, in window CSS pixels */
export type CaptureMark =
  | { kind: 'pen'; color: string; points: MarkPoint[] }
  | { kind: 'arrow' | 'box'; color: string; from: MarkPoint; to: MarkPoint };

export const MARK_COLORS = ['#ff3b45', '#ffb020', '#20b8ff'] as const;

interface ContextInput {
  state: WorkspaceState;
  activeSketchTabs: Record<string, string>;
  /** Popped-out diagram/sketch, when one is open */
  lightbox?: { pageId: string; blockId: string; paneId?: string } | null;
}

function blockTitle(block: PageBlock): string | undefined {
  if (isCanvas(block) || block.type === 'toggle') return block.title || undefined;
  if (block.type === 'markdown') {
    const clean = (l: string) =>
      l
        .replace(/^#+\s*/, '')
        .replace(/\[\[([^\]|]+)(\|[^\]]*)?\]\]/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/[*_`>]/g, '')
        .trim();
    const lines = block.content.split('\n');
    const heading = lines.find((l) => /^#{1,6}\s+\S/.test(l));
    const line = clean(heading ?? '') || lines.map(clean).find(Boolean);
    if (!line) return undefined;
    return line.length > 60 ? `${line.slice(0, 57)}...` : line;
  }
  return undefined;
}

function intersect(a: Rect, b: DOMRect): number {
  const x1 = Math.max(a.x, b.left);
  const y1 = Math.max(a.y, b.top);
  const x2 = Math.min(a.x + a.width, b.right);
  const y2 = Math.min(a.y + a.height, b.bottom);
  if (x2 <= x1 || y2 <= y1) return 0;
  return (x2 - x1) * (y2 - y1);
}

/** Fills in block-level details (title, type, sketch tab, selection) for the primary block */
function describeBlock(
  input: ContextInput,
  page: PageItem,
  blockId: string,
  paneId?: string
): Pick<NoteAnchor, 'liveScene' | 'blockId' | 'blockType' | 'blockTitle' | 'sketchTabId' | 'sketchTabTitle' | 'selectedIds' | 'inColumn'> {
  const block = findBlockById(page.blocks, blockId);
  if (!block) return { blockId };
  const out: ReturnType<typeof describeBlock> = {
    blockId,
    blockType: block.type,
    inColumn: isColumnChild(page.blocks, block.id),
    blockTitle: blockTitle(block),
  };
  if (isCanvas(block)) {
    const view = canvasView(block, input.activeSketchTabs[block.id]);
    out.blockType = view.type;
    if (view.type === 'scene') out.liveScene = liveSceneView(block.id, paneId, input.lightbox?.blockId === block.id);
    out.sketchTabId = view.activeTab.id;
    out.sketchTabTitle = view.activeTab.title;
  }
  const sel = getBlockSelection(block.id);
  if (sel && sel.ids.length > 0) out.selectedIds = sel.ids.slice(0, 40);
  return out;
}

function pageOfElement(input: ContextInput, el: Element): { page: PageItem; paneId?: string } | null {
  const paneEl = el.closest<HTMLElement>('[data-pane-id]');
  const pageId = paneEl?.dataset.pageId;
  const page = pageId ? input.state.pages[pageId] : undefined;
  if (!page) return null;
  return { page, paneId: paneEl?.dataset.paneId };
}

function pdfPageFor(el: Element | null, pageId: string): number | undefined {
  const sheet = el?.closest<HTMLElement>('[data-pdf-page]');
  const n = sheet ? parseInt(sheet.dataset.pdfPage ?? '', 10) : NaN;
  if (Number.isFinite(n)) return n;
  return getPdfViewState(pageId)?.currentPage;
}

/** Highlighted text in the app (outside inputs), with the block it lives in */
export function readTextSelection(input: ContextInput): { text: string; rect: Rect; anchor: NoteAnchor | null } | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const text = sel.toString().trim();
  if (!text) return null;
  const range = sel.getRangeAt(0);
  const node = range.commonAncestorContainer;
  const el = node instanceof Element ? node : node.parentElement;
  if (!el || !el.closest('.app-shell')) return null;
  if (el.closest('input, textarea, [contenteditable="true"]')) return null;

  const r = range.getBoundingClientRect();
  const rect: Rect = { x: r.left, y: r.top, width: r.width, height: r.height };

  const owner = pageOfElement(input, el);
  let anchor: NoteAnchor | null = null;
  if (owner) {
    anchor = { paneId: owner.paneId, pageId: owner.page.id, pageTitle: owner.page.title };
    if (owner.page.pdf) {
      anchor.blockType = 'pdf';
      anchor.pdfPage = pdfPageFor(el, owner.page.id);
    } else {
      const blockEl = el.closest<HTMLElement>('[data-block-id]');
      if (blockEl?.dataset.blockId) {
        Object.assign(anchor, describeBlock(input, owner.page, blockEl.dataset.blockId, owner.paneId));
        const source = findBlockById(owner.page.blocks, blockEl.dataset.blockId);
        if (source?.type === 'markdown' && text.length <= 4000) {
          const prefix = range.cloneRange();
          prefix.selectNodeContents(blockEl);
          prefix.setEnd(range.startContainer, range.startOffset);
          const parts = source.content.split(text);
          if (parts.length === (blockEl.textContent ?? '').split(text).length && parts.length > 1) {
            const occurrence = prefix.toString().split(text).length;
            anchor.textOffset = parts.slice(0, occurrence).join(text).length;
          }
        }
      }
      // A highlight across blocks is answered where it ends, after everything it refers to.
      const across = selectedBlocks(range, el, owner.page);
      if (across.length) {
        const last = across.pop()!;
        Object.assign(anchor, describeBlock(input, owner.page, last.blockId, owner.paneId));
        anchor.hits = [last, ...across];
      }
    }
  }
  return { text: text.length > 4000 ? `${text.slice(0, 4000)}...` : text, rect, anchor };
}

const isClosedToggle = (el: HTMLElement) =>
  el.querySelector('.toggle-summary')?.getAttribute('aria-expanded') === 'false';

/** The leaf blocks a highlight runs through, each with its own part of the text */
function selectedBlocks(range: Range, root: Element, page: PageItem): NoteBlockHit[] {
  const hits: NoteBlockHit[] = [];
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-block-id]'))) {
    if (!range.intersectsNode(el)) continue;
    const block = findBlockById(page.blocks, el.dataset.blockId!);
    if (!block || block.type === 'columns' || block.type === 'toggle') continue;
    const part = document.createRange();
    part.selectNodeContents(el);
    if (part.compareBoundaryPoints(Range.START_TO_START, range) < 0) part.setStart(range.startContainer, range.startOffset);
    if (part.compareBoundaryPoints(Range.END_TO_END, range) > 0) part.setEnd(range.endContainer, range.endOffset);
    const text = part.toString().trim();
    // A highlight that ends at the very start of a block selected nothing in it.
    if (text) hits.push({
      pageId: page.id, blockId: block.id, blockType: block.type, title: blockTitle(block), text: text.slice(0, 2000), coverage: 0,
    });
  }
  const total = hits.reduce((n, hit) => n + hit.text!.length, 0);
  return hits.map(hit => ({ ...hit, coverage: Math.round(hit.text!.length / total * 100) / 100 }));
}

/** Which panes / pages / blocks the region covers, the largest overlap first */
export function anchorForRegion(input: ContextInput, region: Rect): NoteAnchor | null {
  const area = Math.max(1, region.width * region.height);

  // Inside the popped-out diagram/sketch: that block is what the capture is about
  const dlg = document.querySelector<HTMLDialogElement>('dialog.diagram-lightbox[open]');
  if (input.lightbox && dlg && intersect(region, dlg.getBoundingClientRect()) > 0) {
    const page = input.state.pages[input.lightbox.pageId];
    if (page) {
      const described = describeBlock(input, page, input.lightbox.blockId);
      return {
        ...(input.lightbox.paneId ? { paneId: input.lightbox.paneId } : {}),
        pageId: page.id,
        pageTitle: page.title,
        ...described,
      };
    }
  }

  // Pane with the largest overlap decides the page
  let bestPane: { el: HTMLElement; cov: number } | null = null;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('.app-shell [data-pane-id]'))) {
    const cov = intersect(region, el.getBoundingClientRect()) / area;
    if (cov > 0 && (!bestPane || cov > bestPane.cov)) bestPane = { el, cov };
  }

  const hits: NoteBlockHit[] = [];
  let hitPane: HTMLElement | null = null;
  let bestCoverage = 0;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('.app-shell [data-block-id]'))) {
    const blockId = el.dataset.blockId;
    if (!blockId) continue;
    // A long block can extend behind another pane. Only visible pixels are selectable.
    const pane = el.closest<HTMLElement>('[data-pane-id]');
    const clip = (el.closest('.pane-body') ?? pane)?.getBoundingClientRect();
    if (!clip) continue;
    const visible = {
      x: Math.max(region.x, clip.left),
      y: Math.max(region.y, clip.top),
      width: Math.min(region.x + region.width, clip.right) - Math.max(region.x, clip.left),
      height: Math.min(region.y + region.height, clip.bottom) - Math.max(region.y, clip.top),
    };
    const cov = intersect(visible, el.getBoundingClientRect()) / area;
    if (cov <= 0.01) continue;
    const owner = pageOfElement(input, el);
    if (!owner) continue;
    const block = findBlockById(owner.page.blocks, blockId);
    // Containers also cover the selection. Anchor to the actual content inside them.
    if (!block || block.type === 'columns' || (block.type === 'toggle' && !isClosedToggle(el))) continue;
    if (cov > bestCoverage) {
      bestCoverage = cov;
      hitPane = pane;
    }
    const duplicate = hits.find(h => h.blockId === blockId && h.pageId === owner.page.id);
    if (duplicate) {
      duplicate.coverage = Math.max(duplicate.coverage, cov);
      continue;
    }
    hits.push({
      pageId: owner.page.id,
      blockId,
      blockType: block.type,
      title: blockTitle(block),
      coverage: cov,
    });
  }
  hits.sort((a, b) => b.coverage - a.coverage);

  const primaryHit = hits[0];
  const paneEl = hitPane ?? bestPane?.el;
  const owner = paneEl ? pageOfElement(input, paneEl) : null;
  if (!owner) return null;

  const anchor: NoteAnchor = {
    paneId: owner.paneId,
    pageId: owner.page.id,
    pageTitle: owner.page.title,
  };

  if (owner.page.pdf) {
    anchor.blockType = 'pdf';
    // PDF page sheet with the largest overlap
    let bestSheet: { n: number; cov: number } | null = null;
    for (const sheet of Array.from(paneEl!.querySelectorAll<HTMLElement>('[data-pdf-page]'))) {
      const cov = intersect(region, sheet.getBoundingClientRect());
      const n = parseInt(sheet.dataset.pdfPage ?? '', 10);
      if (cov > 0 && Number.isFinite(n) && (!bestSheet || cov > bestSheet.cov)) bestSheet = { n, cov };
    }
    anchor.pdfPage = bestSheet?.n ?? getPdfViewState(owner.page.id)?.currentPage;
  } else if (primaryHit && primaryHit.pageId === owner.page.id) {
    Object.assign(anchor, describeBlock(input, owner.page, primaryHit.blockId, owner.paneId));
  }

  if (hits.length > 0) {
    // Round only after ranking so the primary block and its pane agree on close calls.
    anchor.hits = hits.slice(0, 8).map(hit => ({
      ...hit,
      coverage: Math.round(Math.min(1, hit.coverage) * 100) / 100,
    }));
  }
  return anchor;
}

/** What the reader is looking at: the popped-out canvas, else the active pane */
export function viewRect(): Rect | null {
  const el =
    document.querySelector<HTMLElement>('dialog.diagram-lightbox[open] .diagram-canvas-host') ??
    document.querySelector<HTMLElement>('dialog.diagram-lightbox[open]') ??
    document.querySelector<HTMLElement>('.app-shell .pane-shell.is-active') ??
    document.querySelector<HTMLElement>('.app-shell [data-pane-id]');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
}

/** The rendered Markdown inside the view, and the heading it sits under */
function visibleProse(block: Element, view: DOMRect): { title?: string; text?: string } {
  const prose = block.querySelector('.md-prose');
  if (!prose) return {};
  // Long lists and tables can run past the screen, so look at their rows.
  const rows = Array.from(prose.children).flatMap(el =>
    el.matches('ul, ol') ? Array.from(el.children) : el.querySelector('tr') ? Array.from(el.querySelectorAll('tr')) : [el]);
  let above: string | undefined;
  let title: string | undefined;
  const text: string[] = [];
  for (const el of rows) {
    const r = el.getBoundingClientRect();
    const content = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!content) continue;
    const heading = /^H[1-6]$/.test(el.tagName);
    if (r.bottom <= view.top + 4) {
      if (heading) above = content;
    } else if (r.top < view.bottom - 4) {
      if (heading && !title && !text.length) title = content;
      text.push(content);
    }
  }
  return { title: title ?? above, text: text.join('\n').slice(0, 1500) || undefined };
}

/** Blocks a reader can see in a pane, top to bottom. Closed toggles count, open ones are their contents. */
export function blocksOnScreen(pane: HTMLElement, page: PageItem, view?: Rect): NoteBlockHit[] {
  const clip = (pane.querySelector('.pane-body') ?? pane).getBoundingClientRect();
  const hits: NoteBlockHit[] = [];
  for (const el of Array.from(pane.querySelectorAll<HTMLElement>('[data-block-id]'))) {
    const block = findBlockById(page.blocks, el.dataset.blockId!);
    if (!block || block.type === 'columns') continue;
    if (block.type === 'toggle' && !isClosedToggle(el)) continue;
    const box = el.getBoundingClientRect();
    const visible = intersect(clip, box);
    if (!visible || (view && !intersect(view, box))) continue;
    const prose = block.type === 'markdown' ? visibleProse(el, clip) : {};
    // Only its margin is on screen.
    if (block.type === 'markdown' && !prose.text) continue;
    hits.push({
      pageId: page.id,
      blockId: block.id,
      blockType: block.type,
      title: prose.title ?? blockTitle(block),
      ...(prose.text ? { text: prose.text } : {}),
      coverage: Math.round(Math.min(1, visible / Math.max(1, clip.width * clip.height)) * 100) / 100,
    });
  }
  return hits;
}

/**
 * The page behind a question typed with nothing selected. The blocks on screen are context,
 * never a target, so the anchor lists them in `hits` and has no primary block.
 */
export function anchorForView(input: ContextInput, view: Rect): NoteAnchor | null {
  const seen = anchorForRegion(input, view);
  if (!seen) return null;
  const page = input.state.pages[seen.pageId];
  const anchor: NoteAnchor = {
    ...(seen.paneId ? { paneId: seen.paneId } : {}),
    pageId: seen.pageId,
    pageTitle: seen.pageTitle,
    ...(seen.blockType === 'pdf' ? { blockType: 'pdf', pdfPage: seen.pdfPage } : {}),
  };
  const describe = (hit: NoteBlockHit): NoteBlockHit => {
    const block = findBlockById(page.blocks, hit.blockId);
    if (!isCanvas(block)) return hit;
    const { type, activeTab } = canvasView(block, input.activeSketchTabs[block.id]);
    return { ...hit, blockType: type, tabId: activeTab.id, title: activeTab.title || hit.title };
  };

  // A popped-out canvas is the whole view.
  if (input.lightbox && seen.blockId && !seen.hits) {
    anchor.hits = [describe({ pageId: page.id, blockId: seen.blockId, blockType: seen.blockType ?? '', coverage: 1 })];
    return anchor;
  }

  const pane = seen.paneId && document.querySelector<HTMLElement>(`.app-shell [data-pane-id="${CSS.escape(seen.paneId)}"]`);
  if (!pane) return anchor;
  const hits = blocksOnScreen(pane, page, view).map(describe);
  if (hits.length > 0) anchor.hits = hits.slice(0, 12);
  return anchor;
}

/** Bounding box of every point of every mark */
export function marksBounds(marks: CaptureMark[]): Rect | null {
  const pts: MarkPoint[] = [];
  for (const m of marks) {
    if (m.kind === 'pen') pts.push(...m.points);
    else pts.push(m.from, m.to);
  }
  if (pts.length === 0) return null;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

export function padRect(r: Rect, pad: number): Rect {
  const x = Math.max(0, r.x - pad);
  const y = Math.max(0, r.y - pad);
  const right = Math.min(window.innerWidth, r.x + r.width + pad);
  const bottom = Math.min(window.innerHeight, r.y + r.height + pad);
  return { x, y, width: right - x, height: bottom - y };
}

/** Draws marks onto a 2D context; `toLocal` maps window CSS pixels to canvas pixels */
export function drawMarks(
  ctx: CanvasRenderingContext2D,
  marks: CaptureMark[],
  toLocal: (p: MarkPoint) => MarkPoint,
  scale: number
): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const m of marks) {
    ctx.strokeStyle = m.color;
    ctx.fillStyle = m.color;
    ctx.lineWidth = 3 * scale;
    if (m.kind === 'pen') {
      if (m.points.length === 0) continue;
      ctx.beginPath();
      const [x0, y0] = toLocal(m.points[0]);
      ctx.moveTo(x0, y0);
      if (m.points.length === 1) ctx.lineTo(x0 + 0.1, y0 + 0.1);
      for (const p of m.points.slice(1)) {
        const [x, y] = toLocal(p);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    } else if (m.kind === 'box') {
      const [x1, y1] = toLocal(m.from);
      const [x2, y2] = toLocal(m.to);
      ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    } else {
      const [x1, y1] = toLocal(m.from);
      const [x2, y2] = toLocal(m.to);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const head = 14 * scale;
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 7), y2 - head * Math.sin(angle - Math.PI / 7));
      ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 7), y2 - head * Math.sin(angle + Math.PI / 7));
      ctx.closePath();
      ctx.fill();
    }
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load screenshot'));
    img.src = src;
  });
}

// Let the browser encode large picks off the input event path.
function encodeCapture(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<string> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob) return reject(new Error('Could not encode capture'));
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    }, type, quality);
  });
}

/**
 * Crops a full-window screenshot (of `.app-shell`, whose top-left is `shellRect`) to the
 * region and burns the marks in at the screenshot's resolution. Output is capped at
 * ~1600px on the long side so note files stay small.
 */
export async function cropAndBurn(
  screenshot: string | HTMLCanvasElement,
  shellRect: DOMRect,
  region: Rect,
  marks: CaptureMark[]
): Promise<string> {
  const img = typeof screenshot === 'string' ? await loadImage(screenshot) : screenshot;
  const srcWidth = img instanceof HTMLImageElement ? img.naturalWidth : img.width;
  const scale = srcWidth / Math.max(1, shellRect.width);
  const sx = (region.x - shellRect.left) * scale;
  const sy = (region.y - shellRect.top) * scale;
  const sw = region.width * scale;
  const sh = region.height * scale;
  const cap = Math.min(1, 1600 / Math.max(sw, sh));
  const outScale = scale * cap;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw * cap));
  canvas.height = Math.max(1, Math.round(sh * cap));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available');
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  drawMarks(
    ctx,
    marks,
    ([x, y]) => [(x - region.x) * outScale, (y - region.y) * outScale],
    outScale
  );
  return encodeCapture(canvas, 'image/png');
}

/**
 * The whole window as a small JPEG (long side at most 1600px) with every pick outlined and
 * numbered and the marks burned in, so the AI can see where each pick sits when it needs to.
 */
export async function renderFullImage(
  shot: HTMLCanvasElement,
  shellRect: DOMRect,
  picks: Array<{ n: number; rect: Rect }>,
  marks: CaptureMark[]
): Promise<string> {
  const srcScale = shot.width / Math.max(1, shellRect.width);
  const cap = Math.min(1, 1600 / Math.max(shot.width, shot.height));
  const k = srcScale * cap;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(shot.width * cap));
  canvas.height = Math.max(1, Math.round(shot.height * cap));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available');
  ctx.drawImage(shot, 0, 0, canvas.width, canvas.height);
  const toLocal = ([x, y]: MarkPoint): MarkPoint => [(x - shellRect.left) * k, (y - shellRect.top) * k];
  drawMarks(ctx, marks, toLocal, k);
  ctx.font = `600 ${Math.max(11, Math.round(13 * k))}px system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  for (const p of picks) {
    const [x, y] = toLocal([p.rect.x, p.rect.y]);
    const w = p.rect.width * k;
    const h = p.rect.height * k;
    ctx.strokeStyle = '#ff3b45';
    ctx.lineWidth = Math.max(1.5, 2 * k);
    ctx.strokeRect(x, y, w, h);
    const r = Math.max(8, 10 * k);
    const bx = Math.max(r, x);
    const by = Math.max(r, y);
    ctx.fillStyle = '#ff3b45';
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(p.n), bx, by + 0.5);
  }
  return encodeCapture(canvas, 'image/jpeg', 0.8);
}
