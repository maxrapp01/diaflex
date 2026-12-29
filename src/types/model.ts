export type NodeShape =
  | 'rect'
  | 'rounded'
  | 'actor'
  | 'stadium'
  | 'subroutine'
  | 'cylinder'
  | 'diamond'
  | 'hexagon'
  | 'circle'
  | 'double-circle'
  | 'parallelogram'
  | 'parallelogram-alt'
  | 'trapezoid'
  | 'trapezoid-alt'
  | 'asymmetric';

export type EdgeKind =
  | 'solid'
  | 'dashed'
  | 'dependency'
  | 'thick'
  | 'bidirectional'
  | 'circle'
  | 'cross'
  | 'open-solid'
  | 'open-dashed';

/**
 * Plain colour names. A colour never implies a shape (and vice versa): the shape says
 * what kind of thing a node is, the colour is a free second axis whose meaning each
 * diagram declares in its colour key (see DiagramData.legend).
 */
export type ColorName =
  | 'gray'
  | 'blue'
  | 'teal'
  | 'green'
  | 'yellow'
  | 'orange'
  | 'red'
  | 'purple';

/** What colours mean: per diagram (`DiagramData.legend`) or as the workspace default. */
export type ColorKey = Partial<Record<ColorName, string>>;

export type FlowDirection = 'TD' | 'LR' | 'BT' | 'RL';

export interface DiagramNode {
  id: string;
  label: string;
  shape: NodeShape;
  color: ColorName;
  x: number;
  y: number;
  width: number;
  height: number;
  subgraphId?: string;
  drillDownPageId?: string;
  note?: string;
}

export interface DiagramEdge {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
  label?: string;
  sourcePort?: 'n' | 's' | 'e' | 'w';
  targetPort?: 'n' | 's' | 'e' | 'w';
}

export interface DiagramSubgraph {
  lane?: boolean;
  id: string;
  title: string;
  color: ColorName;
  /** Dashed border: a loose / external / not-ours grouping; solid is the default */
  dashed?: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  parentId?: string;
  drillDownPageId?: string;
  direction?: FlowDirection;
}

export interface DiagramOverlay {
  anchor: string;
  elements: Record<string, unknown>[];
}

export interface DiagramData {
  sequence?: { autonumber: boolean };
  overlays?: DiagramOverlay[];
  direction: FlowDirection;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  subgraphs: DiagramSubgraph[];
  /**
   * Colour key: what each colour means in this diagram. Entries override the workspace
   * default key (WorkspaceState.colorKey) one colour at a time; the rest are inherited.
   */
  legend?: ColorKey;
  /** Optional, per-diagram meanings for arrow styles. */
  edgeLegend?: Partial<Record<EdgeKind, string>>;
}

export interface MarkdownBlock {
  id: string;
  type: 'markdown';
  content: string;
}

interface CanvasBase {
  mainTabTitle?: string;
  tabs?: CanvasTab[];
}

export interface DiagramBlock extends CanvasBase {
  id: string;
  type: 'diagram';
  title: string;
  height?: number;
  diagram: DiagramData;
}

export interface SketchData {
  /** Non-deleted Excalidraw scene elements serialized as plain JSON objects */
  elements: Record<string, unknown>[];
  /** Minimal persisted canvas preferences (background color, grid) */
  appState?: {
    viewBackgroundColor?: string;
    gridSize?: number | null;
    gridStep?: number;
  };
  /** IDs of binary image files referenced by image elements (stored in IndexedDB) */
  fileIds?: string[];
}

/** An extra drawing inside a sketch block, shown as a tab next to the main drawing */
export interface SketchTab {
  id: string;
  title: string;
  sketch: SketchData;
}

export interface SceneBlock extends CanvasBase {
  id: string;
  type: 'scene';
  title: string;
  height?: number;
  scene: import('../scene/scene').Scene;
}

export type CanvasTab = { id: string; title: string; scene: SceneBlock['scene'] } | SketchTab | { id: string; title: string; diagram: DiagramData };
export type CanvasBlock = DiagramBlock | SketchBlock | SceneBlock;

export interface SketchBlock extends CanvasBase {
  id: string;
  type: 'sketch';
  title: string;
  height?: number;
  /** The main (first) tab's drawing */
  sketch: SketchData;
}

