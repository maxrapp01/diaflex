import { useDiagramDrawing } from './useDiagramDrawing';
import { CanvasTabs, useTabKeys } from './CanvasTabs';
import type { CanvasView } from '../utils/sketchTabs';
import { createPortal } from 'react-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BoxSelect,
  Check,
  Code2,
  Columns2,
  Expand,
  Grid,
  Group,
  LayoutGrid,
  Layers,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Palette,
  Pencil,
  Plus,
  Redo2,
  Scan,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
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
    toggleEditMode,
    autoZoom,
    armedCanvasId,
    setArmedCanvasId,
    updateDiagramBlockMeta,
    updateDiagramData,
    canUndo,
    canRedo,
    undo,
    redo,
    openPage,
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
  const [showLegend, setShowLegend] = useState(true);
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
          label: 'New Node',
          shape: 'rect',
          color: 'gray',
          x: Math.round(maxX + 48),
          y: avgY,
          width: spec.defaultWidth,
          height: spec.defaultHeight,
        },
      ],
    }));
    setSelection({ kind: 'nodes', ids: [id] });
  }, [block.diagram.nodes, handleChange]);

  const addSubgraph = useCallback(() => {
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
            title: 'Subgraph',
            color: 'gray',
            x: Math.round(minX - 24),
            y: Math.round(minY - 40),
            width: Math.max(200, Math.round(maxX - minX + 48)),
            height: Math.max(140, Math.round(maxY - minY + 64)),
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
            title: 'Group',
            color: 'gray',
            x: 48,
            y: 48,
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

  const handleDrillDown = useCallback(
    (targetPageId: string, newPane: boolean) => {
      if (inLightbox) closeLightbox();
      openPage(targetPageId, { newPane, sourcePaneId: paneId });
    },
    [closeLightbox, inLightbox, openPage, paneId]
  );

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
        <div className="diagram-toolbar">
          <div className="diagram-toolbar-group has-sketch-tabs">
            <CanvasTabs block={block} pageId={pageId} />

            {editMode && (
              <>
                <div className="toolbar-sep" />
                <button type="button" className="icon-btn" title="Add Node (or double-click canvas)" onClick={addNode}>
                  <Plus size={14} /> <span style={{ fontSize: 11.5 }}>Node</span>
                </button>
                <button type="button" className="icon-btn" title="Add Subgraph (wraps selection)" onClick={addSubgraph}>
                  <Group size={14} /> <span style={{ fontSize: 11.5 }}>Subgraph</span>
                </button>
                <div className="toolbar-sep" />
                <button
                  type="button"
                  className="icon-btn"
                  title={`Flow direction: ${block.diagram.direction} (click to cycle)`}
                  onClick={cycleDirection}
                >
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 600 }}>
                    {block.diagram.direction}
                  </span>
                </button>
                <button type="button" className="icon-btn" title="Auto-layout graph" onClick={runAutoLayout}>
                  <LayoutGrid size={14} />
                </button>
                <button
                  type="button"
                  className={`icon-btn${snapToGrid ? ' active' : ''}`}
                  title="Snap to grid (G)"
                  onClick={() => setSnapToGrid((s) => !s)}
                >
                  <Grid size={14} />
                </button>
                <button
                  type="button"
                  className={`icon-btn${marqueeMode ? ' active' : ''}`}
                  title={marqueeMode ? 'Box-select mode (click to return to drag-pan)' : 'Box-select tool (or Shift+Drag)'}
                  onClick={() => setMarqueeMode((m) => !m)}
                >
                  <BoxSelect size={14} />
                </button>
              </>
            )}
          </div>

          <div className="diagram-toolbar-group">
            {!!block.diagram.overlays?.length && (
              <button type="button" className={'icon-btn' + (drawing.shown ? ' active' : '')}
                aria-label="Drawing overlay" aria-pressed={drawing.shown}
                title={drawing.failed ? 'Unable to display drawing. Check @overlay in source.'
                  : drawing.shown ? 'Hide drawing' : 'Show drawing'}
                onClick={drawing.toggle}>
                <Layers size={15} />{drawing.failed && '!'}
              </button>
            )}
            {editMode && (
              <>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={!canUndo()}
                  title="Undo (Cmd+Z)"
                  onClick={undo}
                >
                  <Undo2 size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={!canRedo()}
                  title="Redo (Cmd+Shift+Z)"
                  onClick={redo}
                >
                  <Redo2 size={14} />
                </button>
                <div className="toolbar-sep" />
              </>
            )}
            <button
              type="button"
              className="icon-btn"
              title="Zoom out"
              onClick={() => setZoomControl((z) => ({ dir: 'out', seq: z.seq + 1 }))}
            >
              <ZoomOut size={14} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title="Zoom in"
              onClick={() => setZoomControl((z) => ({ dir: 'in', seq: z.seq + 1 }))}
            >
              <ZoomIn size={14} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title="Fit view (0)"
              onClick={() => setFitTrigger((n) => n + 1)}
            >
              <Scan size={14} />
            </button>
            <button
              type="button"
              className={`icon-btn${showMinimap ? ' active' : ''}`}
              title="Toggle minimap"
              onClick={() => setShowMinimap((m) => !m)}
            >
              <MapIcon size={14} />
            </button>
            <button
              type="button"
              className={`icon-btn${showLegend ? ' active' : ''}`}
              title={
                editMode
                  ? 'Color key: what each color means here (inherits the workspace key; type to override)'
                  : 'Show / hide the color key'
              }
              onClick={() => setShowLegend((v) => !v)}
            >
              <Palette size={14} />
            </button>
            <button
              type="button"
              className={`icon-btn${showCode ? ' active' : ''}`}
              title="Toggle live Mermaid code"
              onClick={() => setShowCode((c) => !c)}
            >
              <Code2 size={14} />
            </button>
            {!inLightbox && (
              <button
                type="button"
                className="icon-btn"
                title="Popout full-screen editor (E)"
                aria-label="Popout full-screen editor"
                onClick={() => openLightbox({ pageId, blockId: block.id, paneId })}
              >
                <Expand size={14} />
              </button>
            )}
            {onOpenInNewPane && !inLightbox && (
              <button
                type="button"
                className="icon-btn"
                title="Open diagram in new pane"
                onClick={onOpenInNewPane}
              >
                <Columns2 size={14} />
              </button>
            )}
            {!inLightbox && (
              <button
                type="button"
                className="icon-btn"
                title={focused ? 'Exit focus mode' : 'Focus diagram in pane'}
                onClick={onToggleFocus}
              >
                {focused ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>
            )}
            <div className="toolbar-sep" />
            <button
              type="button"
              className={`icon-btn${editMode ? ' active' : ''}`}
              title={editMode ? 'Exit Edit mode (Cmd+E)' : 'Enable Edit mode (Cmd+E)'}
              onClick={toggleEditMode}
            >
              {editMode ? <Check size={13} /> : <Pencil size={13} />}
              <span style={{ fontSize: 11.5 }}>{editMode ? 'Done' : 'Edit'}</span>
            </button>
            {onCloseLightbox && (
              <button
                type="button"
                className="icon-btn"
                title="Close (Esc or click outside)"
                aria-label="Close overlay"
                onClick={onCloseLightbox}
              >
                <X size={15} />
              </button>
            )}
          </div>
        </div>
      )}

      <div
        ref={workspaceRef}
        className="diagram-workspace"
        style={!focused && block.height ? { height: block.height } : undefined}
      >
        <DiagramCanvas
          diagramId={block.id}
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
          colorKey={state.colorKey}
          focused={focused}
          wheelZoomEnabled={wheelZoomEnabled}
          wheelArmed={wheelArmed}
          onArmWheelZoom={() => {
            if (!focused && !autoZoom) setArmedCanvasId(block.id);
          }}
          fitTrigger={fitTrigger}
          zoomControl={zoomControl}
          pageNames={pageNames}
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
              createAndLinkDrillDown(pageId, block.id, target, { ...opts, sourcePaneId: paneId, tabId: block.activeTab.id });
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
