import type { ColumnsBlock, LeafBlock, PageBlock } from '../types/model';

/** Returns all leaf blocks (markdown, diagram, sketch) in reading order, including inside columns. */
export function flattenLeafBlocks(blocks: PageBlock[]): LeafBlock[] {
  const out: LeafBlock[] = [];
  for (const b of blocks) {
    if (b.type === 'columns') {
      for (const col of b.columns) {
        for (const inner of col) out.push(inner);
      }
    } else {
      out.push(b);
    }
  }
  return out;
}

/** Finds any block by ID, whether top-level or nested inside a ColumnsBlock. */
export function findBlockById(blocks: PageBlock[], blockId: string): PageBlock | undefined {
  for (const b of blocks) {
    if (b.id === blockId) return b;
    if (b.type === 'columns') {
      for (const col of b.columns) {
        const hit = col.find((inner) => inner.id === blockId);
        if (hit) return hit;
      }
    }
  }
  return undefined;
}

/** Immutably maps over every leaf block (top-level and inside columns), preserving reference equality when unchanged. */
export function mapLeafBlocks(blocks: PageBlock[], fn: (block: LeafBlock) => LeafBlock): PageBlock[] {
  let changed = false;
  const next = blocks.map((b) => {
    if (b.type === 'columns') {
      let colChanged = false;
      const nextCols = b.columns.map((col) => {
        let innerChanged = false;
        const nextCol = col.map((inner) => {
          const updated = fn(inner);
          if (updated !== inner) innerChanged = true;
          return updated;
        });
        if (innerChanged) colChanged = true;
        return innerChanged ? nextCol : col;
      });
      if (colChanged) {
        changed = true;
        return { ...b, columns: nextCols };
      }
      return b;
    }
    const updated = fn(b);
    if (updated !== b) changed = true;
    return updated;
  });
  return changed ? next : blocks;
}

/** Replaces a single leaf block (top-level or inside a column) with one or more blocks. */
export function replaceLeafBlock(
  blocks: PageBlock[],
  blockId: string,
  replacement: PageBlock[]
): PageBlock[] {
  const leafReplacement = flattenLeafBlocks(replacement);
  let changed = false;
  const out: PageBlock[] = [];

  for (const b of blocks) {
    if (b.id === blockId) {
      changed = true;
      out.push(...replacement);
    } else if (b.type === 'columns') {
      let colChanged = false;
      const nextCols = b.columns.map((col) => {
        if (!col.some((inner) => inner.id === blockId)) return col;
        colChanged = true;
        return col.flatMap((inner) => (inner.id === blockId ? leafReplacement : [inner]));
      });
      if (colChanged) {
        changed = true;
        out.push({ ...b, columns: nextCols });
      } else {
        out.push(b);
      }
    } else {
      out.push(b);
    }
  }

  return changed ? out : blocks;
}

/** Deletes a block by ID (either top-level or inside a column). */
export function deleteBlockById(blocks: PageBlock[], blockId: string): PageBlock[] {
  const out: PageBlock[] = [];
  for (const b of blocks) {
    if (b.id === blockId) continue;
    if (b.type === 'columns') {
      const nextCols = b.columns.map((col) => col.filter((inner) => inner.id !== blockId));
      out.push({ ...b, columns: nextCols });
    } else {
      out.push(b);
    }
  }
  return out;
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

/** Re-assigns fresh IDs to a cloned PageBlock tree (used by duplicatePage). */
export function reindexClonedBlocks(blocks: PageBlock[], prefix: string): PageBlock[] {
  let n = 0;
  return blocks.map((b) => {
    const id = `blk-${prefix}-${n++}`;
    if (b.type === 'columns') {
      const cols: ColumnsBlock = {
        ...b,
        id,
        columns: b.columns.map((col) =>
          col.map((inner) => ({
            ...inner,
            id: `blk-${prefix}-${n++}`,
          }))
        ),
      };
      return cols;
    }
    return { ...b, id };
  });
}
