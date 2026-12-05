import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDownRight,
  Group,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import {
  COLOR_MAP,
  COLOR_NAMES,
  EDGE_MAP,
  SHAPE_MAP,
  statusColorHint,
  subgraphStyle,
} from '../grammar/visualGrammar';
import type {
  ColorKey,
  ColorName,
  DiagramData,
  DiagramEdge,
  DiagramNode,
  DiagramSubgraph,
  DrillLink,
  NodeShape,
} from '../types/model';
import { getShapePortOffset, ShapeSvg, type PortName } from './ShapeSvg';

export type SelectionState =
  | { kind: 'none' }
  | { kind: 'nodes'; ids: string[] }
  | { kind: 'edge'; id: string }
  | { kind: 'subgraph'; id: string };

interface DiagramCanvasProps {
  diagramId: string;
  diagram: DiagramData;
  editable: boolean;
  selection: SelectionState;
  onSelect: (next: SelectionState) => void;
  onChange: (updater: (prev: DiagramData) => DiagramData, recordHistory?: boolean) => void;
  onDrillDown: (targetPageId: string, newPane: boolean) => void;
  snapToGrid: boolean;
  marqueeMode: boolean;
  showMinimap: boolean;
  showLegend: boolean;
  /** Workspace default colour key; the diagram's own legend overrides it per colour */
  colorKey?: ColorKey;
  focused: boolean;
  wheelZoomEnabled?: boolean;
  wheelArmed?: boolean;
  onArmWheelZoom?: () => void;
  fitTrigger: number;
  zoomControl?: { dir: 'in' | 'out'; seq: number };
  onZoomChange?: (zoom: number) => void;
  pageNames: Record<string, string>;
  openDrillLinkMap?: Record<string, DrillLink>;
  hoveredLinkPageId?: string | null;
  onHoverLinkPage?: (pageId: string | null) => void;
}

const GRID_SIZE = 16;

function getPortPoint(node: DiagramNode, port: PortName): { x: number; y: number } {
  const offset = getShapePortOffset(node.shape, node.width, node.height, port);
  return { x: node.x + offset.x, y: node.y + offset.y };
}

function chooseBestPorts(src: DiagramNode, tgt: DiagramNode): { sp: PortName; tp: PortName } {
  const scx = src.x + src.width / 2;
  const scy = src.y + src.height / 2;
  const tcx = tgt.x + tgt.width / 2;
  const tcy = tgt.y + tgt.height / 2;
  const dx = tcx - scx;
  const dy = tcy - scy;

  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? { sp: 'e', tp: 'w' } : { sp: 'w', tp: 'e' };
  }
  return dy >= 0 ? { sp: 's', tp: 'n' } : { sp: 'n', tp: 's' };
}

function portDirection(port: PortName): { x: number; y: number } {
  if (port === 'e') return { x: 1, y: 0 };
  if (port === 'w') return { x: -1, y: 0 };
  if (port === 's') return { x: 0, y: 1 };
  return { x: 0, y: -1 };
}

function buildEdgePath(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  sp: PortName,
  tp: PortName
): { d: string; midX: number; midY: number } {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dist = Math.hypot(dx, dy);

  const d1 = portDirection(sp);
  const d2 = portDirection(tp);

  // Straight aligned connection in the forward direction: draw a true line segment so
  // short dashed edges never fold back on themselves or distort dash spacing.
  const isStraightHorizontal =
    ((sp === 'e' && tp === 'w' && dx > 0) || (sp === 'w' && tp === 'e' && dx < 0)) &&
    Math.abs(dy) < 0.5;
  const isStraightVertical =
    ((sp === 's' && tp === 'n' && dy > 0) || (sp === 'n' && tp === 's' && dy < 0)) &&
    Math.abs(dx) < 0.5;

  if (isStraightHorizontal || isStraightVertical) {
    return {
      d: `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`,
      midX: (p1.x + p2.x) / 2,
      midY: (p1.y + p2.y) / 2,
    };
  }

  // Forward connections cap control handle length proportionally so short Beziers
  // stay monotonic and never self-overlap; looping/backward edges keep a 36px bend.
  const forward = d1.x * dx + d1.y * dy > 0 && -(d2.x * dx + d2.y * dy) > 0;
  const c = forward
    ? Math.min(130, Math.max(8, dist * 0.4))
    : Math.max(36, Math.min(130, dist * 0.42));

  const c1 = { x: p1.x + d1.x * c, y: p1.y + d1.y * c };
  const c2 = { x: p2.x + d2.x * c, y: p2.y + d2.y * c };
  const d = `M ${p1.x} ${p1.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`;

  // Cubic Bezier midpoint at t = 0.5
  const midX = 0.125 * p1.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * p2.x;
  const midY = 0.125 * p1.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * p2.y;
  return { d, midX, midY };
}

function findDeepestSubgraphAt(
  cx: number,
  cy: number,
  subgraphs: DiagramSubgraph[]
): string | undefined {
  const containing = subgraphs.filter(
    (s) => cx >= s.x && cx <= s.x + s.width && cy >= s.y && cy <= s.y + s.height
  );
  if (containing.length === 0) return undefined;
  // Smallest area = deepest nested subgraph
  containing.sort((a, b) => a.width * a.height - b.width * b.height);
  return containing[0].id;
}

/**
 * One row of the colour key. `meaning` is this diagram's own entry; `inherited` is the
 * workspace default it falls back to. Clearing a diagram entry goes back to inheriting.
 */
const LegendEntry: React.FC<{
  color: ColorName;
  meaning: string;
  inherited: string;
  editable: boolean;
  onCommit: (meaning: string) => void;
}> = ({ color, meaning, inherited, editable, onCommit }) => {
  const [draft, setDraft] = useState(meaning);
  useEffect(() => setDraft(meaning), [meaning]);
  const spec = COLOR_MAP[color];
  const shown = (editable ? draft.trim() : meaning) || inherited;
  const fromWorkspace = !(editable ? draft.trim() : meaning) && Boolean(inherited);
  const hint = statusColorHint(color, shown);
  const title = editable
    ? fromWorkspace
      ? `${color}: "${inherited}" (workspace default). Type to override it in this diagram only.`
      : inherited
        ? `${color} in this diagram only. Clear it to go back to the workspace default ("${inherited}").`
        : `What does ${color} mean in this diagram?`
    : `${color}: ${shown}${fromWorkspace ? ' (workspace default)' : ''}`;
  return (
    <div className={`canvas-legend-row${fromWorkspace ? ' inherited' : ''}`} title={title}>
      <span className="canvas-legend-dot" style={{ background: spec.fill, borderColor: spec.stroke }} />
      {editable ? (
        <input
          className="canvas-legend-input"
          value={draft}
          placeholder={inherited || `${color} means…`}
          aria-label={`Meaning of ${color}`}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (draft.trim() !== meaning) onCommit(draft.trim());
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              setDraft(meaning);
              e.currentTarget.blur();
            }
          }}
        />
      ) : (
        <span className="canvas-legend-text">{shown}</span>
      )}
      {editable && hint && (
        <span className="canvas-legend-hint" title={hint} aria-label={hint}>
          <TriangleAlert size={11} />
        </span>
      )}
      {editable && !fromWorkspace && inherited && (
        <span className="canvas-legend-tag" title="Overrides the workspace default for this diagram">
          override
        </span>
      )}
    </div>
  );
};

