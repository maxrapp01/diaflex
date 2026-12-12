import { parseSketchLink } from '../utils/pageLinkClicks';
import { CanvasTabs, useTabKeys } from './CanvasTabs';
import type { CanvasView } from '../utils/sketchTabs';
import { createPortal } from 'react-dom';
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Columns2,
  Download,
  Expand,
  Maximize2,
  Minimize2,
  PenTool,
  Pencil,
  Scan,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { slugifyFilename } from '../mermaid/markdown';
import { useWorkspace } from '../store/workspaceStore';
import type { DrillLink, SketchBlock, SketchData } from '../types/model';
import { resolvePageRef } from '../utils/pageLinks';
import { computeSketchSignature, renderSketchToSvgString } from '../utils/sketchExport';
import { getEffectiveScheme, subscribeColorScheme } from '../utils/theme';
import { SketchCodeDrawer } from './SketchCodeDrawer';
import { MAIN_SKETCH_TAB_ID } from '../utils/sketchTabs';
import type { ExcalidrawViewport } from './ExcalidrawCanvas';

const ExcalidrawCanvas = lazy(() => import('./ExcalidrawCanvas'));

interface CachedPreview {
  svg: string;
  width: number;
  height: number;
  originX: number;
  originY: number;
}

/** In-memory cache of rendered view-mode SVGs keyed by `${signature}::${theme}` */
const svgPreviewCache = new Map<string, CachedPreview>();

interface SketchEditorProps {
  openDrillLinkMap?: Record<string, DrillLink>;
  pageId: string;
  block: CanvasView & SketchBlock;
  paneId: string;
  focused: boolean;
  /** When focused, the toolbar renders into this element (the pane header) instead of its own row */
  toolbarHost?: HTMLElement | null;
  inLightbox?: boolean;
  onToggleFocus: () => void;
  onOpenInNewPane?: () => void;
  /** Shown as a close button at the end of the toolbar when the sketch is popped out */
  onCloseLightbox?: () => void;
}