export type LeafBlock = MarkdownBlock | CanvasBlock;

export interface ToggleBlock {
  id: string;
  type: 'toggle';
  title: string;
  /** The disclosure's open state belongs to the reader, separate from page content. */
  blocks: PageBlock[];
}

export type ColumnChild = LeafBlock | ToggleBlock;

export interface ColumnsBlock {
  id: string;
  type: 'columns';
  /** 2 or 3 side-by-side columns. A toggle may contain its own column layout. */
  columns: ColumnChild[][];
  /** Relative column width ratios summing to 1 (e.g. [0.5, 0.5]) */
  ratios?: number[];
}

export type PageBlock = ColumnChild | ColumnsBlock;

export interface PdfMetadata {
  /** IndexedDB key in `diaflex-pdf-files` */
  fileId: string;
  /** Original file name (e.g. "attention-is-all-you-need.pdf") */
  fileName: string;
  /** Total page count once loaded */
  pageCount?: number;
  /** File size in bytes */
  sizeBytes?: number;
  /** Last viewed 1-based page number */
  lastPage?: number;
}

export interface PageItem {
  id: string;
  title: string;
  parentId: string | null;
  order: number;
  icon?: string;
  blocks: PageBlock[];
  /** When present, this page renders as an interactive PDF reader pane */
  pdf?: PdfMetadata;
  createdAt: number;
  updatedAt: number;
}

export interface PaneItem {
  id: string;
  /** null = an empty pane that shows a page picker until a page is opened in it */
  pageId: string | null;
  /** When set, the pane focuses directly on a single diagram block inside the page */
  focusedBlockId?: string;
  /** Actual diagram ancestors, including shortcuts across the page tree. */
  diagramTrail?: { pageId: string; blockId: string; tabId: string }[];
  /** Sticky panes remain anchored in view and are never overwritten by tree navigation */
  sticky: boolean;
  /** Width in px when multi-pane is active */
  width: number;
  /** Per-pane navigation history for Back / Forward */
  history?: string[];
  historyIndex?: number;
  /** Distinguish two visits to the same page, including after a history branch. */
  historyKeys?: string[];
  /** Optional snapshots aligned with history, captured when leaving a visit. */
  historyViews?: (PaneHistoryView | null)[];
}

export interface PaneHistoryView {
  focusedBlockId?: string;
  diagramTrail?: PaneItem['diagramTrail'];
  canvas?: { pageId: string; blockId: string; tabId: string; lightbox: boolean };
}

/**
 * A drill-down whose parent and child are both on screen. The child pane is outlined in
 * `color` (the same ink used on the matching source badge).
 */
export interface DrillLink {
  color: string;
  index: number;
  parentPageId: string;
}

export type PaneLayoutMode =
  | 'single'
  | 'cols-2'
  | 'rows-2'
  | 'left-1-right-2'
  | 'left-2-right-1'
  | 'top-1-bottom-2'
  | 'top-2-bottom-1'
  | 'grid-2x2';

export interface ShelvedBranch {
  id: string;
  pages: Record<string, PageItem>;
  pin: number;
  /** Archive items have no expiry. */
  expires?: number;
}

export interface WorkspaceState {
  shelf?: ShelvedBranch[];
  pages: Record<string, PageItem>;
  panes: PaneItem[];
  activePaneId: string;
  layoutMode: PaneLayoutMode;
  /** Column split ratio (0.2 - 0.8) */
  splitColRatio: number;
  /** Row split ratio (0.2 - 0.8) */
  splitRowRatio: number;
  expandedPageIds: Record<string, boolean>;
  sidebarWidth: number;
  sidebarCollapsed: boolean;
  /** Workspace default colour key, inherited by every diagram unless it overrides a colour */
  colorKey?: ColorKey;
  /** Version 1 keeps the example team's key local to its diagrams. */
  colorKeyVersion?: 1;
  /** Top-level pages pinned to the top of the sidebar, in display order */
  pinnedPageIds?: string[];
  /** The one pane that middle-click (and Cmd/Ctrl+click) on a page link opens pages in */
  targetPaneId?: string | null;
}