export const DiagramCanvas: React.FC<DiagramCanvasProps> = ({
  diagramId,
  diagram,
  editable,
  selection,
  onSelect,
  onChange,
  onDrillDown,
  snapToGrid,
  marqueeMode,
  showMinimap,
  showLegend,
  colorKey,
  focused,
  wheelZoomEnabled = true,
  wheelArmed = false,
  onArmWheelZoom,
  fitTrigger,
  zoomControl,
  onZoomChange,
  pageNames,
  openDrillLinkMap,
  hoveredLinkPageId,
  onHoverLinkPage,
}) => {
  const uid = useId().replace(/:/g, '');
  const hostRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [view, setView] = useState({ x: 16, y: 16, zoom: 1 });
  const [isPanning, setIsPanning] = useState(false);
  const [spaceDown, setSpaceDown] = useState(false);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [editingEdgeId, setEditingEdgeId] = useState<string | null>(null);
  const [editingSgId, setEditingSgId] = useState<string | null>(null);
  const [inlineDraft, setInlineDraft] = useState('');
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({});
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [connecting, setConnecting] = useState<{
    sourceId: string;
    sourcePort: PortName;
    toX: number;
    toY: number;
  } | null>(null);

  const dragRef = useRef<
    | null
    | {
        mode: 'pan';
        pointerId: number;
        startClientX: number;
        startClientY: number;
        origX: number;
        origY: number;
        dragging: boolean;
      }
    | {
        mode: 'nodes';
        ids: string[];
        startX: number;
        startY: number;
        origPositions: Record<string, { x: number; y: number }>;
        recorded: boolean;
      }
    | {
        mode: 'resize-node';
        id: string;
        startX: number;
        startY: number;
        origW: number;
        origH: number;
        recorded: boolean;
      }
    | {
        mode: 'subgraph';
        id: string;
        startX: number;
        startY: number;
        origSgPos: Record<string, { x: number; y: number }>;
        origNodePos: Record<string, { x: number; y: number }>;
        recorded: boolean;
      }
    | {
        mode: 'resize-subgraph';
        id: string;
        startX: number;
        startY: number;
        origW: number;
        origH: number;
        recorded: boolean;
      }
    | {
        mode: 'marquee';
        startX: number;
        startY: number;
      }
    | {
        mode: 'connect';
        sourceId: string;
        sourcePort: PortName;
      }
  >(null);

  const selectedNodeIds = useMemo(
    () => (selection.kind === 'nodes' ? new Set(selection.ids) : new Set<string>()),
    [selection]
  );

  const nodeMap = useMemo(() => new Map(diagram.nodes.map((n) => [n.id, n])), [diagram.nodes]);

  const sortedSubgraphs = useMemo(() => {
    const depth = (s: DiagramSubgraph): number => {
      let d = 0;
      let cur = s.parentId;
      const seen = new Set([s.id]);
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        const p = diagram.subgraphs.find((x) => x.id === cur);
        if (!p) break;
        d++;
        cur = p.parentId;
      }
      return d;
    };
    return [...diagram.subgraphs].sort((a, b) => depth(a) - depth(b));
  }, [diagram.subgraphs]);

  const screenToCanvas = useCallback(
    (clientX: number, clientY: number) => {
      const rect = hostRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - view.x) / view.zoom,
        y: (clientY - rect.top - view.y) / view.zoom,
      };
    },
    [view]
  );

  const fitView = useCallback(() => {
    const host = hostRef.current;
    // Layout size: unlike getBoundingClientRect it is not skewed by a zoom / open animation
    const rect = host ? { width: host.clientWidth, height: host.clientHeight } : null;
    if (!rect || (diagram.nodes.length === 0 && diagram.subgraphs.length === 0)) {
      setView({ x: 24, y: 24, zoom: 1 });
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const n of diagram.nodes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.width);
      maxY = Math.max(maxY, n.y + n.height);
    }
    for (const s of diagram.subgraphs) {
      minX = Math.min(minX, s.x);
      minY = Math.min(minY, s.y);
      maxX = Math.max(maxX, s.x + s.width);
      maxY = Math.max(maxY, s.y + s.height);
    }

    const pad = 16;
    const bw = Math.max(100, maxX - minX);
    const bh = Math.max(80, maxY - minY);
    const zoom = Math.max(0.28, Math.min(1.25, Math.min((rect.width - pad * 2) / bw, (rect.height - pad * 2) / bh)));
    const x = Math.round((rect.width - bw * zoom) / 2 - minX * zoom);
    const y = Math.round((rect.height - bh * zoom) / 2 - minY * zoom);
    setView({ x, y, zoom });
  }, [diagram.nodes, diagram.subgraphs]);

  // Auto-fit on mount, diagram switch, and pane/canvas resize until the user manually pans or zooms
  const userMovedRef = useRef(false);
  const lastFittedIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastFittedIdRef.current !== diagramId) {
      userMovedRef.current = false;
      lastFittedIdRef.current = diagramId;
    }
    const el = hostRef.current;
    if (!el) return;
    const tryFit = () => {
      if (el.clientWidth > 40 && el.clientHeight > 40 && !userMovedRef.current) {
        fitView();
      }
    };
    tryFit();
    const ro = new ResizeObserver(tryFit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [diagramId, fitView]);

  useEffect(() => {
    if (fitTrigger > 0) {
      userMovedRef.current = false;
      fitView();
    }
  }, [fitTrigger]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    onZoomChange?.(view.zoom);
  }, [view.zoom, onZoomChange]);

  useEffect(() => {
    if (!zoomControl || zoomControl.seq === 0) return;
    userMovedRef.current = true;
    const rect = hostRef.current?.getBoundingClientRect();
    const cx = rect ? rect.width / 2 : 300;
    const cy = rect ? rect.height / 2 : 200;
    setView((prev) => {
      const factor = zoomControl.dir === 'in' ? 1.2 : 1 / 1.2;
      const nextZoom = Math.max(0.2, Math.min(2.5, prev.zoom * factor));
      const worldX = (cx - prev.x) / prev.zoom;
      const worldY = (cy - prev.y) / prev.zoom;
      return {
        zoom: nextZoom,
        x: cx - worldX * nextZoom,
        y: cy - worldY * nextZoom,
      };
    });
  }, [zoomControl]);

  // Spacebar pan cursor
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        setSpaceDown(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceDown(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const wheelZoomEnabledRef = useRef(wheelZoomEnabled);
  wheelZoomEnabledRef.current = wheelZoomEnabled;

  // Native non-passive wheel listener: zooms when Auto-Zoom is ON, canvas is clicked/armed,
  // focused, or Cmd/Ctrl is held; otherwise lets the wheel scroll the page smoothly.
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => {
      if (!wheelZoomEnabledRef.current && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      userMovedRef.current = true;
      const rect = el.getBoundingClientRect();
      const pointerX = e.clientX - rect.left;
      const pointerY = e.clientY - rect.top;
      // Smooth proportional zoom factor (works cleanly for both mouse wheel & trackpad pinch/scroll)
      const delta = Math.max(-120, Math.min(120, e.deltaY));
      const factor = Math.exp(-delta * 0.0022);
      setView((prev) => {
        const nextZoom = Math.max(0.18, Math.min(3, prev.zoom * factor));
        const wx = (pointerX - prev.x) / prev.zoom;
        const wy = (pointerY - prev.y) / prev.zoom;
        return { zoom: nextZoom, x: pointerX - wx * nextZoom, y: pointerY - wy * nextZoom };
      });
    };
    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', onNativeWheel);
  }, []);

  const snapVal = (v: number) => (snapToGrid ? Math.round(v / GRID_SIZE) * GRID_SIZE : Math.round(v));

  const onCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const isBackground = e.target === e.currentTarget || (e.target as SVGElement).dataset.canvasBg === '1';

    // In View mode, dragging anywhere on the canvas smoothly pans (zero accidental edits)
    if (!editable) {
      if (e.button === 0 || e.button === 1) {
        e.preventDefault();
        dragRef.current = {
          mode: 'pan',
          pointerId: e.pointerId,
          startClientX: e.clientX,
          startClientY: e.clientY,
          origX: view.x,
          origY: view.y,
          dragging: false,
        };
      }
      return;
    }

    // Box marquee select when Shift is held or Marquee tool is active on background
    if (e.button === 0 && isBackground && (e.shiftKey || marqueeMode) && !spaceDown && !e.altKey) {
      const pt = screenToCanvas(e.clientX, e.clientY);
      e.currentTarget.setPointerCapture(e.pointerId);
      onSelect({ kind: 'none' });
      dragRef.current = { mode: 'marquee', startX: pt.x, startY: pt.y };
      setMarquee({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
      return;
    }

    // Default left-drag on empty canvas (or middle-click / Space+drag / Alt+drag) pans the graph!
    if (e.button === 1 || spaceDown || e.altKey || (e.button === 0 && isBackground)) {
      e.preventDefault();
      if (isBackground) onSelect({ kind: 'none' });
      dragRef.current = {
        mode: 'pan',
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: view.x,
        origY: view.y,
        dragging: false,
      };
      return;
    }
  };

  const onCanvasDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!editable) return;
    if (e.target !== e.currentTarget && (e.target as SVGElement).dataset.canvasBg !== '1') return;
    const pt = screenToCanvas(e.clientX, e.clientY);
    const spec = SHAPE_MAP.rect;
    const id = `n_${crypto.randomUUID().slice(0, 5)}`;
    const x = snapVal(pt.x - spec.defaultWidth / 2);
    const y = snapVal(pt.y - spec.defaultHeight / 2);
    const subgraphId = findDeepestSubgraphAt(pt.x, pt.y, diagram.subgraphs);

    onChange((prev) => ({
      ...prev,
      nodes: [
        ...prev.nodes,
        {
          id,
          label: 'New Step',
          shape: 'rect',
          color: 'gray',
          x,
          y,
          width: spec.defaultWidth,
          height: spec.defaultHeight,
          subgraphId,
        },
      ],
    }));
    onSelect({ kind: 'nodes', ids: [id] });
    setEditingNodeId(id);
    setInlineDraft('New Step');
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;

    if (drag.mode === 'pan') {
      const dx = e.clientX - drag.startClientX;
      const dy = e.clientY - drag.startClientY;
      if (!drag.dragging) {
        if (Math.hypot(dx, dy) < 3) return;
        drag.dragging = true;
        userMovedRef.current = true;
        try {
          e.currentTarget.setPointerCapture(drag.pointerId);
        } catch {}
        setIsPanning(true);
      }
      setView((prev) => ({
        ...prev,
        x: drag.origX + dx,
        y: drag.origY + dy,
      }));
      return;
    }

    const pt = screenToCanvas(e.clientX, e.clientY);

    if (drag.mode === 'marquee') {
      setMarquee({ x1: drag.startX, y1: drag.startY, x2: pt.x, y2: pt.y });
      return;
    }

    if (drag.mode === 'connect') {
      setConnecting({ sourceId: drag.sourceId, sourcePort: drag.sourcePort, toX: pt.x, toY: pt.y });
      return;
    }

    if (drag.mode === 'nodes') {
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      const shouldRecord = !drag.recorded;
      drag.recorded = true;

      // Smart alignment snap for single-node drag
      let snapDx = dx;
      let snapDy = dy;
      const nextGuides: { x?: number; y?: number } = {};

      if (drag.ids.length === 1) {
        const id = drag.ids[0];
        const orig = drag.origPositions[id];
        const node = nodeMap.get(id);
        if (orig && node) {
          let nx = snapVal(orig.x + dx);
          let ny = snapVal(orig.y + dy);
          const ncx = nx + node.width / 2;
          const ncy = ny + node.height / 2;

          for (const other of diagram.nodes) {
            if (other.id === id) continue;
            const ocx = other.x + other.width / 2;
            const ocy = other.y + other.height / 2;
            if (Math.abs(ncx - ocx) < 7) {
              nx = Math.round(ocx - node.width / 2);
              nextGuides.x = ocx;
            } else if (Math.abs(nx - other.x) < 6) {
              nx = other.x;
              nextGuides.x = other.x;
            }
            if (Math.abs(ncy - ocy) < 7) {
              ny = Math.round(ocy - node.height / 2);
              nextGuides.y = ocy;
            } else if (Math.abs(ny - other.y) < 6) {
              ny = other.y;
              nextGuides.y = other.y;
            }
          }
          snapDx = nx - orig.x;
          snapDy = ny - orig.y;
        }
      } else {
        snapDx = snapVal(dx);
        snapDy = snapVal(dy);
      }

      setGuides(nextGuides);
      const idSet = new Set(drag.ids);
      onChange(
        (prev) => ({
          ...prev,
          nodes: prev.nodes.map((n) => {
            if (!idSet.has(n.id)) return n;
            const orig = drag.origPositions[n.id];
            if (!orig) return n;
            const nx = Math.round(orig.x + snapDx);
            const ny = Math.round(orig.y + snapDy);
            const sg = findDeepestSubgraphAt(nx + n.width / 2, ny + n.height / 2, prev.subgraphs);
            return { ...n, x: nx, y: ny, subgraphId: sg };
          }),
        }),
        shouldRecord
      );
      return;
    }

    if (drag.mode === 'resize-node') {
      const shouldRecord = !drag.recorded;
      drag.recorded = true;
      const w = Math.max(76, snapVal(drag.origW + (pt.x - drag.startX)));
      const h = Math.max(40, snapVal(drag.origH + (pt.y - drag.startY)));
      onChange(
        (prev) => ({
          ...prev,
          nodes: prev.nodes.map((n) => (n.id === drag.id ? { ...n, width: w, height: h } : n)),
        }),
        shouldRecord
      );
      return;
    }

    if (drag.mode === 'subgraph') {
      const shouldRecord = !drag.recorded;
      drag.recorded = true;
      const dx = snapVal(pt.x - drag.startX);
      const dy = snapVal(pt.y - drag.startY);
      onChange(
        (prev) => ({
          ...prev,
          subgraphs: prev.subgraphs.map((s) =>
            drag.origSgPos[s.id]
              ? { ...s, x: drag.origSgPos[s.id].x + dx, y: drag.origSgPos[s.id].y + dy }
              : s
          ),
          nodes: prev.nodes.map((n) =>
            drag.origNodePos[n.id]
              ? { ...n, x: drag.origNodePos[n.id].x + dx, y: drag.origNodePos[n.id].y + dy }
              : n
          ),
        }),
        shouldRecord
      );
      return;
    }

    if (drag.mode === 'resize-subgraph') {
      const shouldRecord = !drag.recorded;
      drag.recorded = true;
      const w = Math.max(160, snapVal(drag.origW + (pt.x - drag.startX)));
      const h = Math.max(110, snapVal(drag.origH + (pt.y - drag.startY)));
      onChange(
        (prev) => ({
          ...prev,
          subgraphs: prev.subgraphs.map((s) =>
            s.id === drag.id ? { ...s, width: w, height: h } : s
          ),
        }),
        shouldRecord
      );
    }
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setIsPanning(false);
    setGuides({});

    if (drag.mode === 'marquee' && marquee) {
      const minX = Math.min(marquee.x1, marquee.x2);
      const maxX = Math.max(marquee.x1, marquee.x2);
      const minY = Math.min(marquee.y1, marquee.y2);
      const maxY = Math.max(marquee.y1, marquee.y2);
      setMarquee(null);
      if (maxX - minX > 6 || maxY - minY > 6) {
        const hits = diagram.nodes
          .filter(
            (n) =>
              n.x + n.width >= minX &&
              n.x <= maxX &&
              n.y + n.height >= minY &&
              n.y <= maxY
          )
          .map((n) => n.id);
        if (hits.length > 0) {
          onSelect({ kind: 'nodes', ids: hits });
        }
      }
      return;
    }

    if (drag.mode === 'connect') {
      const pt = screenToCanvas(e.clientX, e.clientY);
      setConnecting(null);
      const hitNode = diagram.nodes.find(
        (n) =>
          n.id !== drag.sourceId &&
          pt.x >= n.x - 10 &&
          pt.x <= n.x + n.width + 10 &&
          pt.y >= n.y - 10 &&
          pt.y <= n.y + n.height + 10
      );

      if (hitNode) {
        const edgeId = `e_${crypto.randomUUID().slice(0, 6)}`;
        onChange((prev) => ({
          ...prev,
          edges: [
            ...prev.edges,
            {
              id: edgeId,
              source: drag.sourceId,
              target: hitNode.id,
              kind: 'solid',
            },
          ],
        }));
        onSelect({ kind: 'edge', id: edgeId });
      } else {
        // Dropped onto empty canvas -> create a connected node right at cursor!
        const srcNode = nodeMap.get(drag.sourceId);
        if (srcNode && Math.hypot(pt.x - (srcNode.x + srcNode.width / 2), pt.y - (srcNode.y + srcNode.height / 2)) > 48) {
          const shape: NodeShape = 'rect';
          const spec = SHAPE_MAP[shape];
          const newId = `n_${crypto.randomUUID().slice(0, 5)}`;
          const edgeId = `e_${crypto.randomUUID().slice(0, 6)}`;
          const nx = snapVal(pt.x - spec.defaultWidth / 2);
          const ny = snapVal(pt.y - spec.defaultHeight / 2);
          const sgId = findDeepestSubgraphAt(pt.x, pt.y, diagram.subgraphs);

          onChange((prev) => ({
            ...prev,
            nodes: [
              ...prev.nodes,
              {
                id: newId,
                label: 'Next Step',
                shape,
                color: srcNode.color,
                x: nx,
                y: ny,
                width: spec.defaultWidth,
                height: spec.defaultHeight,
                subgraphId: sgId,
              },
            ],
            edges: [
              ...prev.edges,
              { id: edgeId, source: drag.sourceId, target: newId, kind: 'solid' },
            ],
          }));
          onSelect({ kind: 'nodes', ids: [newId] });
          setEditingNodeId(newId);
          setInlineDraft('Next Step');
        }
      }
    }
  };

  const startNodeDrag = (e: React.PointerEvent, node: DiagramNode) => {
    if (e.button !== 0 || spaceDown || e.altKey) return;

    // Cmd/Ctrl+Click on drillable node opens lower level in a new pane immediately (works in both View & Edit)!
    if ((e.metaKey || e.ctrlKey) && node.drillDownPageId) {
      e.stopPropagation();
      onDrillDown(node.drillDownPageId, true);
      return;
    }

    // In View mode, let pointerdown bubble to canvas pan so dragging never moves nodes accidentally
    if (!editable) return;
    e.stopPropagation();

    let nextIds: string[];
    if (e.shiftKey) {
      const set = new Set(selection.kind === 'nodes' ? selection.ids : []);
      if (set.has(node.id)) set.delete(node.id);
      else set.add(node.id);
      nextIds = Array.from(set);
      onSelect(nextIds.length > 0 ? { kind: 'nodes', ids: nextIds } : { kind: 'none' });
      return;
    } else if (selectedNodeIds.has(node.id)) {
      nextIds = selection.kind === 'nodes' ? selection.ids : [node.id];
    } else {
      nextIds = [node.id];
      onSelect({ kind: 'nodes', ids: nextIds });
    }

    const pt = screenToCanvas(e.clientX, e.clientY);
    const origPositions: Record<string, { x: number; y: number }> = {};
    for (const id of nextIds) {
      const n = nodeMap.get(id);
      if (n) origPositions[id] = { x: n.x, y: n.y };
    }
    svgRef.current?.setPointerCapture(e.pointerId);
    dragRef.current = {
      mode: 'nodes',
      ids: nextIds,
      startX: pt.x,
      startY: pt.y,
      origPositions,
      recorded: false,
    };
  };

  const startSubgraphDrag = (e: React.PointerEvent, sg: DiagramSubgraph) => {
    if (e.button !== 0 || spaceDown || e.altKey) return;
    if ((e.metaKey || e.ctrlKey) && sg.drillDownPageId) {
      e.stopPropagation();
      onDrillDown(sg.drillDownPageId, true);
      return;
    }
    if (!editable) return;
    e.stopPropagation();
    onSelect({ kind: 'subgraph', id: sg.id });
    const pt = screenToCanvas(e.clientX, e.clientY);

    // Collect subgraph + all descendant subgraphs + all member nodes
    const sgIds = new Set<string>([sg.id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const s of diagram.subgraphs) {
        if (s.parentId && sgIds.has(s.parentId) && !sgIds.has(s.id)) {
          sgIds.add(s.id);
          grew = true;
        }
      }
    }

    const origSgPos: Record<string, { x: number; y: number }> = {};
    for (const s of diagram.subgraphs) {
      if (sgIds.has(s.id)) origSgPos[s.id] = { x: s.x, y: s.y };
    }
    const origNodePos: Record<string, { x: number; y: number }> = {};
    for (const n of diagram.nodes) {
      if (n.subgraphId && sgIds.has(n.subgraphId)) origNodePos[n.id] = { x: n.x, y: n.y };
    }

    svgRef.current?.setPointerCapture(e.pointerId);
    dragRef.current = {
      mode: 'subgraph',
      id: sg.id,
      startX: pt.x,
      startY: pt.y,
      origSgPos,
      origNodePos,
      recorded: false,
    };
  };

  const startConnect = (e: React.PointerEvent, nodeId: string, port: PortName) => {
    e.stopPropagation();
    const pt = screenToCanvas(e.clientX, e.clientY);
    svgRef.current?.setPointerCapture(e.pointerId);
    dragRef.current = { mode: 'connect', sourceId: nodeId, sourcePort: port };
    setConnecting({ sourceId: nodeId, sourcePort: port, toX: pt.x, toY: pt.y });
  };

  // Multi-node alignment helpers
  const alignSelected = (mode: 'left' | 'cx' | 'right' | 'top' | 'cy' | 'bottom') => {
    if (selection.kind !== 'nodes' || selection.ids.length < 2) return;
    const selNodes = diagram.nodes.filter((n) => selectedNodeIds.has(n.id));
    if (selNodes.length < 2) return;

    const minX = Math.min(...selNodes.map((n) => n.x));
    const maxX = Math.max(...selNodes.map((n) => n.x + n.width));
    const midX = (minX + maxX) / 2;
    const minY = Math.min(...selNodes.map((n) => n.y));
    const maxY = Math.max(...selNodes.map((n) => n.y + n.height));
    const midY = (minY + maxY) / 2;

    onChange((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => {
        if (!selectedNodeIds.has(n.id)) return n;
        if (mode === 'left') return { ...n, x: Math.round(minX) };
        if (mode === 'cx') return { ...n, x: Math.round(midX - n.width / 2) };
        if (mode === 'right') return { ...n, x: Math.round(maxX - n.width) };
        if (mode === 'top') return { ...n, y: Math.round(minY) };
        if (mode === 'cy') return { ...n, y: Math.round(midY - n.height / 2) };
        return { ...n, y: Math.round(maxY - n.height) };
      }),
    }));
  };

  const groupSelectedIntoSubgraph = () => {
    if (selection.kind !== 'nodes' || selection.ids.length === 0) return;
    const selNodes = diagram.nodes.filter((n) => selectedNodeIds.has(n.id));
    if (selNodes.length === 0) return;

    const minX = Math.min(...selNodes.map((n) => n.x));
    const minY = Math.min(...selNodes.map((n) => n.y));
    const maxX = Math.max(...selNodes.map((n) => n.x + n.width));
    const maxY = Math.max(...selNodes.map((n) => n.y + n.height));
    const sgId = `sg_${crypto.randomUUID().slice(0, 5)}`;

    onChange((prev) => ({
      ...prev,
      subgraphs: [
        ...prev.subgraphs,
        {
          id: sgId,
          title: 'Group',
          color: 'gray',
          x: Math.round(minX - 24),
          y: Math.round(minY - 40),
          width: Math.max(180, Math.round(maxX - minX + 48)),
          height: Math.max(120, Math.round(maxY - minY + 64)),
        },
      ],
      nodes: prev.nodes.map((n) => (selectedNodeIds.has(n.id) ? { ...n, subgraphId: sgId } : n)),
    }));
    onSelect({ kind: 'subgraph', id: sgId });
  };

  const deleteSelectedNodes = () => {
    if (selection.kind !== 'nodes') return;
    onChange((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => !selectedNodeIds.has(n.id)),
      edges: prev.edges.filter((e) => !selectedNodeIds.has(e.source) && !selectedNodeIds.has(e.target)),
    }));
    onSelect({ kind: 'none' });
  };

  // Colour key rows. A meaning comes from this diagram's key, else the workspace default.
  // Reading: colours the diagram uses and that have a meaning. Editing: every colour it uses
  // (so a meaning can be filled in or overridden) plus any of its own entries (so they can
  // be cleared).
  const legendColors = useMemo(() => {
    const used = new Set<ColorName>();
    for (const n of diagram.nodes) used.add(n.color);
    for (const s of diagram.subgraphs) used.add(s.color);
    const explained = (c: ColorName) => Boolean(diagram.legend?.[c] || colorKey?.[c]);
    return COLOR_NAMES.filter((c) =>
      editable
        ? Boolean(diagram.legend?.[c]) || (used.has(c) && (c !== 'gray' || explained(c)))
        : explained(c) && used.has(c)
    );
  }, [diagram.nodes, diagram.subgraphs, diagram.legend, colorKey, editable]);

  // Minimap bounds
  const minimapBounds = useMemo(() => {
    if (!showMinimap || (diagram.nodes.length === 0 && diagram.subgraphs.length === 0)) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of diagram.nodes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.width);
      maxY = Math.max(maxY, n.y + n.height);
    }
    for (const s of diagram.subgraphs) {
      minX = Math.min(minX, s.x);
      minY = Math.min(minY, s.y);
      maxX = Math.max(maxX, s.x + s.width);
      maxY = Math.max(maxY, s.y + s.height);
    }
    return {
      minX: minX - 40,
      minY: minY - 40,
      w: Math.max(200, maxX - minX + 80),
      h: Math.max(140, maxY - minY + 80),
    };
  }, [showMinimap, diagram.nodes, diagram.subgraphs]);

  return (
    <div
      ref={hostRef}
      className="diagram-canvas-host"
      style={{ cursor: isPanning ? 'grabbing' : marqueeMode ? 'crosshair' : 'grab' }}
      onPointerDownCapture={() => onArmWheelZoom?.()}
    >
      {/* Multi-select floating alignment toolbar */}
      {selection.kind === 'nodes' && selection.ids.length >= 2 && (
        <div className="canvas-multi-bar" onMouseDown={(e) => e.stopPropagation()}>
          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', padding: '0 5px' }}>
            {selection.ids.length} selected
          </span>
          <button type="button" className="icon-btn" title="Align left" onClick={() => alignSelected('left')}>
            <AlignStartVertical size={13} />
          </button>
          <button type="button" className="icon-btn" title="Align center X" onClick={() => alignSelected('cx')}>
            <AlignCenterVertical size={13} />
          </button>
          <button type="button" className="icon-btn" title="Align right" onClick={() => alignSelected('right')}>
            <AlignEndVertical size={13} />
          </button>
          <div className="toolbar-sep" />
          <button type="button" className="icon-btn" title="Align top" onClick={() => alignSelected('top')}>
            <AlignStartHorizontal size={13} />
          </button>
          <button type="button" className="icon-btn" title="Align middle Y" onClick={() => alignSelected('cy')}>
            <AlignCenterHorizontal size={13} />
          </button>
          <button type="button" className="icon-btn" title="Align bottom" onClick={() => alignSelected('bottom')}>
            <AlignEndHorizontal size={13} />
          </button>
          <div className="toolbar-sep" />
          <button type="button" className="icon-btn" title="Wrap in subgraph" onClick={groupSelectedIntoSubgraph}>
            <Group size={13} />
          </button>
          <button type="button" className="icon-btn danger" title="Delete selected" onClick={deleteSelectedNodes}>
            <Trash2 size={13} />
          </button>
        </div>
      )}

      <svg
        ref={svgRef}
        width="100%"
        height="100%"
        onPointerDown={onCanvasPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onDoubleClick={onCanvasDoubleClick}
      >
        <defs>
          <pattern
            id={`grid-${uid}`}
            width={GRID_SIZE * view.zoom}
            height={GRID_SIZE * view.zoom}
            patternUnits="userSpaceOnUse"
            patternTransform={`translate(${view.x % (GRID_SIZE * view.zoom)}, ${view.y % (GRID_SIZE * view.zoom)})`}
          >
            <circle cx={1} cy={1} r={1} fill="var(--canvas-dot)" />
          </pattern>

          <marker id={`arrow-${uid}`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
            <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="var(--edge-stroke)" />
          </marker>
          <marker id={`arrow-sel-${uid}`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
            <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="var(--edge-selected)" />
          </marker>
          <marker id={`circle-${uid}`} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <circle cx="5" cy="5" r="3.4" fill="var(--bg-canvas)" stroke="var(--edge-stroke)" strokeWidth="1.6" />
          </marker>
          <marker id={`circle-sel-${uid}`} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <circle cx="5" cy="5" r="3.4" fill="var(--bg-canvas)" stroke="var(--edge-selected)" strokeWidth="1.6" />
          </marker>
          <marker id={`cross-${uid}`} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M 2 2 L 8 8 M 8 2 L 2 8" stroke="var(--danger)" strokeWidth="1.9" strokeLinecap="round" />
          </marker>
        </defs>

        {/* Background Grid */}
        <rect
          width="100%"
          height="100%"
          fill={snapToGrid ? `url(#grid-${uid})` : 'transparent'}
          data-canvas-bg="1"
        />

        <g transform={`translate(${view.x}, ${view.y}) scale(${view.zoom})`}>
          {/* 1. Subgraphs */}
          {sortedSubgraphs.map((sg) => {
            const spec = subgraphStyle(sg.color);
            const isSelected = selection.kind === 'subgraph' && selection.id === sg.id;
            const drillTitle = sg.drillDownPageId ? pageNames[sg.drillDownPageId] : undefined;
            const openLink = sg.drillDownPageId ? openDrillLinkMap?.[sg.drillDownPageId] : undefined;
            const isLinkPulsed = Boolean(openLink && hoveredLinkPageId === sg.drillDownPageId);

            return (
              <g
                key={sg.id}
                transform={`translate(${sg.x}, ${sg.y})`}
                onPointerEnter={() => {
                  if (openLink && sg.drillDownPageId) onHoverLinkPage?.(sg.drillDownPageId);
                }}
                onPointerLeave={() => {
                  if (openLink && sg.drillDownPageId) onHoverLinkPage?.(null);
                }}
                onPointerDown={(e) => startSubgraphDrag(e, sg)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (sg.drillDownPageId) {
                    onDrillDown(sg.drillDownPageId, e.metaKey || e.ctrlKey);
                  } else if (editable) {
                    setEditingSgId(sg.id);
                    setInlineDraft(sg.title);
                  }
                }}
              >
                {openLink && (
                  <rect
                    className={`drill-halo${isLinkPulsed ? ' is-hot' : ''}`}
                    x={-6}
                    y={-6}
                    width={sg.width + 12}
                    height={sg.height + 12}
                    rx={13}
                    stroke={openLink.color}
                  />
                )}
                <rect
                  x={0}
                  y={0}
                  width={sg.width}
                  height={sg.height}
                  rx={9}
                  fill={spec.fill}
                  stroke={isSelected ? 'var(--accent)' : spec.stroke}
                  strokeWidth={isSelected ? 2.2 : 1.3}
                  strokeDasharray={sg.dashed ? '6 4' : undefined}
                  style={{ cursor: editable ? 'move' : sg.drillDownPageId ? 'pointer' : 'grab' }}
                />

                {/* Subgraph Header Label */}
                <foreignObject x={8} y={6} width={Math.max(80, sg.width - (drillTitle ? 48 : 16))} height={26}>
                  {editingSgId === sg.id ? (
                    <input
                      autoFocus
                      value={inlineDraft}
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => e.stopPropagation()}
                      onChange={(e) => setInlineDraft(e.target.value)}
                      onBlur={() => {
                        onChange((prev) => ({
                          ...prev,
                          subgraphs: prev.subgraphs.map((s) =>
                            s.id === sg.id ? { ...s, title: inlineDraft.trim() || s.title } : s
                          ),
                        }));
                        setEditingSgId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                        if (e.key === 'Escape') setEditingSgId(null);
                      }}
                      style={{
                        width: '100%',
                        fontSize: 11.5,
                        fontWeight: 600,
                        padding: '1px 5px',
                        borderRadius: 4,
                        border: '1px solid var(--accent)',
                        background: 'var(--bg-pane)',
                        color: 'var(--text-primary)',
                        outline: 'none',
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        padding: '2px 7px',
                        borderRadius: 5,
                        background: spec.headerBg,
                        color: spec.text,
                        fontSize: 11,
                        fontWeight: 650,
                        letterSpacing: '0.02em',
                        maxWidth: '100%',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {sg.title}
                    </div>
                  )}
                </foreignObject>

                {/* Subgraph Drill-down badge */}
                {sg.drillDownPageId && (
                  <g
                    transform={`translate(${sg.width - (openLink ? 42 : 28)}, 7)`}
                    style={{ cursor: 'pointer' }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDrillDown(sg.drillDownPageId!, e.metaKey || e.ctrlKey);
                    }}
                  >
                    <title>{`Drill down → ${drillTitle ?? 'Subpage'} (Cmd+Click for new pane)`}</title>
                    <rect
                      width={openLink ? 35 : 21}
                      height={21}
                      rx={5}
                      fill={openLink ? openLink.color : 'var(--bg-elevated)'}
                      stroke={openLink ? openLink.color : 'var(--accent)'}
                      strokeWidth={1.2}
                    />
                    {openLink && (
                      <text
                        x={9}
                        y={14.5}
                        fill="#ffffff"
                        fontSize={11}
                        fontWeight={700}
                        textAnchor="middle"
                      >
                        {openLink.index}
                      </text>
                    )}
                    <g
                      transform={`translate(${openLink ? 17 : 4}, 4)`}
                      color={openLink ? '#ffffff' : 'var(--accent)'}
                    >
                      <ArrowDownRight size={13} />
                    </g>
                  </g>
                )}

                {/* Subgraph Resize Handle */}
                {isSelected && (
                  <rect
                    x={sg.width - 9}
                    y={sg.height - 9}
                    width={9}
                    height={9}
                    rx={2}
                    fill="var(--accent)"
                    style={{ cursor: 'nwse-resize' }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const pt = screenToCanvas(e.clientX, e.clientY);
                      svgRef.current?.setPointerCapture(e.pointerId);
                      dragRef.current = {
                        mode: 'resize-subgraph',
                        id: sg.id,
                        startX: pt.x,
                        startY: pt.y,
                        origW: sg.width,
                        origH: sg.height,
                        recorded: false,
                      };
                    }}
                  />
                )}
              </g>
            );
          })}

          {/* 2. Edges (paths only; label pills render in a top layer after nodes so no arrow or node clips them) */}
          {diagram.edges.map((edge: DiagramEdge) => {
            const src = nodeMap.get(edge.source);
            const tgt = nodeMap.get(edge.target);
            if (!src || !tgt) return null;

            const spec = EDGE_MAP[edge.kind] ?? EDGE_MAP.solid;
            const autoPorts = chooseBestPorts(src, tgt);
            const sp = edge.sourcePort ?? autoPorts.sp;
            const tp = edge.targetPort ?? autoPorts.tp;
            const p1 = getPortPoint(src, sp);
            const p2 = getPortPoint(tgt, tp);
            const { d } = buildEdgePath(p1, p2, sp, tp);
            const isSel = selection.kind === 'edge' && selection.id === edge.id;
            const strokeColor =
              edge.kind === 'cross' && !isSel
                ? 'var(--danger)'
                : isSel
                ? 'var(--edge-selected)'
                : 'var(--edge-stroke)';

            const endMarkerUrl =
              spec.endMarker === 'arrow'
                ? `url(#${isSel ? 'arrow-sel' : 'arrow'}-${uid})`
                : spec.endMarker === 'circle'
                ? `url(#${isSel ? 'circle-sel' : 'circle'}-${uid})`
                : spec.endMarker === 'cross'
                ? `url(#cross-${uid})`
                : undefined;

            const startMarkerUrl =
              spec.startMarker === 'arrow'
                ? `url(#${isSel ? 'arrow-sel' : 'arrow'}-${uid})`
                : undefined;

            return (
              <g
                key={edge.id}
                onPointerDown={(e) => {
                  if (!editable) return;
                  e.stopPropagation();
                  onSelect({ kind: 'edge', id: edge.id });
                }}
                onDoubleClick={(e) => {
                  if (!editable) return;
                  e.stopPropagation();
                  setEditingEdgeId(edge.id);
                  setInlineDraft(edge.label ?? '');
                }}
              >
                {/* Generous invisible hit path */}
                <path d={d} fill="none" stroke="transparent" strokeWidth={14} style={{ cursor: 'pointer' }} />
                <path
                  d={d}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isSel ? Math.max(spec.strokeWidth + 0.8, 2.4) : spec.strokeWidth}
                  strokeDasharray={spec.strokeDasharray}
                  markerStart={startMarkerUrl}
                  markerEnd={endMarkerUrl}
                  style={{ pointerEvents: 'none' }}
                />
              </g>
            );
          })}

          {/* 3. Live Connecting Preview Edge */}
          {connecting && nodeMap.get(connecting.sourceId) && (() => {
            const p1 = getPortPoint(nodeMap.get(connecting.sourceId)!, connecting.sourcePort);
            return (
              <line
                x1={p1.x}
                y1={p1.y}
                x2={connecting.toX}
                y2={connecting.toY}
                stroke="var(--accent)"
                strokeWidth={2}
                strokeDasharray="5 4"
                markerEnd={`url(#arrow-sel-${uid})`}
                style={{ pointerEvents: 'none' }}
              />
            );
          })()}

          {/* 4. Alignment Snap Guides */}
          {guides.x !== undefined && (
            <line
              x1={guides.x}
              y1={-4000}
              x2={guides.x}
              y2={4000}
              stroke="var(--accent)"
              strokeWidth={1 / view.zoom}
              strokeDasharray="4 3"
              opacity={0.7}
            />
          )}
          {guides.y !== undefined && (
            <line
              x1={-4000}
              y1={guides.y}
              x2={4000}
              y2={guides.y}
              stroke="var(--accent)"
              strokeWidth={1 / view.zoom}
              strokeDasharray="4 3"
              opacity={0.7}
            />
          )}

          {/* 5. Nodes */}
          {diagram.nodes.map((node) => {
            const colorSpec = COLOR_MAP[node.color] ?? COLOR_MAP.gray;
            const isSel = editable && selectedNodeIds.has(node.id);
            const isHovered = hoveredNodeId === node.id;
            const showPorts = editable && (isHovered || isSel || Boolean(connecting));
            const drillTitle = node.drillDownPageId ? pageNames[node.drillDownPageId] : undefined;
            const openLink = node.drillDownPageId ? openDrillLinkMap?.[node.drillDownPageId] : undefined;
            const isLinkPulsed = Boolean(openLink && hoveredLinkPageId === node.drillDownPageId);

            const padX =
              node.shape === 'subroutine'
                ? 14
                : node.shape === 'diamond' || node.shape === 'hexagon' || node.shape === 'parallelogram' || node.shape === 'parallelogram-alt'
                ? 18
                : 8;
            const padTop = node.shape === 'cylinder' ? 14 : 4;

            return (
              <g
                key={node.id}
                transform={`translate(${node.x}, ${node.y})`}
                onPointerEnter={() => {
                  setHoveredNodeId(node.id);
                  if (openLink && node.drillDownPageId) onHoverLinkPage?.(node.drillDownPageId);
                }}
                onPointerLeave={() => {
                  setHoveredNodeId((prev) => (prev === node.id ? null : prev));
                  if (openLink && node.drillDownPageId) onHoverLinkPage?.(null);
                }}
                onPointerDown={(e) => startNodeDrag(e, node)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (node.drillDownPageId) {
                    onDrillDown(node.drillDownPageId, e.metaKey || e.ctrlKey);
                  } else if (editable) {
                    setEditingNodeId(node.id);
                    setInlineDraft(node.label);
                  }
                }}
              >
                {/* Live Open Drill-Down Connection Halo */}
                {openLink && (
                  <rect
                    className={`drill-halo${isLinkPulsed ? ' is-hot' : ''}`}
                    x={-7}
                    y={-7}
                    width={node.width + 14}
                    height={node.height + 14}
                    rx={11}
                    stroke={openLink.color}
                  />
                )}

                {/* Selection Halo */}
                {isSel && (
                  <rect
                    x={-4}
                    y={-4}
                    width={node.width + 8}
                    height={node.height + 8}
                    rx={8}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth={1.6}
                    strokeDasharray="4 2"
                    style={{ pointerEvents: 'none' }}
                  />
                )}

                <g style={{ cursor: editable ? 'move' : node.drillDownPageId ? 'pointer' : 'grab' }}>
                  <ShapeSvg
                    shape={node.shape}
                    width={node.width}
                    height={node.height}
                    fill={colorSpec.fill}
                    stroke={isSel ? 'var(--accent)' : colorSpec.stroke}
                    strokeWidth={isSel ? 2.1 : 1.5}
                  />
                </g>

                {/* Node Label or Inline Rename Input */}
                <foreignObject
                  x={padX}
                  y={padTop}
                  width={Math.max(24, node.width - padX * 2)}
                  height={Math.max(20, node.height - padTop - 4)}
                >
                  <div
                    style={{
                      width: '100%',
                      height: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      textAlign: 'center',
                      color: colorSpec.text,
                      fontSize: 12.5,
                      fontWeight: 550,
                      lineHeight: 1.22,
                      overflowWrap: 'break-word',
                      wordBreak: 'normal',
                      whiteSpace: 'pre-line',
                      cursor: editingNodeId === node.id ? 'text' : editable ? 'move' : node.drillDownPageId ? 'pointer' : 'grab',
                      userSelect: editingNodeId === node.id ? 'text' : 'none',
                    }}
                  >
                    {editingNodeId === node.id ? (
                      <input
                        autoFocus
                        value={inlineDraft}
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => e.stopPropagation()}
                        onChange={(e) => setInlineDraft(e.target.value)}
                        onBlur={() => {
                          onChange((prev) => ({
                            ...prev,
                            nodes: prev.nodes.map((n) =>
                              n.id === node.id ? { ...n, label: inlineDraft.trim() || n.label } : n
                            ),
                          }));
                          setEditingNodeId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                          if (e.key === 'Escape') setEditingNodeId(null);
                        }}
                        style={{
                          width: '100%',
                          textAlign: 'center',
                          fontSize: 12,
                          fontWeight: 550,
                          padding: '2px 4px',
                          borderRadius: 4,
                          border: '1px solid var(--accent)',
                          background: 'var(--bg-pane)',
                          color: 'var(--text-primary)',
                          outline: 'none',
                        }}
                      />
                    ) : (
                      <span>{node.label}</span>
                    )}
                  </div>
                </foreignObject>

                {/* Drill-Down Indicator Badge */}
                {node.drillDownPageId && (
                  <g
                    transform={`translate(${node.width - (openLink ? 28 : 14)}, -9)`}
                    style={{ cursor: 'pointer' }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDrillDown(node.drillDownPageId!, e.metaKey || e.ctrlKey);
                    }}
                  >
                    <title>{`Drill down → ${drillTitle ?? 'Subpage'} (Double-click or Cmd+Click for new pane)`}</title>
                    <rect
                      width={openLink ? 34 : 20}
                      height={20}
                      rx={5}
                      fill={openLink ? openLink.color : 'var(--bg-elevated)'}
                      stroke={openLink ? openLink.color : 'var(--accent)'}
                      strokeWidth={1.3}
                    />
                    {openLink && (
                      <text
                        x={9}
                        y={14}
                        fill="#ffffff"
                        fontSize={11}
                        fontWeight={700}
                        textAnchor="middle"
                      >
                        {openLink.index}
                      </text>
                    )}
                    <g
                      transform={`translate(${openLink ? 17 : 3.5}, 3.5)`}
                      color={openLink ? '#ffffff' : 'var(--accent)'}
                    >
                      <ArrowDownRight size={13} />
                    </g>
                  </g>
                )}

                {/* 4 Connection Ports (drag to create edge or linked node) */}
                {showPorts &&
                  (['n', 's', 'w', 'e'] as PortName[]).map((port) => {
                    const { x, y } = getShapePortOffset(node.shape, node.width, node.height, port);
                    return (
                      <circle
                        key={port}
                        cx={x}
                        cy={y}
                        r={4.8}
                        fill="var(--bg-elevated)"
                        stroke="var(--accent)"
                        strokeWidth={1.6}
                        style={{ cursor: 'crosshair' }}
                        onPointerDown={(e) => startConnect(e, node.id, port)}
                      />
                    );
                  })}

                {/* Bottom-Right Resize Handle for single selected node */}
                {isSel && selection.kind === 'nodes' && selection.ids.length === 1 && (
                  <rect
                    x={node.width - 5}
                    y={node.height - 5}
                    width={9}
                    height={9}
                    rx={2}
                    fill="var(--accent)"
                    style={{ cursor: 'nwse-resize' }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const pt = screenToCanvas(e.clientX, e.clientY);
                      svgRef.current?.setPointerCapture(e.pointerId);
                      dragRef.current = {
                        mode: 'resize-node',
                        id: node.id,
                        startX: pt.x,
                        startY: pt.y,
                        origW: node.width,
                        origH: node.height,
                        recorded: false,
                      };
                    }}
                  />
                )}
              </g>
            );
          })}

          {/* 5b. Edge Label Pills & Inline Editor (top layer above all edges & nodes) */}
          {diagram.edges.map((edge: DiagramEdge) => {
            if (editingEdgeId !== edge.id && !edge.label) return null;
            const src = nodeMap.get(edge.source);
            const tgt = nodeMap.get(edge.target);
            if (!src || !tgt) return null;

            const autoPorts = chooseBestPorts(src, tgt);
            const sp = edge.sourcePort ?? autoPorts.sp;
            const tp = edge.targetPort ?? autoPorts.tp;
            const p1 = getPortPoint(src, sp);
            const p2 = getPortPoint(tgt, tp);
            const { midX, midY } = buildEdgePath(p1, p2, sp, tp);
            const dx = Math.abs(p2.x - p1.x);
            const dy = Math.abs(p2.y - p1.y);
            const span = Math.hypot(dx, dy);
            const isSel = selection.kind === 'edge' && selection.id === edge.id;
            const isTightHorizontal = dx > dy && span < 116;
            const wrapMaxW = isTightHorizontal ? Math.max(50, Math.round(span - 8)) : undefined;

            if (editingEdgeId === edge.id) {
              return (
                <foreignObject key={`lbl-${edge.id}`} x={midX - 64} y={midY - 13} width={128} height={26}>
                  <input
                    autoFocus
                    value={inlineDraft}
                    placeholder="Label…"
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    onChange={(e) => setInlineDraft(e.target.value)}
                    onBlur={() => {
                      onChange((prev) => ({
                        ...prev,
                        edges: prev.edges.map((ed) =>
                          ed.id === edge.id
                            ? { ...ed, label: inlineDraft.trim() || undefined }
                            : ed
                        ),
                      }));
                      setEditingEdgeId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                      if (e.key === 'Escape') setEditingEdgeId(null);
                    }}
                    style={{
                      width: '100%',
                      fontSize: 11,
                      textAlign: 'center',
                      padding: '2px 6px',
                      borderRadius: 5,
                      border: '1px solid var(--accent)',
                      background: 'var(--bg-elevated)',
                      color: 'var(--text-primary)',
                      outline: 'none',
                    }}
                  />
                </foreignObject>
              );
            }

            return (
              <foreignObject
                key={`lbl-${edge.id}`}
                x={midX - 75}
                y={midY - 22}
                width={150}
                height={44}
                style={{ overflow: 'visible', pointerEvents: 'none' }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '100%',
                    height: '100%',
                  }}
                >
                  <span
                    style={{
                      padding: wrapMaxW ? '2px 6px' : '1px 6px',
                      borderRadius: wrapMaxW ? 8 : 999,
                      background: 'var(--edge-label-bg)',
                      border: `1px solid ${isSel ? 'var(--accent)' : 'var(--border-subtle)'}`,
                      color: isSel ? 'var(--accent)' : 'var(--text-secondary)',
                      fontSize: 10.5,
                      fontWeight: 500,
                      lineHeight: 1.2,
                      textAlign: 'center',
                      maxWidth: wrapMaxW,
                      whiteSpace: wrapMaxW ? 'normal' : 'nowrap',
                      overflowWrap: 'anywhere',
                    }}
                  >
                    {edge.label}
                  </span>
                </div>
              </foreignObject>
            );
          })}

          {/* 6. Marquee Selection Box */}
          {marquee && (
            <rect
              x={Math.min(marquee.x1, marquee.x2)}
              y={Math.min(marquee.y1, marquee.y2)}
              width={Math.abs(marquee.x2 - marquee.x1)}
              height={Math.abs(marquee.y2 - marquee.y1)}
              fill="var(--accent-soft)"
              stroke="var(--accent)"
              strokeWidth={1.2 / view.zoom}
              strokeDasharray="4 2"
            />
          )}
        </g>
      </svg>

      {/* Colour key: what each colour means in this diagram */}
      {showLegend && legendColors.length > 0 && (
        <div
          className="canvas-legend"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {legendColors.map((color) => (
            <LegendEntry
              key={color}
              color={color}
              meaning={diagram.legend?.[color] ?? ''}
              inherited={colorKey?.[color] ?? ''}
              editable={editable}
              onCommit={(meaning) =>
                onChange((prev) => {
                  const next = { ...prev.legend };
                  if (meaning) next[color] = meaning;
                  else delete next[color];
                  return { ...prev, legend: Object.keys(next).length > 0 ? next : undefined };
                })
              }
            />
          ))}
        </div>
      )}

      {/* Compact Bottom-Left Canvas HUD */}
      <div className="canvas-hud">
        <span>{Math.round(view.zoom * 100)}%</span>
        <span style={{ opacity: 0.4 }}>·</span>
        <span>
          {diagram.nodes.length}n {diagram.edges.length}e
        </span>
        {wheelArmed && (
          <>
            <span style={{ opacity: 0.4 }}>·</span>
            <span className="canvas-hud-armed">Scroll zooms</span>
          </>
        )}
      </div>

      {/* Minimap */}
      {showMinimap && minimapBounds && (
        <div className="canvas-minimap">
          <svg
            width="100%"
            height="100%"
            viewBox={`${minimapBounds.minX} ${minimapBounds.minY} ${minimapBounds.w} ${minimapBounds.h}`}
            preserveAspectRatio="xMidYMid meet"
          >
            {diagram.subgraphs.map((s) => (
              <rect
                key={s.id}
                x={s.x}
                y={s.y}
                width={s.width}
                height={s.height}
                rx={4}
                fill="var(--accent-soft)"
                stroke="var(--border-strong)"
                strokeWidth={3}
              />
            ))}
            {diagram.nodes.map((n) => (
              <rect
                key={n.id}
                x={n.x}
                y={n.y}
                width={n.width}
                height={n.height}
                rx={4}
                fill={COLOR_MAP[n.color]?.swatch ?? '#64748b'}
              />
            ))}
          </svg>
        </div>
      )}
    </div>
  );
};
