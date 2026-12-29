import { DiagramLightbox } from './DiagramLightbox';
import { openConnections } from '../utils/drillLinks';
import { parseSketchLink } from '../utils/pageLinkClicks';
import { PAGE_DRAG_TYPE, planPaneDrop, type PaneDrop } from '../utils/paneDrop';
import { isCanvas, listCanvasTabs } from '../utils/sketchTabs';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AiLinkIndicator } from './AiLinkIndicator';
import { ArrowLeftRight, ArrowUpDown, ChevronDown, ChevronUp, Eye, Inbox, PanelLeftOpen, Pencil, Redo2, ScanSearch, Search, Undo2, UnfoldHorizontal } from 'lucide-react';
import { TOGGLE_NOTES_PANEL_EVENT } from '../notes/notesApi';
import { isAnyListenerAlive, openNoteCount, useNotesSnapshot } from '../notes/useNotes';
import { COLOR_MAP } from '../grammar/visualGrammar';
import { useWorkspace } from '../store/workspaceStore';
import type { DrillLink, PaneLayoutMode } from '../types/model';
import { flattenLeafBlocks } from '../utils/pageBlocks';
import { extractPageLinks, resolvePageRef } from '../utils/pageLinks';
import { PagePane, type DrillParentSource } from './PagePane';

interface WorkspacePanesProps {
  onExportPage: (pageId: string) => void;
  onOpenCommandPalette: () => void;
}

const LAYOUT_OPTIONS: Array<{ id: PaneLayoutMode; label: string }> = [
  { id: 'single', label: '1 Pane' },
  { id: 'cols-2', label: '2 Panes (Left / Right)' },
  { id: 'rows-2', label: '2 Panes (Top / Bottom)' },
  { id: 'left-1-right-2', label: '3 Panes (Full Left + 2 Right)' },
  { id: 'left-2-right-1', label: '3 Panes (2 Left + Full Right)' },
  { id: 'top-1-bottom-2', label: '3 Panes (Full Top + 2 Bottom)' },
  { id: 'top-2-bottom-1', label: '3 Panes (2 Top + Full Bottom)' },
  { id: 'grid-2x2', label: '4 Panes (2×2 Grid)' },
];

const LayoutIcon: React.FC<{ mode: PaneLayoutMode }> = ({ mode }) => {
  const s = 'currentColor';
  return (
    <svg width={16} height={13} viewBox="0 0 16 13" fill="none" aria-hidden="true">
      <rect x={0.75} y={0.75} width={14.5} height={11.5} rx={1.8} stroke={s} strokeWidth={1.2} />
      {mode === 'cols-2' && <line x1={8} y1={1} x2={8} y2={12} stroke={s} strokeWidth={1.2} />}
      {mode === 'rows-2' && <line x1={1} y1={6.5} x2={15} y2={6.5} stroke={s} strokeWidth={1.2} />}
      {mode === 'left-1-right-2' && (
        <>
          <line x1={7.5} y1={1} x2={7.5} y2={12} stroke={s} strokeWidth={1.2} />
          <line x1={7.5} y1={6.5} x2={15} y2={6.5} stroke={s} strokeWidth={1.2} />
        </>
      )}
      {mode === 'left-2-right-1' && (
        <>
          <line x1={8.5} y1={1} x2={8.5} y2={12} stroke={s} strokeWidth={1.2} />
          <line x1={1} y1={6.5} x2={8.5} y2={6.5} stroke={s} strokeWidth={1.2} />
        </>
      )}
      {mode === 'top-1-bottom-2' && (
        <>
          <line x1={1} y1={6.2} x2={15} y2={6.2} stroke={s} strokeWidth={1.2} />
          <line x1={8} y1={6.2} x2={8} y2={12} stroke={s} strokeWidth={1.2} />
        </>
      )}
      {mode === 'top-2-bottom-1' && (
        <>
          <line x1={1} y1={6.8} x2={15} y2={6.8} stroke={s} strokeWidth={1.2} />
          <line x1={8} y1={1} x2={8} y2={6.8} stroke={s} strokeWidth={1.2} />
        </>
      )}
      {mode === 'grid-2x2' && (
        <>
          <line x1={8} y1={1} x2={8} y2={12} stroke={s} strokeWidth={1.2} />
          <line x1={1} y1={6.5} x2={15} y2={6.5} stroke={s} strokeWidth={1.2} />
        </>
      )}
    </svg>
  );
};

