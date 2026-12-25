import type { DiagramData, PageItem } from '../types/model';
import { flattenLeafBlocks } from './pageBlocks.ts';
import { isCanvas, listCanvasTabs } from './sketchTabs.ts';

type Pages = Record<string, PageItem>;

export interface Found {
  page: string;
  pageId: string;
  /** Titles above the page, outermost first */
  path?: string;
  kind: 'page' | 'concept' | 'heading' | 'text';
  text?: string;
  blockId?: string;
  tabId?: string;
  /** Diagram node or subgraph */
  nodeId?: string;
  /** What the concept connects to on that diagram */
  relations?: string[];
  opens?: string;
}

const flat = (s: string) => s.replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim();
const plain = (s: string) => flat(s.replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, '$1').replace(/\[\[([^\]]+)\]\]/g, '$1')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/^\s*(?:[#>]+|[-+*]|\d+\.)\s+/gm, '').replace(/[*_`]/g, ''));
const clip = (s: string, n = 180) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const named = (page?: PageItem) => page && `${page.title} [${page.id}]`;

export function pagePath(pages: Pages, id: string): string[] {
  const out: string[] = [];
  const seen = new Set([id]);
  for (let p = pages[pages[id]?.parentId ?? '']; p && !seen.has(p.id); p = pages[p.parentId ?? '']) {
    seen.add(p.id);
    out.unshift(p.title);
  }
  return out;
}

/** The page and everything under it, in sidebar order, with depth */
export function subtree(pages: Pages, rootId: string): { page: PageItem; depth: number }[] {
  const children = new Map<string, PageItem[]>();
  for (const p of Object.values(pages)) {
    if (!p.parentId) continue;
    if (!children.has(p.parentId)) children.set(p.parentId, []);
    children.get(p.parentId)!.push(p);
  }
  const out: { page: PageItem; depth: number }[] = [];
  const seen = new Set<string>();
  const stack = pages[rootId] ? [{ page: pages[rootId], depth: 0 }] : [];
  while (stack.length) {
    const next = stack.pop()!;
    if (seen.has(next.page.id)) continue;
    seen.add(next.page.id);
    out.push(next);
    const below = (children.get(next.page.id) ?? []).sort((a, b) => b.order - a.order);
    for (const page of below) stack.push({ page, depth: next.depth + 1 });
  }
  return out;
}

const items = (data: DiagramData) => [
  ...data.nodes.map(n => ({ id: n.id, label: flat(n.label), opens: n.drillDownPageId })),
  ...data.subgraphs.map(s => ({ id: s.id, label: flat(s.title), opens: s.drillDownPageId })),
];

/** `-uses-> B` for each arrow out of a node, and `<-uses- A` for each arrow into it when asked */
function relationsOf(data: DiagramData, id: string, both: boolean) {
  const label = new Map(items(data).map(i => [i.id, i.label]));
  const out: string[] = [];
  for (const e of data.edges) {
    const verb = e.label ? flat(e.label) : '';
    if (e.source === id) out.push(`-${verb}-> ${label.get(e.target) ?? e.target}`);
    else if (both && e.target === id) out.push(`<-${verb}- ${label.get(e.source) ?? e.source}`);
  }
  return out;
}

/**
 * Searches titles, diagram concepts, headings and prose. Every word must occur in the same title,
 * concept or paragraph. The best place on each page comes first, with IDs ready for an edit.
 */
export function findInPages(pages: Pages, query: string, opts: { root?: string; limit?: number } = {}): { hits: Found[]; total: number } {
  const words = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!words.length) return { hits: [], total: 0 };
  const phrase = words.join(' ');
  const score = (text: string, base: number) => {
    const t = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!words.every(w => t.includes(w))) return 0;
    // Whole words beat fragments: "ray" is not "array".
    const whole = words.every(w => (' ' + t + ' ').includes(' ' + w + ' '));
    return base + (t === phrase ? 40 : t.startsWith(phrase + ' ') ? 20 : t.includes(phrase) ? 10 : 0) + (whole ? 25 : 0);
  };
  const scope = opts.root ? subtree(pages, opts.root).map(s => s.page) : Object.values(pages);
  const found: { hit: Found; score: number; at: number }[] = [];
  for (const page of scope) {
    const mine: { hit: Found; score: number; at: number }[] = [];
    const add = (points: number, hit: Omit<Found, 'page' | 'pageId'>) => {
      if (points) mine.push({ score: points, at: page.updatedAt ?? 0, hit: { page: page.title, pageId: page.id, ...hit } });
    };
    add(score(page.title, 60), { kind: 'page' });
    for (const block of flattenLeafBlocks(page.blocks)) {
      if (block.type === 'markdown') {
        for (const part of block.content.split(/\n\s*\n|\n(?=#{1,6}\s|\s*[-*]\s)/)) {
          const heading = /^#{1,6}\s/.test(part);
          const text = plain(part);
          add(score(text, heading ? 40 : 10), { kind: heading ? 'heading' : 'text', text: clip(text), blockId: block.id });
        }
      } else if (isCanvas(block)) {
        for (const tab of listCanvasTabs(block)) {
          const place = { blockId: block.id, tabId: tab.id };
          if ('diagram' in tab) {
            for (const item of items(tab.diagram)) {
              const points = score(item.label, 50);
              if (points) add(points, {
                kind: 'concept', text: item.label, ...place, nodeId: item.id,
                relations: relationsOf(tab.diagram, item.id, true).slice(0, 8),
                ...(item.opens && pages[item.opens] ? { opens: named(pages[item.opens]) } : {}),
              });
            }
          } else if ('sketch' in tab) {
            for (const el of tab.sketch.elements) {
              if (el.isDeleted || typeof el.text !== 'string') continue;
              add(score(el.text, 8), { kind: 'text', text: clip(flat(el.text)), ...place });
            }
          }
        }
      }
    }
    mine.sort((a, b) => b.score - a.score);
    found.push(...mine.slice(0, 2));
  }
  found.sort((a, b) => b.score - a.score || b.at - a.at);
  return {
    total: found.length,
    hits: found.slice(0, opts.limit ?? 12).map(({ hit }) => {
      const path = pagePath(pages, hit.pageId).join(' › ');
      return path ? { ...hit, path } : hit;
    }),
  };
}

/**
 * The concepts on every diagram under a page as short lines, so an agent can see what is mapped
 * without opening each diagram. `depth` limits how far down the page tree the concepts are listed.
 */
export function outlineDiagrams(pages: Pages, rootId: string, depth = Infinity): string[] {
  const out: string[] = [];
  for (const { page, depth: level } of subtree(pages, rootId)) {
    if (level > depth) continue;
    const pad = '  '.repeat(level);
    const tabs = flattenLeafBlocks(page.blocks).flatMap(block => !isCanvas(block) ? [] :
      listCanvasTabs(block).flatMap(tab => 'diagram' in tab ? [{ block, tab }] : []));
    out.push(`${pad}${page.title} [${page.id}]`);
    for (const { block, tab } of tabs) {
      out.push(`${pad}  # ${tab.title} [${block.id}/${tab.id}]`);
      for (const item of items(tab.diagram)) {
        const links = relationsOf(tab.diagram, item.id, false);
        out.push(`${pad}  ${item.id}: ${item.label}${links.length ? ' ' + links.join(', ') : ''}${
          item.opens && pages[item.opens] ? ` => ${item.opens}` : ''}`);
      }
    }
  }
  return out;
}

/** The deepest outline that still fits in `limit` lines. A large map is read a branch at a time. */
export function fitOutline(pages: Pages, rootId: string, limit = 250): { lines: string[]; hidden?: string } {
  const levels = Math.max(0, ...subtree(pages, rootId).map(s => s.depth));
  let lines: string[] = [];
  for (let depth = levels; depth >= 0; depth--) {
    lines = outlineDiagrams(pages, rootId, depth);
    if (lines.length <= limit) {
      return depth === levels ? { lines } : { lines, hidden: `Deeper pages are left out. Use mappings "<term>" or mappings --page <id>.` };
    }
  }
  return { lines: lines.slice(0, limit), hidden: `${lines.length - limit} more lines. Use mappings "<term>".` };
}
