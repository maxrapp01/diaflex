import type { PageItem, WorkspaceState } from '../types/model';
import { findBlockById } from './pageBlocks';
import { resolvePageRef } from './pageLinks';
import { isCanvas, getSketchTabData } from './sketchTabs';

/**
 * Page links that middle-click understands, anywhere in the app:
 * - any element with `data-page-link="<pageId>"` (sidebar rows, breadcrumbs, diagram drill nodes, picker rows)
 * - Markdown `[[wiki links]]`, rendered as `<a href="#page:<pageId>">`
 * - a linked element in a sketch's view-mode image (`[[Title]]` or `diaflex://<pageId>` on the shape)
 */
export function pageIdAtPoint(target: Element, x: number, y: number, state: WorkspaceState): string | null {
  const tagged = target.closest<HTMLElement>('[data-page-link]');
  if (tagged?.dataset.pageLink && state.pages[tagged.dataset.pageLink]) return tagged.dataset.pageLink;

  const anchor = target.closest<HTMLAnchorElement>('a[href^="#page:"]');
  if (anchor) {
    const id = decodeURIComponent((anchor.getAttribute('href') ?? '').slice('#page:'.length));
    return state.pages[id] ? id : null;
  }

  if (target instanceof HTMLImageElement && target.classList.contains('sketch-canvas-img')) {
    return sketchLinkAt(target, x, y, state);
  }
  return null;
}

interface LinkedEl {
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  link?: string | null;
  isDeleted?: boolean;
}

export function parseSketchLink(raw: string): string | null {
  const s = raw.trim();
  if (s.startsWith('diaflex://')) {
    try { return decodeURIComponent(s.slice('diaflex://'.length)); } catch { return null; }
  }
  const wiki = s.match(/^\[\[(.+)\]\]$/);
  return wiki ? wiki[1].trim() : null;
}

/** Sketch view mode is a rendered image: map the point into scene space and find a linked element there */
function sketchLinkAt(img: HTMLImageElement, x: number, y: number, state: WorkspaceState): string | null {
  const lightbox = img.closest<HTMLElement>('dialog.diagram-lightbox');
  const blockId = img.closest<HTMLElement>('[data-block-id]')?.dataset.blockId ?? lightbox?.dataset.blockId;
  const pageId = img.closest<HTMLElement>('[data-page-id]')?.dataset.pageId ?? lightbox?.dataset.pageId;
  const page: PageItem | undefined = pageId ? state.pages[pageId] : undefined;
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
  const els = (getSketchTabData(block, img.dataset.sketchTabId).elements ?? []) as unknown as LinkedEl[];
  const hits = els.filter(
    (e) =>
      !e.isDeleted &&
      e.link &&
      sx >= Math.min(e.x, e.x + e.width) - 4 &&
      sx <= Math.max(e.x, e.x + e.width) + 4 &&
      sy >= Math.min(e.y, e.y + e.height) - 4 &&
      sy <= Math.max(e.y, e.y + e.height) + 4
  );
  hits.sort((a, b) => Math.abs(a.width * a.height) - Math.abs(b.width * b.height));
  for (const hit of hits) {
    const ref = parseSketchLink(hit.link!);
    if (!ref) continue;
    const target = state.pages[ref] ?? resolvePageRef(state.pages, ref, page.id);
    if (target) return target.id;
  }
  return null;
}