export const SketchEditor: React.FC<SketchEditorProps> = ({
  pageId,
  block,
  paneId,
  focused,
  toolbarHost,
  inLightbox = false,
  onToggleFocus,
  onOpenInNewPane,
  onCloseLightbox,
  openDrillLinkMap,
}) => {
  const {
    state,
    editMode,
    setEditMode,
    toggleEditMode,
    autoZoom,
    armedCanvasId,
    setArmedCanvasId,
    hoveredLinkPageId,
    setHoveredLinkPageId,
    updateSketchBlockMeta,
    updateSketchData,
    openPage,
    openLightbox,
    closeLightbox,
  } = useWorkspace();
  const onTabKey = useTabKeys(block);
  const { activeTab, sketch: activeSketch } = block;
  const activeTabId = activeTab.id;
  const links = useMemo(() => activeSketch.elements.flatMap(el => {
    if (el.isDeleted || typeof el.link !== 'string') return [];
    const ref = parseSketchLink(el.link);
    const target = ref && resolvePageRef(state.pages, ref, pageId);
    if (!target || ![el.x, el.y, el.width, el.height].every(Number.isFinite)) return [];
    return [{ id: String(el.id), target, x: Number(el.x), y: Number(el.y),
      width: Number(el.width), height: Number(el.height), angle: Number(el.angle ?? 0) }];
  }), [activeSketch, state.pages, pageId]);

  const [scheme, setScheme] = useState<'light' | 'dark'>(getEffectiveScheme);
  const [preview, setPreview] = useState<{
    url: string;
    width: number;
    height: number;
    originX: number;
    originY: number;
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [showCode, setShowCode] = useState(false);

  // Interactive pan / zoom state in View mode (synced seamlessly with Edit mode camera!)
  const [view, setView] = useState({ x: 0, y: 0, zoom: 1 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const sceneOriginRef = useRef<{ originX: number; originY: number } | null>(null);
  const pendingReturnViewportRef = useRef<ExcalidrawViewport | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const userMovedRef = useRef(false);
  const panRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    dragging: boolean;
  } | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => subscribeColorScheme(() => setScheme(getEffectiveScheme())), []);

  const elementCount = useMemo(
    () => (activeSketch.elements ?? []).filter((el) => !el.isDeleted).length,
    [activeSketch.elements]
  );

  const signature = useMemo(() => computeSketchSignature(activeSketch), [activeSketch]);

  // Match Excalidraw's solid canvas background so View -> Edit transition is seamless
  const customBg = activeSketch.appState?.viewBackgroundColor;
  const canvasBg =
    scheme === 'dark'
      ? '#121212'
      : customBg && customBg !== 'transparent'
      ? customBg
      : '#ffffff';

  // Revoke any active preview Blob URL only when unmounting
  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  // Render static SVG preview as a sandboxed Blob URL when in View mode
  useEffect(() => {
    if (editMode) return;
    if (elementCount === 0) {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
      setPreview(null);
      setPreviewLoading(false);
      return;
    }

    let cancelled = false;

    const applyPreview = (res: CachedPreview | null) => {
      if (cancelled) return;
      if (res) {
        sceneOriginRef.current = { originX: res.originX, originY: res.originY };
        const blob = new Blob([res.svg], { type: 'image/svg+xml;charset=utf-8' });
        const nextUrl = URL.createObjectURL(blob);
        const oldUrl = previewUrlRef.current;
        previewUrlRef.current = nextUrl;
        setPreview({
          url: nextUrl,
          width: res.width,
          height: res.height,
          originX: res.originX,
          originY: res.originY,
        });
        if (oldUrl) URL.revokeObjectURL(oldUrl);
      } else {
        setPreview(null);
      }
      setPreviewLoading(false);
    };

    const cacheKey = `${signature}::${scheme}`;
    const cached = svgPreviewCache.get(cacheKey);
    if (cached) {
      applyPreview(cached);
    } else {
      setPreviewLoading(true);
      renderSketchToSvgString(activeSketch, scheme, {
        padding: 20,
        exportBackground: false,
      })
        .then((res) => {
          if (res) {
            svgPreviewCache.set(cacheKey, res);
            if (svgPreviewCache.size > 60) {
              const oldest = svgPreviewCache.keys().next().value;
              if (oldest) svgPreviewCache.delete(oldest);
            }
          }
          applyPreview(res);
        })
        .catch(() => applyPreview(null));
    }

    return () => {
      cancelled = true;
    };
  }, [activeSketch, editMode, elementCount, scheme, signature]);

  const fitView = useCallback(() => {
    const host = viewportRef.current;
    if (!host || !preview) {
      setView({ x: 0, y: 0, zoom: 1 });
      return;
    }
    const cw = host.clientWidth;
    const ch = host.clientHeight;
    if (cw <= 0 || ch <= 0) return;

    const pad = 24;
    const bw = Math.max(80, preview.width);
    const bh = Math.max(80, preview.height);
    const zoom = Math.max(0.25, Math.min(1.35, Math.min((cw - pad * 2) / bw, (ch - pad * 2) / bh)));
    const x = (cw - bw * zoom) / 2;
    const y = (ch - bh * zoom) / 2;
    setView({ x, y, zoom });
  }, [preview]);

  // Auto-fit on initial load or when switching block / focus mode (NEVER reset on Edit <-> View toggle!)
  const hasFittedRef = useRef(false);
  useEffect(() => {
    hasFittedRef.current = false;
    userMovedRef.current = false;
    pendingReturnViewportRef.current = null;
  }, [block.id, focused, activeTabId]);

  useEffect(() => {
    if (editMode || !preview) return;
    // Restore the exact camera position from Excalidraw Edit mode if returning from Edit
    if (pendingReturnViewportRef.current) {
      const vp = pendingReturnViewportRef.current;
      pendingReturnViewportRef.current = null;
      hasFittedRef.current = true;
      userMovedRef.current = true;
      setView({
        zoom: vp.zoom,
        x: (vp.scrollX + preview.originX) * vp.zoom,
        y: (vp.scrollY + preview.originY) * vp.zoom,
      });
      return;
    }
    if (!hasFittedRef.current || !userMovedRef.current) {
      hasFittedRef.current = true;
      fitView();
    }
  }, [editMode, preview, fitView]);

  // Compute exact Excalidraw camera matching the current View-mode pan & zoom when entering Edit mode
  const initialEditViewport = useMemo<ExcalidrawViewport | null>(() => {
    if (!editMode) return null;
    const origin = sceneOriginRef.current;
    if (!origin || !hasFittedRef.current) return null;
    const v = viewRef.current;
    if (!v.zoom || !Number.isFinite(v.zoom)) return null;
    return {
      zoom: v.zoom,
      scrollX: v.x / v.zoom - origin.originX,
      scrollY: v.y / v.zoom - origin.originY,
    };
  }, [editMode]);

  const handleEditViewportChange = useCallback((vp: ExcalidrawViewport) => {
    pendingReturnViewportRef.current = vp;
  }, []);

  useEffect(() => {
    const host = viewportRef.current;
    if (!host || editMode) return;
    const ro = new ResizeObserver(() => {
      if (!userMovedRef.current) fitView();
    });
    ro.observe(host);
    return () => ro.disconnect();
  }, [editMode, fitView]);

  const zoomBy = useCallback((dir: 'in' | 'out') => {
    const host = viewportRef.current;
    const cx = host ? host.clientWidth / 2 : 300;
    const cy = host ? host.clientHeight / 2 : 200;
    userMovedRef.current = true;
    setView((prev) => {
      const factor = dir === 'in' ? 1.2 : 1 / 1.2;
      const nextZoom = Math.max(0.2, Math.min(3, prev.zoom * factor));
      const wx = (cx - prev.x) / prev.zoom;
      const wy = (cy - prev.y) / prev.zoom;
      return {
        zoom: nextZoom,
        x: cx - wx * nextZoom,
        y: cy - wy * nextZoom,
      };
    });
  }, []);

  const wheelArmed = !focused && !autoZoom && armedCanvasId === block.id;
  const wheelZoomEnabled = focused || autoZoom || wheelArmed;
  const wheelZoomEnabledRef = useRef(wheelZoomEnabled);
  wheelZoomEnabledRef.current = wheelZoomEnabled;

  // Native non-passive wheel listener in View mode: zooms when Auto-Zoom is ON, canvas is clicked/armed,
  // focused, or Cmd/Ctrl is held; otherwise lets the wheel scroll the page smoothly.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || editMode) return;
    const onNativeWheel = (e: WheelEvent) => {
      if (!wheelZoomEnabledRef.current && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      userMovedRef.current = true;
      const rect = el.getBoundingClientRect();
      const pointerX = e.clientX - rect.left;
      const pointerY = e.clientY - rect.top;
      const delta = Math.max(-120, Math.min(120, e.deltaY));
      const factor = Math.exp(-delta * 0.0022);
      setView((prev) => {
        const nextZoom = Math.max(0.18, Math.min(3.5, prev.zoom * factor));
        const wx = (pointerX - prev.x) / prev.zoom;
        const wy = (pointerY - prev.y) / prev.zoom;
        return { zoom: nextZoom, x: pointerX - wx * nextZoom, y: pointerY - wy * nextZoom };
      });
    };
    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', onNativeWheel);
  }, [editMode, preview]);

  // Scoped View-mode shortcuts: '0' fit view, 'E' popout lightbox (matches DiagramEditor)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (editMode) return; // Never hijack Excalidraw shortcuts while editing
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === '0') {
        e.preventDefault();
        userMovedRef.current = false;
        fitView();
        return;
      }
      if (e.key.toLowerCase() === 'e' && !e.metaKey && !e.ctrlKey && !e.altKey && !inLightbox) {
        e.preventDefault();
        openLightbox({ pageId, blockId: block.id, paneId });
      }
    };
    el.addEventListener('keydown', onKeyDown);
    return () => el.removeEventListener('keydown', onKeyDown);
  }, [activeTabId, block.id, editMode, fitView, inLightbox, openLightbox, pageId, paneId]);

  const onViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!focused && !autoZoom) setArmedCanvasId(block.id);
    if (e.button !== 0 && e.button !== 1) return;
    e.preventDefault();
    panRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: viewRef.current.x,
      origY: viewRef.current.y,
      dragging: false,
    };
  };

  const onViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = panRef.current;
    if (!p) return;
    const dx = e.clientX - p.startClientX;
    const dy = e.clientY - p.startClientY;
    if (!p.dragging) {
      if (Math.hypot(dx, dy) < 3) return;
      p.dragging = true;
      userMovedRef.current = true;
      try {
        e.currentTarget.setPointerCapture(p.pointerId);
      } catch {}
      setIsPanning(true);
    }
    setView((prev) => ({
      ...prev,
      x: p.origX + dx,
      y: p.origY + dy,
    }));
  };

  const onViewportPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = panRef.current;
    if (!p) return;
    if (p.dragging) {
      try {
        if (e.currentTarget.hasPointerCapture(p.pointerId)) {
          e.currentTarget.releasePointerCapture(p.pointerId);
        }
      } catch {}
    }
    panRef.current = null;
    setIsPanning(false);
  };

  const handleSketchChange = useCallback(
    (next: SketchData) => {
      updateSketchData(pageId, block.id, next, true, activeTabId);
    },
    [activeTabId, block.id, pageId, updateSketchData]
  );

  const handleOpenPageLink = useCallback(
    (ref: string, newPane: boolean): boolean => {
      const target = state.pages[ref] ?? resolvePageRef(state.pages, ref, pageId);
      if (!target) return false;
      if (inLightbox) closeLightbox();
      openPage(target.id, { newPane, sourcePaneId: paneId });
      return true;
    },
    [closeLightbox, inLightbox, openPage, pageId, paneId, state.pages]
  );

  const handleDownloadSvg = useCallback(async () => {
    if (elementCount === 0) return;
    const rendered = await renderSketchToSvgString(activeSketch, scheme, {
      embedScene: true,
      padding: 20,
      exportBackground: true,
    });
    if (!rendered) return;
    const blob = new Blob([rendered.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const tabSuffix = activeTabId === MAIN_SKETCH_TAB_ID ? '' : `-${activeTab.title}`;
    a.download = `${slugifyFilename(`${block.title || 'sketch'}${tabSuffix}`)}.excalidraw.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [activeSketch, activeTab.title, activeTabId, block.title, elementCount, scheme]);

  const startResizeHeight = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = block.height ?? workspaceRef.current?.getBoundingClientRect().height ?? 520;
    const onMove = (ev: PointerEvent) => {
      updateSketchBlockMeta(pageId, block.id, {
        height: Math.max(280, Math.min(1200, Math.round(startH + (ev.clientY - startY)))),
      });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const placeToolbar = (node: React.ReactElement) =>
    focused && toolbarHost ? createPortal(node, toolbarHost) : node;

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={onTabKey}
      data-zoom-canvas-id={block.id}
      className={`diagram-card sketch-card${focused ? ' focused' : ''}${wheelArmed ? ' is-wheel-armed' : ''}`}
      style={{ outline: 'none' }}
    >
      {placeToolbar(
        <div className="diagram-toolbar">
          <div className="diagram-toolbar-group has-sketch-tabs">
            <CanvasTabs block={block} pageId={pageId} />
          </div>

          <div className="diagram-toolbar-group">
            {!editMode && elementCount > 0 && (
              <>
                <button
                  type="button"
                  className="icon-btn"
                  title="Zoom out"
                  aria-label="Zoom out"
                  onClick={() => zoomBy('out')}
                >
                  <ZoomOut size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title="Zoom in"
                  aria-label="Zoom in"
                  onClick={() => zoomBy('in')}
                >
                  <ZoomIn size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title="Fit view (0)"
                  aria-label="Fit view"
                  onClick={() => {
                    userMovedRef.current = false;
                    fitView();
                  }}
                >
                  <Scan size={14} />
                </button>
                <div className="toolbar-sep" />
              </>
            )}
            <button
              type="button"
              className={`icon-btn${showCode ? ' active' : ''}`}
              title="Toggle AI-friendly Excalidraw JSON source (supports full JSON and { add, update, remove } patches)"
              aria-label="Toggle Excalidraw JSON source"
              onClick={() => setShowCode((c) => !c)}
            >
              <Code2 size={14} />
            </button>
            <button
              type="button"
              className="icon-btn"
              disabled={elementCount === 0}
              title="Download editable .excalidraw.svg"
              aria-label="Download editable .excalidraw.svg"
              onClick={handleDownloadSvg}
            >
              <Download size={14} />
            </button>
            {!inLightbox && (
              <button
                type="button"
                className="icon-btn"
                title="Popout full-screen sketch editor (E)"
                aria-label="Popout full-screen sketch editor"
                onClick={() => openLightbox({ pageId, blockId: block.id, paneId })}
              >
                <Expand size={14} />
              </button>
            )}
            {onOpenInNewPane && !inLightbox && (
              <button
                type="button"
                className="icon-btn"
                title="Open sketch in new pane"
                aria-label="Open sketch in new pane"
                onClick={onOpenInNewPane}
              >
                <Columns2 size={14} />
              </button>
            )}
            {!inLightbox && (
              <button
                type="button"
                className="icon-btn"
                title={focused ? 'Exit focus mode' : 'Focus sketch in pane'}
                aria-label={focused ? 'Exit focus mode' : 'Focus sketch in pane'}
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
        className="diagram-workspace sketch-workspace"
        style={!focused && block.height ? { height: block.height } : undefined}
      >
        {editMode ? (
          <Suspense
            fallback={
              <div className="sketch-loading">
                <span>Loading Excalidraw…</span>
              </div>
            }
          >
            <ExcalidrawCanvas
              key={`${block.id}:${activeTabId}`}
              blockId={block.id}
              sketch={activeSketch}
              theme={scheme}
              title={block.title}
              initialViewport={initialEditViewport}
              onViewportChange={handleEditViewportChange}
              onChange={handleSketchChange}
              onOpenPageLink={handleOpenPageLink}
            />
          </Suspense>
        ) : elementCount === 0 ? (
          <div className="sketch-empty">
            <PenTool size={22} style={{ color: 'var(--text-muted)', opacity: 0.7 }} />
            <p>Blank sketch canvas. Draw freehand, drop shapes, or paste screenshots.</p>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setEditMode(true)}
            >
              <Pencil size={12} /> Start Sketching
            </button>
          </div>
        ) : (
          <div
            ref={viewportRef}
            className="diagram-canvas-host sketch-viewport"
            style={{
              cursor: isPanning ? 'grabbing' : 'grab',
              background: canvasBg,
            }}
            onPointerDown={onViewportPointerDown}
            onPointerMove={onViewportPointerMove}
            onPointerUp={onViewportPointerUp}
            onPointerCancel={onViewportPointerUp}
            onDoubleClick={() => setEditMode(true)}
          >
            {previewLoading && !preview ? (
              <div className="sketch-loading">
                <span>Rendering sketch…</span>
              </div>
            ) : preview ? (
              <div
                className="sketch-transform-layer"
                style={{
                  transform: `translate(${view.x}px, ${view.y}px)`,
                }}
              >
                <img
                  className="sketch-canvas-img"
                  src={preview.url}
                  data-sketch-tab-id={activeTabId}
                  data-origin-x={preview.originX}
                  data-origin-y={preview.originY}
                  data-scene-width={preview.width}
                  style={{
                    width: `${preview.width * view.zoom}px`,
                    height: `${preview.height * view.zoom}px`,
                  }}
                  alt={activeTab.title || block.title || 'Sketch preview'}
                  draggable={false}
                />
                {links.map(({ id, target, x, y, width, height, angle }) => {
                  const link = openDrillLinkMap?.[target.id];
                  const hot = link && hoveredLinkPageId === target.id;
                  return <div key={id} className={'sketch-link' + (link ? ' is-open' : '') + (hot ? ' is-hot' : '')}
                    style={{ left: (x - preview.originX) * view.zoom, top: (y - preview.originY) * view.zoom,
                      width: width * view.zoom, height: height * view.zoom, transform: 'rotate(' + angle + 'rad)',
                      '--link-color': link?.color ?? 'var(--accent)' } as React.CSSProperties}>
                    <button type="button" data-page-link={target.id} className="sketch-link-target"
                      style={{ transform: `translate(50%, -50%) rotate(${-angle}rad)` }}
                      title={target.title + ' (Cmd+click to open beside)'} aria-label={'Open ' + target.title}
                      onMouseEnter={() => setHoveredLinkPageId(target.id)}
                      onMouseLeave={() => setHoveredLinkPageId(null)}
                      onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}
                      onClick={e => {
                        e.stopPropagation();
                        setHoveredLinkPageId(null);
                        handleOpenPageLink(target.id, e.metaKey || e.ctrlKey);
                      }}>
                      <span className="drill-link-badge" style={{ transform: `scale(${Math.min(1, view.zoom)})` }}>
                        {link?.index} ↘
                      </span>
                    </button>
                  </div>;
                })}
              </div>
            ) : (
              <div className="sketch-loading">
                <span>Unable to render preview (switch to Edit mode)</span>
              </div>
            )}

            {/* Compact Bottom-Left HUD (matches DiagramCanvas) */}
            <div className="canvas-hud">
              <span>{Math.round(view.zoom * 100)}%</span>
              <span style={{ opacity: 0.4 }}>·</span>
              <span>
                {elementCount} {elementCount === 1 ? 'item' : 'items'}
              </span>
              {wheelArmed && (
                <>
                  <span style={{ opacity: 0.4 }}>·</span>
                  <span className="canvas-hud-armed">Scroll zooms</span>
                </>
              )}
            </div>

            <div className="sketch-preview-hint">
              {wheelZoomEnabled
                ? 'Drag to pan · Scroll to zoom · Double-click to edit'
                : 'Click to wheel-zoom · Drag to pan · Double-click to edit'}
            </div>
          </div>
        )}
      </div>

      {showCode && (
        <SketchCodeDrawer
          sketch={activeSketch}
          onApply={(next) => handleSketchChange(next)}
        />
      )}

      {!focused && (
        <div
          className="diagram-resize-y"
          title="Drag to resize height · Double-click to reset auto height"
          onPointerDown={startResizeHeight}
          onDoubleClick={() => updateSketchBlockMeta(pageId, block.id, { height: undefined })}
        />
      )}
    </div>
  );
};
