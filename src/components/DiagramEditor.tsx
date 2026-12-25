import { parseMermaidToDiagram } from '../mermaid/parser';
import { useNest } from './NestMenu';
import { useCanvasDrill } from './useCanvasDrill';
import { isCanvas } from '../utils/sketchTabs';
import { useDiagramDrawing } from './useDiagramDrawing';
import { CanvasToolbar } from './CanvasToolbar';
import { useTabKeys } from './CanvasTabs';
import type { CanvasView } from '../utils/sketchTabs';
import { createPortal } from 'react-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BoxSelect,
  Code2,
  Grid,
  Group,
  Rows3,
  LayoutGrid,
  Layers,
  Map as MapIcon,
  Palette,
  Plus,
  Redo2,
  Undo2,
} from 'lucide-react';
import { reportDiagramSelection } from '../bridge/liveContext';
import { SHAPE_MAP, effectiveLegend, stripInheritedLegend } from '../grammar/visualGrammar';
import { autoLayoutDiagram } from '../mermaid/layout';
import { resolveDrillTargets } from '../store/drilldown';
import { useWorkspace } from '../store/workspaceStore';
import type { DiagramBlock, DiagramData, DiagramEdge, DiagramNode, DrillLink, FlowDirection } from '../types/model';
import { DiagramCanvas, type SelectionState } from './DiagramCanvas';
import { DiagramInspector } from './DiagramInspector';
import { MermaidCodeDrawer } from './MermaidCodeDrawer';

interface DiagramEditorProps {
  pageId: string;
  block: CanvasView & DiagramBlock;
  paneId: string;
  focused: boolean;
  /** When focused, the toolbar renders into this element (the pane header) instead of its own row */
  toolbarHost?: HTMLElement | null;
  inLightbox?: boolean;
  /** Shown as a close button at the end of the toolbar in the lightbox (no separate header row) */
  onCloseLightbox?: () => void;
  openDrillLinkMap?: Record<string, DrillLink>;
  onToggleFocus: () => void;
  onOpenInNewPane?: () => void;
}

const DIRECTIONS: FlowDirection[] = ['LR', 'TD', 'RL', 'BT'];