export const WorkspacePanes: React.FC<WorkspacePanesProps> = ({
  onExportPage,
  onOpenCommandPalette,
}) => {
  const {
    state,
    editMode,
    setEditMode,
    autoZoom,
    toggleAutoZoom,
    canUndo,
    canRedo,
    undo,
    redo,
    toggleSidebar,
    openPage,
    setLayoutMode,
    flipLayout,
    setSplitRatios,
  } = useWorkspace();
  const gridRef = useRef<HTMLDivElement | null>(null);
  const notesSnap = useNotesSnapshot();
  const notesOpenCount = openNoteCount(notesSnap);
  const notesListening = isAnyListenerAlive(notesSnap);

  const [fullWidthText, setFullWidthText] = useState(() => {
    try { return localStorage.getItem('diaflex.fullWidthText') === 'true'; }
    catch { return false; }
  });
  const [toolbarHidden, setToolbarHidden] = useState(() => {
    try { return localStorage.getItem('diaflex.toolbarHidden') === 'true'; }
    catch { return false; }
  });
  const toolbarLabel = toolbarHidden ? 'Show workspace toolbar' : 'Hide workspace toolbar';
  const toolbarToggle = (
    <button type="button" className="icon-btn" title={toolbarLabel} aria-label={toolbarLabel}
      aria-expanded={!toolbarHidden}
      onMouseDown={e => e.stopPropagation()}
      onClick={() => {
        setToolbarHidden(!toolbarHidden);
        try { localStorage.setItem('diaflex.toolbarHidden', String(!toolbarHidden)); }
        catch { /* The toggle still works with storage disabled. */ }
      }}>
      {toolbarHidden ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
    </button>
  );

  // Track the originating tab as well as the page so a follow-up can return to its source.
  const drillSourcesByTarget = useMemo(() => {
    const map = new Map<string, DrillParentSource[]>();
    const add = (targetId: string, source: DrillParentSource) => {
      const list = map.get(targetId) ?? [];
      list.push(source);
      map.set(targetId, list);
    };
    const pages = Object.values(state.pages);

    for (const page of pages) {
      for (const blk of flattenLeafBlocks(page.blocks)) {
        if (!isCanvas(blk)) continue;
        for (const tab of listCanvasTabs(blk)) {
          if ('scene' in tab) {
            for (const o of tab.scene.objects) if (o.drillDownPageId) add(o.drillDownPageId, {
              parentPageId: page.id, parentPageTitle: page.title, blockId: blk.id, tabId: tab.id,
              sourceKind: 'scene', sourceId: o.id, sourceLabel: o.label || o.id, color: 'var(--accent)',
            });
            continue;
          }
          if ('sketch' in tab) {
            for (const el of tab.sketch.elements) {
              if (el.isDeleted || typeof el.link !== 'string') continue;
              const ref = parseSketchLink(el.link);
              const target = ref && resolvePageRef(state.pages, ref, page.id);
              if (!target || target.id === page.id) continue;
              const label = el.text ?? tab.sketch.elements.find(t => t.containerId === el.id)?.text;
              add(target.id, {
                parentPageId: page.id, parentPageTitle: page.title, blockId: blk.id, tabId: tab.id,
                sourceKind: 'sketch', sourceId: String(el.id), sourceLabel: String(label || tab.title),
                color: 'var(--accent)',
              });
            }
            continue;
          }
          for (const n of tab.diagram.nodes) {
            if (!n.drillDownPageId) continue;
            add(n.drillDownPageId, {
              parentPageId: page.id,
              parentPageTitle: page.title,
              blockId: blk.id, tabId: tab.id,
              sourceKind: 'node',
              sourceId: n.id,
              sourceLabel: n.label.replace(/\n/g, ' '),
              color: (COLOR_MAP[n.color] ?? COLOR_MAP.gray).stroke,
            });
          }
          for (const sg of tab.diagram.subgraphs) {
            if (!sg.drillDownPageId) continue;
            add(sg.drillDownPageId, {
              parentPageId: page.id,
              parentPageTitle: page.title,
              blockId: blk.id, tabId: tab.id,
              sourceKind: 'subgraph',
              sourceId: sg.id,
              sourceLabel: sg.title,
              color: (COLOR_MAP[sg.color] ?? COLOR_MAP.gray).stroke,
            });
          }
        }
      }
    }

    // Text links count too, except links back up to an ancestor (those are "up", not "down")
    for (const page of pages) {
      const ancestors = new Set<string>([page.id]);
      for (let cur = page.parentId; cur && !ancestors.has(cur); cur = state.pages[cur]?.parentId ?? null) {
        ancestors.add(cur);
      }
      const seen = new Set<string>();
      for (const blk of flattenLeafBlocks(page.blocks)) {
        if (blk.type !== 'markdown' || !blk.content.includes('[[')) continue;
        for (const link of extractPageLinks(blk.content)) {
          const target = resolvePageRef(state.pages, link.ref, page.id);
          if (!target || ancestors.has(target.id) || seen.has(target.id)) continue;
          seen.add(target.id);
          add(target.id, {
            parentPageId: page.id,
            parentPageTitle: page.title,
            blockId: blk.id,
            sourceKind: 'link',
            sourceId: target.id,
            sourceLabel: link.label ?? target.title,
            color: 'var(--accent)',
          });
        }
      }
    }
    return map;
  }, [state.pages]);

  const openDrillLinkMap = useMemo(() => openConnections(
    state.panes.map(p => p.pageId), state.pages, drillSourcesByTarget
  ), [state.panes, state.pages, drillSourcesByTarget]);

  const mode = state.layoutMode;
  const colPct = Math.round(state.splitColRatio * 1000) / 10;
  const rowPct = Math.round(state.splitRowRatio * 1000) / 10;

  const hasColSplit = mode !== 'single' && mode !== 'rows-2';
  const hasRowSplit = mode !== 'single' && mode !== 'cols-2';

  const gridStyle: React.CSSProperties = {
    gridTemplateColumns: hasColSplit ? `${colPct}% ${100 - colPct}%` : '100%',
    gridTemplateRows: hasRowSplit ? `${rowPct}% ${100 - rowPct}%` : '100%',
  };

  const getSlotStyle = (idx: number, layout = mode): React.CSSProperties => {
    switch (layout) {
      case 'single':
        return { gridColumn: '1', gridRow: '1' };
      case 'cols-2':
        return { gridColumn: idx === 0 ? '1' : '2', gridRow: '1' };
      case 'rows-2':
        return { gridColumn: '1', gridRow: idx === 0 ? '1' : '2' };
      case 'left-1-right-2':
        if (idx === 0) return { gridColumn: '1', gridRow: '1 / 3' };
        if (idx === 1) return { gridColumn: '2', gridRow: '1' };
        return { gridColumn: '2', gridRow: '2' };
      case 'left-2-right-1':
        if (idx === 0) return { gridColumn: '1', gridRow: '1' };
        if (idx === 1) return { gridColumn: '1', gridRow: '2' };
        return { gridColumn: '2', gridRow: '1 / 3' };
      case 'top-1-bottom-2':
        if (idx === 0) return { gridColumn: '1 / 3', gridRow: '1' };
        if (idx === 1) return { gridColumn: '1', gridRow: '2' };
        return { gridColumn: '2', gridRow: '2' };
      case 'top-2-bottom-1':
        if (idx === 0) return { gridColumn: '1', gridRow: '1' };
        if (idx === 1) return { gridColumn: '2', gridRow: '1' };
        return { gridColumn: '1 / 3', gridRow: '2' };
      case 'grid-2x2':
        if (idx === 0) return { gridColumn: '1', gridRow: '1' };
        if (idx === 1) return { gridColumn: '2', gridRow: '1' };
        if (idx === 2) return { gridColumn: '1', gridRow: '2' };
        return { gridColumn: '2', gridRow: '2' };
    }
  };

  const [preview, setPreview] = useState<PaneDrop | null | undefined>();
  useEffect(() => {
    const clear = () => setPreview(undefined);
    window.addEventListener('dragend', clear);
    window.addEventListener('drop', clear);
    return () => {
      window.removeEventListener('dragend', clear);
      window.removeEventListener('drop', clear);
    };
  }, []);

  const handlePageDrag = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes(PAGE_DRAG_TYPE)) return;
    e.preventDefault();
    e.stopPropagation();
    const grid = e.currentTarget.getBoundingClientRect();
    const pane = (e.target as Element).closest<HTMLElement>('[data-pane-id]');
    const target = state.panes.findIndex((p) => p.id === pane?.dataset.paneId);
    const x = (e.clientX - grid.left) / grid.width;
    const y = (e.clientY - grid.top) / grid.height;
    const plan = planPaneDrop(state, target, x, y);
    if (e.type === 'drop') {
      setPreview(undefined);
      const id = e.dataTransfer.getData(PAGE_DRAG_TYPE);
      if (plan && state.pages[id]) openPage(id, { drop: { target, x, y } });
      return;
    }
    e.dataTransfer.dropEffect = plan ? 'copy' : 'none';
    setPreview((last) => last?.mode === plan?.mode && last?.index === plan?.index && last !== undefined ? last : plan);
  };

  const startSplitDrag = (axis: 'col' | 'row', e: React.PointerEvent) => {
    e.preventDefault();
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect) return;
    const onMove = (ev: PointerEvent) => {
      if (axis === 'col') {
        setSplitRatios((ev.clientX - rect.left) / rect.width, undefined);
      } else {
        setSplitRatios(undefined, (ev.clientY - rect.top) / rect.height);
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const visiblePanes = state.panes.slice(0, 4);
  // Only move CSS grid slots. Re-inserting a scroller into the DOM resets scroll and focus.
  const mountedPanes = [...visiblePanes].sort((a, b) => a.id.localeCompare(b.id));

  return (
    <main className={`workspace-main${fullWidthText ? ' full-width-text' : ''}`}>
      <div className="workspace-topbar" hidden={toolbarHidden}>
        <div className="topbar-left">
          {!toolbarHidden && toolbarToggle}
          {state.sidebarCollapsed && (
            <button
              type="button"
              className="icon-btn"
              title="Expand sidebar"
              aria-label="Expand sidebar"
              onClick={toggleSidebar}
            >
              <PanelLeftOpen size={15} />
            </button>
          )}
          <div className="layout-switcher" role="group" aria-label="Pane layout">
            {LAYOUT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`layout-btn${mode === opt.id ? ' active' : ''}`}
                title={opt.label}
                aria-label={opt.label}
                aria-pressed={mode === opt.id}
                onClick={() => setLayoutMode(opt.id)}
              >
                <LayoutIcon mode={opt.id} />
              </button>
            ))}
          </div>
          <div className="layout-switcher" role="group" aria-label="Swap panes">
            <button type="button" className="layout-btn" disabled={!hasColSplit}
              title="Swap left and right panes" aria-label="Swap left and right panes"
              onClick={() => flipLayout('horizontal')}>
              <ArrowLeftRight size={15} />
            </button>
            <button type="button" className="layout-btn" disabled={!hasRowSplit}
              title="Swap top and bottom panes" aria-label="Swap top and bottom panes"
              onClick={() => flipLayout('vertical')}>
              <ArrowUpDown size={15} />
            </button>
          </div>
        </div>

        <div className="topbar-right">
          {(editMode || canUndo() || canRedo()) && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
              <button
                type="button"
                className="icon-btn"
                disabled={!canUndo()}
                title="Undo (Cmd+Z)"
                aria-label="Undo"
                onClick={undo}
              >
                <Undo2 size={14} />
              </button>
              <button
                type="button"
                className="icon-btn"
                disabled={!canRedo()}
                title="Redo (Cmd+Shift+Z)"
                aria-label="Redo"
                onClick={redo}
              >
                <Redo2 size={14} />
              </button>
            </div>
          )}

          <button
            type="button"
            className={`icon-btn${fullWidthText ? ' active' : ''}`}
            aria-label="Full width text"
            aria-pressed={fullWidthText}
            title={fullWidthText ? 'Center text in each pane' : 'Use full width text in all panes'}
            onClick={() => {
              setFullWidthText(!fullWidthText);
              try { localStorage.setItem('diaflex.fullWidthText', String(!fullWidthText)); }
              catch { /* Keep the session preference if storage is unavailable. */ }
            }}
          >
            <UnfoldHorizontal size={15} />
          </button>

          <button
            type="button"
            className={`btn btn-sm auto-zoom-btn${autoZoom ? ' active' : ''}`}
            aria-pressed={autoZoom}
            title={
              autoZoom
                ? 'Auto-Zoom ON: mouse wheel zooms any hovered diagram or sketch (Alt+Z to toggle)'
                : 'Auto-Zoom OFF: mouse wheel scrolls the page; click a diagram or sketch to zoom it (Alt+Z to toggle)'
            }
            onClick={toggleAutoZoom}
          >
            <ScanSearch size={13} />
            <span>Auto-Zoom</span>
            <kbd>⌥Z</kbd>
          </button>

          <div className="mode-toggle" role="group" aria-label="Workspace mode">
            <button
              type="button"
              className={`mode-btn${!editMode ? ' active' : ''}`}
              title="View / Explore mode (Cmd+E)"
              aria-pressed={!editMode}
              onClick={() => setEditMode(false)}
            >
              <Eye size={12} /> View
            </button>
            <button
              type="button"
              className={`mode-btn${editMode ? ' active' : ''}`}
              title="Edit mode (Cmd+E)"
              aria-pressed={editMode}
              onClick={() => setEditMode(true)}
            >
              <Pencil size={12} /> Edit
            </button>
          </div>

          <button
            type="button"
            className="btn btn-sm btn-ghost notes-toggle-btn"
            title="Notes and history (N)"
            aria-label={`Notes queue, ${notesOpenCount} open`}
            onClick={() => window.dispatchEvent(new CustomEvent(TOGGLE_NOTES_PANEL_EVENT))}
          >
            <Inbox size={13} />
            {notesOpenCount > 0 && <span className="notes-badge">{notesOpenCount}</span>}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            title="Command Palette (Cmd+K)"
            onClick={onOpenCommandPalette}
          >
            <Search size={13} />
            <kbd>⌘K</kbd>
          </button>
          <AiLinkIndicator listening={notesListening} />
        </div>
      </div>

      {/* 1–4 Pane 2D Grid */}
      <div ref={gridRef} className="panes-grid" style={gridStyle}
        onDragOverCapture={handlePageDrag} onDropCapture={handlePageDrag}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPreview(undefined);
        }}>
        {preview !== undefined && (
          <div className="pane-drop-preview" style={{
            gridTemplateColumns: preview?.mode === 'rows-2' ? '100%' : `${colPct}% ${100 - colPct}%`,
            gridTemplateRows: preview?.mode === 'cols-2' ? '100%' : `${rowPct}% ${100 - rowPct}%`,
          }}>
            {preview ? (
              <div className="pane-drop-slot" style={getSlotStyle(preview.index, preview.mode)}><span>Open in pane</span></div>
            ) : <span>All four panes are in use</span>}
          </div>
        )}
        {mountedPanes.map((pane) => {
          const idx = visiblePanes.indexOf(pane);
          const parentSources = pane.pageId ? drillSourcesByTarget.get(pane.pageId) ?? [] : [];
          const activeLink = pane.pageId ? openDrillLinkMap[pane.pageId] : undefined;
          return (
            <PagePane
              key={pane.id}
              toolbarToggle={toolbarHidden && idx === 0 ? toolbarToggle : null}
              pane={pane}
              slotStyle={getSlotStyle(idx)}
              isActive={pane.id === state.activePaneId}
              canClose={visiblePanes.length > 1}
              sources={drillSourcesByTarget}
              parentSources={parentSources}
              activeDrillLink={activeLink}
              openDrillLinkMap={openDrillLinkMap}
              onExportPage={onExportPage}
            />
          );
        })}

        {/* Draggable Vertical Column Splitter */}
        {hasColSplit && (
          <div
            className="grid-splitter-v"
            style={{
              left: `calc(${colPct}% - 3px)`,
              top: mode === 'top-1-bottom-2' ? `${rowPct}%` : '0',
              height:
                mode === 'top-1-bottom-2'
                  ? `${100 - rowPct}%`
                  : mode === 'top-2-bottom-1'
                  ? `${rowPct}%`
                  : '100%',
            }}
            onPointerDown={(e) => startSplitDrag('col', e)}
          />
        )}

        {/* Draggable Horizontal Row Splitter */}
        {hasRowSplit && (
          <div
            className="grid-splitter-h"
            style={{
              top: `calc(${rowPct}% - 3px)`,
              left: mode === 'left-1-right-2' ? `${colPct}%` : '0',
              width:
                mode === 'left-1-right-2'
                  ? `${100 - colPct}%`
                  : mode === 'left-2-right-1'
                  ? `${colPct}%`
                  : '100%',
            }}
            onPointerDown={(e) => startSplitDrag('row', e)}
          />
        )}
      </div>
      <DiagramLightbox sources={drillSourcesByTarget} />
    </main>
  );
};
