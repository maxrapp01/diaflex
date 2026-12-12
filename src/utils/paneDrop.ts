import type { PaneLayoutMode, WorkspaceState } from '../types/model';

export const PAGE_DRAG_TYPE = 'application/x-diaflex-page';

export interface PaneDrop {
  mode: PaneLayoutMode;
  /** Index of the new slot in visual order. */
  index: number;
  /** Old slot indices in new order, -1 denotes a new pane. */
  order: number[];
}

// The layout picker supports a maximum of two rows and two columns.
// Preview exactly the same slot that will receive the drop.
export function planPaneDrop(
  state: Pick<WorkspaceState, 'panes' | 'layoutMode' | 'splitColRatio' | 'splitRowRatio'>,
  target: number, x: number, y: number
): PaneDrop | null {
  const { panes, layoutMode, splitColRatio, splitRowRatio } = state;
  const order = panes.map((_, i) => i);
  const empty = panes[target]?.pageId === null ? target : panes.findIndex((p) => p.pageId === null);
  if (empty >= 0) return { mode: layoutMode, index: empty, order };
  if (panes.length >= 4) return null;
  const right = x >= splitColRatio;
  const below = y >= splitRowRatio;
  if (panes.length === 1) {
    const rows = Math.min(y, 1 - y) < Math.min(x, 1 - x);
    const index = Number(rows ? below : right);
    return { mode: rows ? 'rows-2' : 'cols-2', index, order: index ? [0, -1] : [-1, 0] };
  }
  if (panes.length === 2) {
    const rows = layoutMode === 'rows-2';
    const split = Number(rows ? below : right);
    const index = split + Number(rows ? right : below);
    const mode = rows
      ? (split ? 'top-1-bottom-2' : 'top-2-bottom-1')
      : (split ? 'left-1-right-2' : 'left-2-right-1');
    order.splice(index, 0, -1);
    return { mode, index, order };
  }
  // Split the remaining full-width or full-height pane, keeping both other panes in place.
  const pair = (slot: number, after: boolean) => after ? [slot, -1] : [-1, slot];
  let grid: number[];
  if (layoutMode === 'left-1-right-2') {
    const [top, bottom] = pair(0, below);
    grid = [top, 1, bottom, 2];
  } else if (layoutMode === 'left-2-right-1') {
    const [top, bottom] = pair(2, below);
    grid = [0, top, 1, bottom];
  } else if (layoutMode === 'top-1-bottom-2') {
    grid = [...pair(0, right), 1, 2];
  } else {
    grid = [0, 1, ...pair(2, right)];
  }
  return { mode: 'grid-2x2', index: grid.indexOf(-1), order: grid };
}