export const DiagramEditor: React.FC<DiagramEditorProps> = ({
  pageId,
  block,
  paneId,
  focused,
  toolbarHost,
  inLightbox = false,
  onCloseLightbox,
  openDrillLinkMap,
  onToggleFocus,
  onOpenInNewPane,
}) => {
  const {
    state,
    editMode,
    autoZoom,
    armedCanvasId,
    setArmedCanvasId,
    updateDiagramBlockMeta,
    updateDiagramData,
    canUndo,
    canRedo,
    undo,
    redo,
    createAndLinkDrillDown,
    hoveredLinkPageId,
    setHoveredLinkPageId,
    openLightbox,
    closeLightbox,
  } = useWorkspace();
  const onTabKey = useTabKeys(block);
  const drawing = useDiagramDrawing(block.diagram, block.id + '.' + block.activeTab.id);

  const [selection, setSelection] = useState<SelectionState>({ kind: 'none' });
  const legend = useMemo(
    () => effectiveLegend(block.diagram.legend, state.colorKey),
    [block.diagram.legend, state.colorKey]
  );
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [marqueeMode, setMarqueeMode] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [showMinimap, setShowMinimap] = useState(focused);
  const viewId = [paneId, pageId, block.id, block.activeTab.id, inLightbox ? 'lightbox' : focused ? 'focus' : 'inline'].join('.');
  const legendKey = 'diaflex.hideLegend.' + viewId;
  const [showLegend, setShowLegend] = useState(() => {
    try { return !sessionStorage.getItem(legendKey); } catch { return true; }
  });
  const toggleLegend = () => {
    setShowLegend(!showLegend);
    try {
      if (showLegend) sessionStorage.setItem(legendKey, '1');
      else sessionStorage.removeItem(legendKey);
    } catch { /* Storage can be disabled. */ }
  };
  const [fitTrigger, setFitTrigger] = useState(0);
  const [zoomControl, setZoomControl] = useState<{ dir: 'in' | 'out'; seq: number }>({ dir: 'in', seq: 0 });
  const clipboardRef = useRef<{ nodes: DiagramNode[]; edges: DiagramEdge[] } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Clear canvas selection when switching back to View mode
  useEffect(() => {
    if (!editMode) {
      setSelection({ kind: 'none' });
      setMarqueeMode(false);
    }
  }, [editMode]);

  // Publish live selection to AI context bridge without extra renders
  useEffect(() => {
    reportDiagramSelection(block.id, selection);
    return () => reportDiagramSelection(block.id, { kind: 'none' });
  }, [block.id, selection]);

  const pageList = useMemo(
    () => Object.values(state.pages).sort((a, b) => a.title.localeCompare(b.title)),
    [state.pages]
  );

  const pageNames = useMemo(
    () => Object.fromEntries(pageList.map((p) => [p.id, p.title])),
    [pageList]
  );

  const handleChange = useCallback(
    (updater: (prev: DiagramData) => DiagramData, recordHistory = true) => {
      updateDiagramData(pageId, block.id, updater, recordHistory, block.activeTab.id);
    },
    [pageId, block.id, block.activeTab.id, updateDiagramData]
  );

  const addNode = useCallback(() => {
    const id = `n_${crypto.randomUUID().slice(0, 5)}`;
    const spec = SHAPE_MAP.rect;
    const maxX = block.diagram.nodes.reduce((m, n) => Math.max(m, n.x + n.width), 40);
    const avgY =
      block.diagram.nodes.length > 0
        ? Math.round(block.diagram.nodes.reduce((s, n) => s + n.y, 0) / block.diagram.nodes.length)
        : 96;

    handleChange((prev) => ({
      ...prev,
      nodes: [
        ...prev.nodes,
        {
          id,
          label: prev.sequence ? 'Participant' : 'New Node',
          shape: 'rect',
          color: 'gray',
          x: Math.round(maxX + (prev.sequence ? 134 : 48)),
          y: avgY,
          width: spec.defaultWidth,
          height: spec.defaultHeight,
        },
      ],
    }));
    setSelection({ kind: 'nodes', ids: [id] });
  }, [block.diagram.nodes, handleChange]);

  const addSubgraph = useCallback((lane = false) => {
    const sgId = `sg_${crypto.randomUUID().slice(0, 5)}`;
    const selNodes =
      selection.kind === 'nodes'
        ? block.diagram.nodes.filter((n) => selection.ids.includes(n.id))
        : [];

    if (selNodes.length > 0) {
      const minX = Math.min(...selNodes.map((n) => n.x));
      const minY = Math.min(...selNodes.map((n) => n.y));
      const maxX = Math.max(...selNodes.map((n) => n.x + n.width));
      const maxY = Math.max(...selNodes.map((n) => n.y + n.height));
      const idSet = new Set(selNodes.map((n) => n.id));
      handleChange((prev) => ({
        ...prev,
        subgraphs: [
          ...prev.subgraphs,
          {
            id: sgId,
            title: lane ? 'Swimlane' : 'Subgraph',
            lane: lane || undefined,
            color: 'gray',
            x: Math.round(minX - 24),
            y: Math.round(minY - (lane ? 54 : 40)),
            width: Math.max(200, Math.round(maxX - minX + 48)),
            height: Math.max(140, Math.round(maxY - minY + (lane ? 82 : 64))),
          },
        ],
        nodes: prev.nodes.map((n) => (idSet.has(n.id) ? { ...n, subgraphId: sgId } : n)),
      }));
    } else {
      handleChange((prev) => ({
        ...prev,
        subgraphs: [
          ...prev.subgraphs,
          {
            id: sgId,
            title: lane ? 'Swimlane' : 'Group',
            lane: lane || undefined,
            color: 'gray',
            x: lane && ['TD', 'BT'].includes(prev.direction)
              ? Math.max(48, ...prev.subgraphs.map(s => s.x + s.width + 16)) : 48,
            y: lane && ['LR', 'RL'].includes(prev.direction)
              ? Math.max(48, ...prev.subgraphs.map(s => s.y + s.height + 16)) : 48,
            width: 280,
            height: 200,
          },
        ],
      }));
    }
    setSelection({ kind: 'subgraph', id: sgId });
  }, [block.diagram.nodes, handleChange, selection]);

  const duplicateSelected = useCallback(() => {
    if (selection.kind !== 'nodes' || selection.ids.length === 0) return;
    const idSet = new Set(selection.ids);
    const idMap = new Map<string, string>();
    const clones: DiagramNode[] = [];

    for (const n of block.diagram.nodes) {
      if (!idSet.has(n.id)) continue;
      const newId = `n_${crypto.randomUUID().slice(0, 5)}`;
      idMap.set(n.id, newId);
      clones.push({ ...n, id: newId, x: n.x + 32, y: n.y + 32 });
    }

    const clonedEdges: DiagramEdge[] = block.diagram.edges
      .filter((e) => idMap.has(e.source) && idMap.has(e.target))
      .map((e) => ({
        ...e,
        id: `e_${crypto.randomUUID().slice(0, 6)}`,
        source: idMap.get(e.source)!,
        target: idMap.get(e.target)!,
      }));

    handleChange((prev) => ({
      ...prev,
      nodes: [...prev.nodes, ...clones],
      edges: [...prev.edges, ...clonedEdges],
    }));
    setSelection({ kind: 'nodes', ids: clones.map((c) => c.id) });
  }, [block.diagram.edges, block.diagram.nodes, handleChange, selection]);

  // Scoped canvas shortcuts when this diagram container has focus (global Cmd+Z/Redo live in App.tsx)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const mod = e.metaKey || e.ctrlKey;

      if (e.key === '0') {
        e.preventDefault();
        setFitTrigger((n) => n + 1);
        return;
      }
      if (e.key.toLowerCase() === 'e' && !mod && !inLightbox) {
        e.preventDefault();
        openLightbox({ pageId, blockId: block.id, paneId });
        return;
      }

      if (!editMode) return;

      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateSelected();
        return;
      }
      if (mod && e.key.toLowerCase() === 'c' && selection.kind === 'nodes') {
        const idSet = new Set(selection.ids);
        clipboardRef.current = {
          nodes: block.diagram.nodes.filter((n) => idSet.has(n.id)),
          edges: block.diagram.edges.filter((ed) => idSet.has(ed.source) && idSet.has(ed.target)),
        };
        return;
      }
      if (mod && e.key.toLowerCase() === 'v' && clipboardRef.current) {
        e.preventDefault();
        const idMap = new Map<string, string>();
        const clones = clipboardRef.current.nodes.map((n) => {
          const nid = `n_${crypto.randomUUID().slice(0, 5)}`;
          idMap.set(n.id, nid);
          return { ...n, id: nid, x: n.x + 36, y: n.y + 36 };
        });
        const edges = clipboardRef.current.edges.map((ed) => ({
          ...ed,
          id: `e_${crypto.randomUUID().slice(0, 6)}`,
          source: idMap.get(ed.source)!,
          target: idMap.get(ed.target)!,
        }));
        handleChange((prev) => ({
          ...prev,
          nodes: [...prev.nodes, ...clones],
          edges: [...prev.edges, ...edges],
        }));
        setSelection({ kind: 'nodes', ids: clones.map((c) => c.id) });
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selection.kind === 'nodes') {
          e.preventDefault();
          const idSet = new Set(selection.ids);
          handleChange((prev) => ({
            ...prev,
            nodes: prev.nodes.filter((n) => !idSet.has(n.id)),
            edges: prev.edges.filter((ed) => !idSet.has(ed.source) && !idSet.has(ed.target)),
          }));
          setSelection({ kind: 'none' });
        } else if (selection.kind === 'edge') {
          e.preventDefault();
          handleChange((prev) => ({
            ...prev,
            edges: prev.edges.filter((ed) => ed.id !== selection.id),
          }));
          setSelection({ kind: 'none' });
        } else if (selection.kind === 'subgraph') {
          e.preventDefault();
          handleChange((prev) => ({
            ...prev,
            subgraphs: prev.subgraphs.filter((s) => s.id !== selection.id),
            nodes: prev.nodes.map((n) => (n.subgraphId === selection.id ? { ...n, subgraphId: undefined } : n)),
          }));
          setSelection({ kind: 'none' });
        }
        return;
      }

      if (e.key.toLowerCase() === 'g') {
        setSnapToGrid((s) => !s);
      } else if (e.key === 'Escape') {
        setSelection({ kind: 'none' });
      }
    };

    el.addEventListener('keydown', onKeyDown);
    return () => el.removeEventListener('keydown', onKeyDown);
  }, [
    block.diagram.edges,
    block.diagram.nodes,
    block.id,
    duplicateSelected,
    editMode,
    handleChange,
    inLightbox,
    openLightbox,
    pageId,
    paneId,
    selection,
  ]);

  const cycleDirection = () => {
    const idx = DIRECTIONS.indexOf(block.diagram.direction);
    const next = DIRECTIONS[(idx + 1) % DIRECTIONS.length];
    handleChange((prev) => autoLayoutDiagram({ ...prev, direction: next }));
    setFitTrigger((n) => n + 1);
  };

  const runAutoLayout = () => {
    handleChange((prev) => autoLayoutDiagram(prev));
    setFitTrigger((n) => n + 1);
  };

  const canvasTargets = useMemo(() => new Map(pageList.flatMap(page => {
    const first = page.blocks[0];
    return isCanvas(first) ? [[page.id, first.type] as const] : [];
  })), [pageList]);
  const nest = useNest(pageId, paneId, block.id, block.activeTab.id);
  const handleDrillDown = useCanvasDrill(pageId, paneId, block, inLightbox);

  const workspaceRef = useRef<HTMLDivElement | null>(null);

  const startResizeHeight = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = block.height ?? workspaceRef.current?.getBoundingClientRect().height ?? 560;
    const onMove = (ev: PointerEvent) => {
      updateDiagramBlockMeta(pageId, block.id, {
        height: Math.max(260, Math.min(1200, Math.round(startH + (ev.clientY - startY)))),
      });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const wheelArmed = !focused && !autoZoom && armedCanvasId === block.id;
  const wheelZoomEnabled = focused || autoZoom || wheelArmed;

  const placeToolbar = (node: React.ReactElement) =>
    focused && toolbarHost ? createPortal(node, toolbarHost) : node;

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={onTabKey}
      data-zoom-canvas-id={block.id}
      className={`diagram-card${focused ? ' focused' : ''}${wheelArmed ? ' is-wheel-armed' : ''}`}
      style={{ outline: 'none' }}
    >
      {placeToolbar(
        <CanvasToolbar {...{ block, pageId, paneId, focused, onToggleFocus, onOpenInNewPane, onCloseLightbox }}
          fit={() => setFitTrigger(n => n + 1)}
          zoom={dir => setZoomControl(z => ({ dir, seq: z.seq + 1 }))}
          layers={!!block.diagram.overlays?.length && (
            <button type="button" className={'icon-btn' + (drawing.shown ? ' active' : '')}
              aria-label="Diagram overlay" aria-pressed={drawing.shown}
              title={drawing.failed ? 'Unable to display the overlay. Check @overlay in source.'
                : drawing.shown ? 'Hide overlay' : 'Show overlay'} onClick={drawing.toggle}>
              <Layers size={15} />{drawing.failed && '!'}
            </button>
          )}
          add={editMode ? [
            { label: block.diagram.sequence ? 'Participant' : 'Node', icon: Plus, run: addNode },
            ...(!block.diagram.sequence ? [
              { label: 'Subgraph', icon: Group, run: () => addSubgraph() },
              { label: 'Swimlane', icon: Rows3, run: () => addSubgraph(true) },
            ] : []),
            ...(!block.diagram.nodes.length && !block.diagram.subgraphs.length && !block.diagram.sequence ? [{
              label: 'Sequence diagram', icon: Rows3, run: () => {
                const { diagram } = parseMermaidToDiagram(`sequenceDiagram
  autonumber
  actor U as User
  participant S as Service
  U->>S: Request
  S-->>U: Response`);
                handleChange(() => diagram);
                setFitTrigger(n => n + 1);
              },
            }] : []),
          ] : []}
          layout={editMode ? [
            block.diagram.sequence
              ? { label: 'Number messages', icon: Rows3, active: block.diagram.sequence.autonumber,
                  run: () => handleChange(prev => ({ ...prev, sequence: { autonumber: !prev.sequence?.autonumber } })) }
              : { label: 'Direction · ' + block.diagram.direction, icon: Redo2, run: cycleDirection },
            { label: 'Auto-layout', icon: LayoutGrid, run: runAutoLayout },
            { label: 'Snap to grid (G)', icon: Grid, run: () => setSnapToGrid(s => !s), active: snapToGrid },
            { label: 'Box select', icon: BoxSelect, run: () => setMarqueeMode(m => !m), active: marqueeMode },
            { label: 'Undo', icon: Undo2, run: undo, disabled: !canUndo() },
            { label: 'Redo', icon: Redo2, run: redo, disabled: !canRedo() },
          ] : []}
          view={[
            { label: 'Minimap', icon: MapIcon, run: () => setShowMinimap(v => !v), active: showMinimap },
            { label: 'Legend', icon: Palette, run: toggleLegend, active: showLegend },
            { label: 'Mermaid source', icon: Code2, run: () => setShowCode(v => !v), active: showCode },
          ]}
        />
      )}

      <div
        ref={workspaceRef}
        className="diagram-workspace"
        style={!focused && block.height ? { height: block.height } : undefined}
      >
        <DiagramCanvas
          diagramId={viewId}
          drawings={drawing.images}
          diagram={block.diagram}
          editable={editMode}
          selection={selection}
          onSelect={setSelection}
          onChange={handleChange}
          onDrillDown={handleDrillDown}
          snapToGrid={snapToGrid}
          marqueeMode={marqueeMode}
          showMinimap={showMinimap}
          showLegend={showLegend}
          onToggleLegend={toggleLegend}
          colorKey={state.colorKey}
          focused={focused}
          wheelZoomEnabled={wheelZoomEnabled}
          onArmWheelZoom={() => {
            if (!focused && !autoZoom) setArmedCanvasId(block.id);
          }}
          fitTrigger={fitTrigger}
          zoomControl={zoomControl}
          pageNames={pageNames}
          canvasTargets={canvasTargets}
          openDrillLinkMap={openDrillLinkMap}
          hoveredLinkPageId={hoveredLinkPageId}
          onHoverLinkPage={setHoveredLinkPageId}
        />

        {editMode && (
          <DiagramInspector
            diagram={block.diagram}
            legend={legend}
            selection={selection}
            pages={pageList}
            currentPageId={pageId}
            onChange={(updater) => handleChange(updater, true)}
            onSelect={setSelection}
            onDrillDown={handleDrillDown}
            onCreateAndLinkDrillDown={(target, opts) => {
              if (inLightbox) closeLightbox();
              if (opts?.destination && opts.destination !== 'diagram') {
                const label = target.kind === 'node' ? block.diagram.nodes.find(n => n.id === target.id)?.label
                  : block.diagram.subgraphs.find(g => g.id === target.id)?.title;
                nest(target.id, label?.replace(/\n/g, ' ').trim() || target.id, opts.destination);
              } else {
                createAndLinkDrillDown(pageId, block.id, target, { ...opts, sourcePaneId: paneId, tabId: block.activeTab.id });
              }
              setSelection({ kind: 'none' });
            }}
            onDuplicateSelected={duplicateSelected}
          />
        )}
      </div>

      {showCode && (
        <MermaidCodeDrawer
          diagram={block.diagram}
          colorKey={state.colorKey}
          onApply={(next) => {
            // The code shows inherited @legend lines too; keep only real overrides
            const own = { ...next, legend: stripInheritedLegend(next.legend, state.colorKey) };
            // `%% @drill node Page Title` is allowed: turn titles into page ids here
            const { diagram: resolved, unresolved } = resolveDrillTargets(own, state.pages, pageId);
            handleChange(() => resolved, true);
            return unresolved.map((ref) => `@drill: no page called "${ref}"`);
          }}
        />
      )}

      {!focused && (
        <div
          className="diagram-resize-y"
          title="Drag to resize height · Double-click to reset auto height"
          onPointerDown={startResizeHeight}
          onDoubleClick={() => updateDiagramBlockMeta(pageId, block.id, { height: undefined })}
        />
      )}
    </div>
  );
};
