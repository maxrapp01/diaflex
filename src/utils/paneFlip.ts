import type { PaneLayoutMode, WorkspaceState } from '../types/model';

export type FlipAxis = 'horizontal' | 'vertical';

type Flip = [PaneLayoutMode, number[]];
const flips: Record<PaneLayoutMode, Partial<Record<FlipAxis, Flip>>> = {
  single: {},
  'cols-2': { horizontal: ['cols-2', [1, 0]] },
  'rows-2': { vertical: ['rows-2', [1, 0]] },
  'left-1-right-2': {
    horizontal: ['left-2-right-1', [1, 2, 0]],
    vertical: ['left-1-right-2', [0, 2, 1]],
  },
  'left-2-right-1': {
    horizontal: ['left-1-right-2', [2, 0, 1]],
    vertical: ['left-2-right-1', [1, 0, 2]],
  },
  'top-1-bottom-2': {
    horizontal: ['top-1-bottom-2', [0, 2, 1]],
    vertical: ['top-2-bottom-1', [1, 2, 0]],
  },
  'top-2-bottom-1': {
    horizontal: ['top-2-bottom-1', [1, 0, 2]],
    vertical: ['top-1-bottom-2', [2, 0, 1]],
  },
  'grid-2x2': {
    horizontal: ['grid-2x2', [1, 0, 3, 2]],
    vertical: ['grid-2x2', [2, 3, 0, 1]],
  },
};

export function flipPanes(state: WorkspaceState, axis: FlipAxis): WorkspaceState {
  const flip = flips[state.layoutMode][axis];
  if (!flip || flip[1].length !== state.panes.length) return state;
  const [layoutMode, order] = flip;
  return {
    ...state,
    layoutMode,
    panes: order.map((idx) => state.panes[idx]),
    splitColRatio: axis === 'horizontal' ? 1 - state.splitColRatio : state.splitColRatio,
    splitRowRatio: axis === 'vertical' ? 1 - state.splitRowRatio : state.splitRowRatio,
  };
}
