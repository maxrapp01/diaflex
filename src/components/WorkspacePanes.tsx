import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AiLinkIndicator } from './AiLinkIndicator';
import { Eye, Inbox, Moon, PanelLeftOpen, Pencil, Redo2, ScanSearch, Search, Sun, TextSelect, Undo2 } from 'lucide-react';
import { OPEN_CAPTURE_EVENT, TOGGLE_NOTES_PANEL_EVENT } from '../notes/notesApi';
import { isAnyListenerAlive, openNoteCount, useNotesSnapshot } from '../notes/useNotes';
import { COLOR_MAP } from '../grammar/visualGrammar';
import { useWorkspace } from '../store/workspaceStore';
import type { DrillLink, PaneLayoutMode } from '../types/model';
import { flattenLeafBlocks } from '../utils/pageBlocks';
import { extractPageLinks, resolvePageRef } from '../utils/pageLinks';
import { getEffectiveScheme, subscribeColorScheme, toggleColorScheme } from '../utils/theme';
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
    setLayoutMode,
    setSplitRatios,
  } = useWorkspace();
  const gridRef = useRef<HTMLDivElement | null>(null);
  const notesSnap = useNotesSnapshot();
  const notesOpenCount = openNoteCount(notesSnap);
  const notesListening = isAnyListenerAlive(notesSnap);
  const [scheme, setScheme] = useState<'light' | 'dark'>(getEffectiveScheme);

  useEffect(() => subscribeColorScheme(() => setScheme(getEffectiveScheme())), []);

  // Every way down into a page: diagram nodes / subgraphs that drill into it, and text links to it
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
        if (blk.type !== 'diagram') continue;
        for (const n of blk.diagram.nodes) {
          if (!n.drillDownPageId) continue;
          add(n.drillDownPageId, {
            parentPageId: page.id,
            parentPageTitle: page.title,
            blockId: blk.id,
            sourceKind: 'node',
            sourceId: n.id,
            sourceLabel: n.label.replace(/\n/g, ' '),
            color: (COLOR_MAP[n.color] ?? COLOR_MAP.gray).stroke,
          });
        }
        for (const sg of blk.diagram.subgraphs) {
          if (!sg.drillDownPageId) continue;
          add(sg.drillDownPageId, {
            parentPageId: page.id,
            parentPageTitle: page.title,
            blockId: blk.id,
            sourceKind: 'subgraph',
            sourceId: sg.id,
            sourceLabel: sg.title,
            color: (COLOR_MAP[sg.color] ?? COLOR_MAP.gray).stroke,
          });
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

  // A drill-down is "live" while its parent and child are both on screen. The child pane is
  // outlined in the colour of the node / subgraph / link it was opened from.
  const openDrillLinkMap = useMemo(() => {
    const openPageIds = new Set(state.panes.map((p) => p.pageId));
    const map: Record<string, DrillLink> = {};
    let idx = 1;
    for (const pane of state.panes) {
      if (map[pane.pageId]) continue;
      const sources = drillSourcesByTarget.get(pane.pageId) ?? [];
      const openParent = sources.find((s) => s.parentPageId !== pane.pageId && openPageIds.has(s.parentPageId));
      if (openParent) {
        map[pane.pageId] = { color: openParent.color, index: idx, parentPageId: openParent.parentPageId };
        idx++;
      }
    }
    return map;
  }, [state.panes, drillSourcesByTarget]);

  const mode = state.layoutMode;
  const colPct = Math.round(state.splitColRatio * 1000) / 10;
  const rowPct = Math.round(state.splitRowRatio * 1000) / 10;

  const hasColSplit = mode !== 'single' && mode !== 'rows-2';
  const hasRowSplit = mode !== 'single' && mode !== 'cols-2';

  const gridStyle: React.CSSProperties = {
    gridTemplateColumns: hasColSplit ? `${colPct}% ${100 - colPct}%` : '100%',
    gridTemplateRows: hasRowSplit ? `${rowPct}% ${100 - rowPct}%` : '100%',
  };

  const getSlotStyle = (idx: number): React.CSSProperties => {
    switch (mode) {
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

  return (
    <main className="workspace-main">
      {/* Compact Workspace Topbar: Pane Grid Layouts + Theme Toggle */}
      <div className="workspace-topbar">
        <div className="topbar-left">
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

          <AiLinkIndicator />
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            title="Ask about an area or highlighted text (Space)"
            aria-label="Ask about an area or highlighted text"
            onClick={() => window.dispatchEvent(new CustomEvent(OPEN_CAPTURE_EVENT))}
          >
            <TextSelect size={13} />
            <span>Ask</span>
            <kbd>Space</kbd>
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost notes-toggle-btn"
            title={`Notes queue (N)${notesListening ? ': AI listening' : ''}`}
            aria-label={`Notes queue, ${notesOpenCount} open`}
            onClick={() => window.dispatchEvent(new CustomEvent(TOGGLE_NOTES_PANEL_EVENT))}
          >
            <Inbox size={13} />
            {notesOpenCount > 0 && <span className="notes-badge">{notesOpenCount}</span>}
            {notesListening && <span className="listen-dot is-on" />}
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
          <button
            type="button"
            className="btn btn-sm"
            title={scheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={scheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={() => setScheme(toggleColorScheme())}
          >
            {scheme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
            <span>{scheme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
        </div>
      </div>

      {/* 1–4 Pane 2D Grid */}
      <div ref={gridRef} className="panes-grid" style={gridStyle}>
        {visiblePanes.map((pane, idx) => {
          const parentSources = drillSourcesByTarget.get(pane.pageId) ?? [];
          const activeLink = openDrillLinkMap[pane.pageId];
          return (
            <PagePane
              key={pane.id}
              pane={pane}
              slotStyle={getSlotStyle(idx)}
              isActive={pane.id === state.activePaneId}
              canClose={visiblePanes.length > 1}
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
    </main>
  );
};
