import type { ColumnChild, LeafBlock, PageBlock } from '../types/model';

/** Reading order includes content in collapsed toggles, e.g. for export and link resolution. */
export function flattenLeafBlocks(blocks: PageBlock[]): LeafBlock[] {
  const out: LeafBlock[] = [];
  function visit(items: PageBlock[]) {
    for (const b of items) {
      if (b.type === 'columns') b.columns.forEach(visit);
      else if (b.type === 'toggle') visit(b.blocks);
      else out.push(b);
    }
  }
  visit(blocks);
  return out;
}

/** Columns cannot be directly nested. Preserve any toggles and their own layouts. */
export function asColumnChildren(blocks: PageBlock[]): ColumnChild[] {
  return blocks.flatMap((b) => b.type === 'columns' ? b.columns.flat() : [b]);
}

export function locateBlock(blocks: PageBlock[], blockId: string, inColumn = false):
  { block: PageBlock; siblings: PageBlock[]; inColumn: boolean } | undefined {
  for (const b of blocks) {
    if (b.id === blockId) return { block: b, siblings: blocks, inColumn };
    if (b.type === 'toggle') {
      const hit = locateBlock(b.blocks, blockId);
      if (hit) return hit;
    } else if (b.type === 'columns') {
      for (const col of b.columns) {
        const hit = locateBlock(col, blockId, true);
        if (hit) return hit;
      }
    }
  }
}

export function findBlockById(blocks: PageBlock[], blockId: string): PageBlock | undefined {
  return locateBlock(blocks, blockId)?.block;
}

export function isColumnChild(blocks: PageBlock[], blockId: string): boolean {
  return locateBlock(blocks, blockId)?.inColumn ?? false;
}

function mapStable<T>(items: T[], fn: (item: T) => T): T[] {
  const next = items.map(fn);
  return next.some((item, i) => item !== items[i]) ? next : items;
}

/** Keep unaffected arrays and blocks stable, including the path to an unchanged leaf. */
export function mapLeafBlocks(blocks: PageBlock[], fn: (block: LeafBlock) => LeafBlock): PageBlock[] {
  function mapChild(child: ColumnChild): ColumnChild {
    if (child.type !== 'toggle') return fn(child);
    const nested = mapLeafBlocks(child.blocks, fn);
    return nested === child.blocks ? child : { ...child, blocks: nested };
  }
  return mapStable(blocks, b => {
    if (b.type !== 'columns') return mapChild(b);
    const columns = mapStable(b.columns, col => mapStable(col, mapChild));
    return columns === b.columns ? b : { ...b, columns };
  });
}

/** Operate on the matching block's immediate siblings. Copy only ancestors of the change. */
export function editBlockList(
  blocks: PageBlock[],
  blockId: string,
  edit: (siblings: PageBlock[], index: number, inColumn: boolean) => PageBlock[],
  inColumn = false
): PageBlock[] {
  const index = blocks.findIndex(b => b.id === blockId);
  if (index >= 0) return edit(blocks, index, inColumn);
  return mapStable(blocks, b => {
    if (b.type === 'toggle') {
      const nested = editBlockList(b.blocks, blockId, edit);
      return nested === b.blocks ? b : { ...b, blocks: nested };
    }
    if (b.type === 'columns') {
      const columns = mapStable(b.columns, col => {
        const next = editBlockList(col, blockId, edit, true);
        return next === col ? col : asColumnChildren(next);
      });
      return columns === b.columns ? b : { ...b, columns };
    }
    return b;
  });
}

/** Replace any single block by ID, retaining its location within the tree. */
export function replaceLeafBlock(blocks: PageBlock[], blockId: string, replacement: PageBlock[]): PageBlock[] {
  return editBlockList(blocks, blockId, (siblings, index) => siblings.toSpliced(index, 1, ...replacement));
}

export function deleteBlockById(blocks: PageBlock[], blockId: string): PageBlock[] {
  return replaceLeafBlock(blocks, blockId, []);
}

/** Normalizes column width ratios to sum to 1 (clamped between 0.18 and 0.82). */
export function normalizeColumnRatios(count: number, ratios?: number[]): number[] {
  if (count <= 1) return [1];
  if (!ratios || ratios.length !== count || ratios.some((n) => !Number.isFinite(n) || n <= 0)) {
    return Array.from({ length: count }, () => 1 / count);
  }
  const sum = ratios.reduce((a, b) => a + b, 0);
  if (sum <= 0) return Array.from({ length: count }, () => 1 / count);
  return ratios.map((n) => Math.max(0.15, Math.min(0.85, n / sum)));
}

/** Re-assign fresh IDs to a cloned PageBlock tree (used by duplicatePage). */
export function reindexClonedBlocks(blocks: PageBlock[], prefix: string): PageBlock[] {
  let n = 0;
  const nextId = () => `blk-${prefix}-${n++}`;
  const cloneChild = (b: ColumnChild): ColumnChild => b.type === 'toggle'
    ? { ...b, id: nextId(), blocks: b.blocks.map(clone) }
    : { ...b, id: nextId() };
  const clone = (b: PageBlock): PageBlock => b.type === 'columns'
    ? { ...b, id: nextId(), columns: b.columns.map(col => col.map(cloneChild)) }
    : cloneChild(b);
  return blocks.map(clone);
}
