import { isMappings, OverviewButton } from '../mappings/Overview';
import { CanvasContext } from './CanvasContext';
import { ConnectionCue } from './ConnectionCue';
import { Popover } from './Popover';
import { usePaneScroll } from './usePaneScroll';
import { SceneEditor } from '../scene/SceneEditor';
import { isCanvas, canvasView } from '../utils/sketchTabs';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Box,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  ChevronRight,
  Columns2,
  Crosshair,
  Download,
  FilePlus,
  FileText,
  Folder,
  Network,
  MoreVertical,
  PenTool,
  Pin,
  PinOff,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useWorkspace } from '../store/workspaceStore';
import type { DrillLink, LeafBlock, PaneItem } from '../types/model';
import { findBlockById, flattenLeafBlocks } from '../utils/pageBlocks';
import { ColumnsBlockView } from './ColumnsBlockView';
import { DiagramEditor } from './DiagramEditor';
import { EmptyPanePicker } from './EmptyPanePicker';
import { MarkdownBlockView } from './MarkdownBlock';
import { PdfPaneView } from './PdfPaneView';
import { SketchEditor } from './SketchEditor';

export interface DrillParentSource {
  parentPageId: string;
  parentPageTitle: string;
  blockId: string;
  /** The originating canvas tab, including mixed diagram and sketch tabs. */
  tabId?: string;
  sourceKind: 'node' | 'subgraph' | 'scene' | 'sketch' | 'link';
  sourceId: string;
  sourceLabel: string;
  /** Fallback colour when only one end is visible. */
  color: string;
}

/** Page title: plain heading until you double-click it (one click in Edit mode). */
const PageTitle: React.FC<{ title: string; editable: boolean; onRename: (title: string) => void }> = ({
  title,
  editable,
  onRename,
}) => {
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => setDraft(null), [title]);

  if (draft === null) {
    return (
      <h1
        className={`page-title-static${editable ? ' is-editable' : ''}`}
        title={editable ? 'Click to rename' : 'Double-click to rename'}
        onClick={(e) => {
          if (editable || e.detail === 2) setDraft(title);
        }}
      >
        {title}
      </h1>
    );
  }
  const commit = () => {
    const next = draft.trim();
    setDraft(null);
    if (next && next !== title) onRename(next);
  };
  return (
    <input
      autoFocus
      className="page-title-input"
      value={draft}
      aria-label="Page title"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') setDraft(null);
      }}
    />
  );
};

interface PagePaneProps {
  toolbarToggle?: React.ReactNode;
  pane: PaneItem;
  slotStyle: React.CSSProperties;
  isActive: boolean;
  canClose: boolean;
  sources: Map<string, DrillParentSource[]>;
  parentSources: DrillParentSource[];
  activeDrillLink?: DrillLink;
  openDrillLinkMap: Record<string, DrillLink>;
  onExportPage: (pageId: string) => void;
}

export const PagePane: React.FC<PagePaneProps> = ({
  pane,
  slotStyle,
  isActive,
  canClose,
  sources,
  parentSources,
  activeDrillLink,
  openDrillLinkMap,
  onExportPage,
  toolbarToggle,
}) => {
  const {
    activeSketchTabs,
    state,
    editMode,
    setActivePane,
    togglePaneSticky,
    setPaneFocusedBlock,
    closePane,
    openPage,
    canGoBack,
    canGoForward,
    goBackPane,
    goForwardPane,
    renamePage,
    createPage,
    addBlock,
    splitBlockIntoColumns,
    updateMarkdownBlock,
    commitMarkdownBlock,
    deleteBlock,
    moveBlock,
    getPagePath,
    hoveredLinkPageId,
    setActiveSketchTab,
    setHoveredLinkPageId,
    setTargetPane,
  } = useWorkspace();
  /** Pane-header slot a focused diagram/sketch renders its toolbar into (one row instead of two) */
  const [toolbarHost, setToolbarHost] = useState<HTMLElement | null>(null);

  const page = pane.pageId ? state.pages[pane.pageId] : undefined;
  const path = useMemo(() => (page ? getPagePath(page.id) : []), [page, getPagePath]);
  const childPages = useMemo(
    () =>
      page
        ? Object.values(state.pages)
            .filter((p) => p.parentId === page.id)
            .sort((a, b) => a.order - b.order)
        : [],
    [page, state.pages]
  );

  const rawFocused = page && pane.focusedBlockId ? findBlockById(page.blocks, pane.focusedBlockId) : undefined;
  const focusedBlock =
    isCanvas(rawFocused) ? canvasView(rawFocused, activeSketchTabs[rawFocused.id]) : undefined;
  const scroll = usePaneScroll(pane, Boolean(page && !page.pdf && !focusedBlock));
  const isTarget = state.targetPaneId === pane.id;
  const targetButton = (
    <button
      type="button"
      className={`icon-btn target-pane-btn${isTarget ? ' is-on' : ''}`}
      title={
        isTarget
          ? 'Target pane: middle-click on any page link opens it here. Press T to turn off'
          : 'Target pane: middle-click opens pages here (T)'
      }
      aria-label={isTarget ? 'Stop using this pane as the target pane' : 'Make this the target pane for middle-click'}
      aria-keyshortcuts="t"
      aria-pressed={isTarget}
      onClick={() => setTargetPane(isTarget ? null : pane.id)}
    >
      <Crosshair size={14} />
    </button>
  );

  // An empty pane (new layout slot): a page picker until something is opened here
  if (pane.pageId === null) {
    return (
      <section
        tabIndex={-1} data-pane-id={pane.id}
        className={`pane-shell is-empty${isActive ? ' is-active' : ''}${isTarget ? ' is-target' : ''}`}
        style={slotStyle}
        onMouseDown={() => setActivePane(pane.id)}
      >
        <header className="pane-header">
          {toolbarToggle}
          <div className="pane-breadcrumbs">
            <span className="empty-pane-label">Empty pane</span>
          </div>
          <div className="pane-header-actions">
            {targetButton}
            {canClose && (
              <button
                type="button"
                className="icon-btn"
                title="Close pane"
                aria-label="Close pane"
                onClick={() => closePane(pane.id)}
              >
                <X size={14} />
              </button>
            )}
          </div>
        </header>
        <EmptyPanePicker paneId={pane.id} />
      </section>
    );
  }

  if (!page) return null;

  const renderLeafBlock = (leaf: LeafBlock) => {
    if (leaf.type === 'markdown') {
      return (
        <MarkdownBlockView
          blockId={leaf.id}
          pageId={page.id}
          paneId={pane.id}
          content={leaf.content}
          editable={editMode}
          openDrillLinkMap={openDrillLinkMap}
          onChange={(next) => updateMarkdownBlock(page.id, leaf.id, next)}
          onDone={() => commitMarkdownBlock(page.id, leaf.id)}
        />
      );
    }
    const view = canvasView(leaf, activeSketchTabs[leaf.id]);
    if (view.type === 'scene') return (
      <SceneEditor pageId={page.id} block={view} paneId={pane.id} focused={false}
        onToggleFocus={() => setPaneFocusedBlock(pane.id, leaf.id)}
        onOpenInNewPane={() => openPage(page.id, { newPane: true, focusedBlockId: leaf.id, sourcePaneId: pane.id })} />
    );
    if (view.type === 'sketch') {
      return (
        <SketchEditor
          openDrillLinkMap={openDrillLinkMap}
          pageId={page.id}
          block={view}
          paneId={pane.id}
          focused={false}
          onToggleFocus={() => setPaneFocusedBlock(pane.id, leaf.id)}
          onOpenInNewPane={() =>
            openPage(page.id, {
              newPane: true,
              focusedBlockId: leaf.id,
              sourcePaneId: pane.id,
            })
          }
        />
      );
    }
    return (
      <DiagramEditor
        key={view.id + view.activeTab.id}
        pageId={page.id}
        block={view}
        paneId={pane.id}
        focused={false}
        openDrillLinkMap={openDrillLinkMap}
        onToggleFocus={() => setPaneFocusedBlock(pane.id, leaf.id)}
        onOpenInNewPane={() =>
          openPage(page.id, {
            newPane: true,
            focusedBlockId: leaf.id,
            sourcePaneId: pane.id,
          })
        }
      />
    );
  };

  // Where this page was drilled into from: the source whose page is open beside it, else the
  // first diagram node / subgraph that points here (a mere text mention is not a parent)
  const primaryParent =
    (activeDrillLink && parentSources.find((s) => s.parentPageId === activeDrillLink.parentPageId)) ??
    parentSources.find((s) => s.sourceKind !== 'link' && s.parentPageId !== page.id);

  const isLinkHovered = Boolean(activeDrillLink && hoveredLinkPageId === pane.pageId);
  // Use the pane itself so the expanded edge target never blocks controls or scrolling.
  const traceConnection = (event: React.MouseEvent<HTMLElement>) => {
    if (!activeDrillLink) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const edge = Math.min(event.clientX - rect.left, rect.right - event.clientX,
      event.clientY - rect.top, rect.bottom - event.clientY);
    const hot = edge <= 12 || (event.target as Element).closest('.pane-header');
    if (hot) setHoveredLinkPageId(page.id);
    else if (!hot && isLinkHovered) setHoveredLinkPageId(null);
  };

  return (
    <section
      tabIndex={-1} data-pane-id={pane.id}
      data-page-id={page.id}
      onMouseMove={activeDrillLink ? traceConnection : undefined}
      onMouseLeave={() => { if (isLinkHovered) setHoveredLinkPageId(null); }}
      className={`pane-shell${isActive ? ' is-active' : ''}${isTarget ? ' is-target' : ''}${pane.sticky ? ' is-sticky' : ''}${activeDrillLink ? ' is-drill-child' : ''}`}
      style={
        activeDrillLink
          ? ({ ...slotStyle, '--link-color': activeDrillLink.color } as React.CSSProperties)
          : slotStyle
      }
      onMouseDown={() => setActivePane(pane.id)}
    >
      <ConnectionCue key={"cue-" + scroll.visit} pane={pane} sources={sources} links={openDrillLinkMap} />
      {/* This outline uses the same ink as the source badge. */}
      {activeDrillLink && (
        <div className={`pane-link-outline${isLinkHovered ? ' is-hot' : ''}`} aria-hidden="true">
          <svg width="100%" height="100%">
            <rect x="0" y="0" width="100%" height="100%" rx="7" />
          </svg>
        </div>
      )}
      <header className={`pane-header${focusedBlock ? ' has-block' : ''}`}>
        {toolbarToggle}
        <div className="pane-breadcrumbs">
          {focusedBlock ? (
            <button
              type="button"
              className="icon-btn"
              title="Back to full page"
              onClick={() => setPaneFocusedBlock(pane.id, undefined)}
            >
              <ArrowLeft size={14} />
            </button>
          ) : (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 1, marginRight: 2 }}>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 22, height: 22, minWidth: 22 }}
                disabled={!canGoBack(pane.id)}
                title="Back (Cmd+[ or mouse back)"
                aria-label="Go back in pane history"
                onClick={() => goBackPane(pane.id)}
              >
                <ArrowLeft size={13} />
              </button>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 22, height: 22, minWidth: 22 }}
                disabled={!canGoForward(pane.id)}
                title="Forward (Cmd+] or mouse forward)"
                aria-label="Go forward in pane history"
                onClick={() => goForwardPane(pane.id)}
              >
                <ArrowRight size={13} />
              </button>
            </div>
          )}
          {activeDrillLink && (
            <span
              className="drill-link-badge"
              style={{ background: activeDrillLink.color }}
              title={`Opened from "${primaryParent?.sourceLabel ?? 'a node'}" in ${primaryParent?.parentPageTitle ?? 'the parent page'}`}
            >
              {activeDrillLink.index}
            </span>
          )}
          {focusedBlock && <CanvasContext pageId={page.id} pane={pane} block={focusedBlock} sources={sources} />}
          {path.map((crumb, idx) => (
            <React.Fragment key={crumb.id}>
              {idx > 0 && (
                <ChevronRight
                  size={12}
                  style={{ color: 'var(--text-muted)', flexShrink: 0 }}
                />
              )}
              <button
                type="button"
                data-page-link={crumb.id}
                className={`crumb-btn${idx === path.length - 1 ? ' current' : ''}`}
                title={focusedBlock && crumb.id === page.id ? 'Show full page' : `${crumb.title} (Cmd+Click to open in new pane)`}
                onClick={(e) => {
                  if (crumb.id === page.id && !focusedBlock) return;
                  if (crumb.id === page.id && focusedBlock) {
                    setPaneFocusedBlock(pane.id, undefined);
                    return;
                  }
                  openPage(crumb.id, {
                    newPane: e.metaKey || e.ctrlKey,
                    sourcePaneId: pane.id,
                  });
                }}
              >
                {crumb.title}
              </button>
            </React.Fragment>
          ))}
          {primaryParent && (
            <button
              type="button"
              data-page-link={primaryParent.parentPageId}
              className="drill-origin-chip"
              title={`${primaryParent.sourceKind === 'link' ? 'Linked from' : 'Opened from'} "${primaryParent.sourceLabel}" in ${primaryParent.parentPageTitle}${activeDrillLink ? ' (open beside)' : ''}. Click to go there (Cmd+Click: side by side)`}
              onClick={(e) => {
                if (primaryParent.tabId) setActiveSketchTab(primaryParent.blockId, primaryParent.tabId);
                const existing = state.panes.find(p => p.pageId === primaryParent.parentPageId);
                if (existing && !e.metaKey && !e.ctrlKey) {
                  setActivePane(existing.id);
                  if (existing.focusedBlockId && existing.focusedBlockId !== primaryParent.blockId)
                    setPaneFocusedBlock(existing.id, undefined);
                } else {
                  openPage(primaryParent.parentPageId, {
                    newPane: e.metaKey || e.ctrlKey, sourcePaneId: pane.id,
                  });
                }
                requestAnimationFrame(() => {
                  const parent = CSS.escape(primaryParent.parentPageId);
                  const source = CSS.escape(primaryParent.blockId);
                  document.querySelector(`.pane-shell[data-page-id="${parent}"] [data-block-id="${source}"]`)
                    ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
                });
              }}
            >
              <span className="drill-dot" style={{ background: activeDrillLink?.color ?? primaryParent.color }} />
              <ArrowUpLeft size={11} />
              <span className="drill-origin-label">{primaryParent.sourceLabel}</span>
            </button>
          )}
        </div>

        {focusedBlock && <div className="pane-header-block" ref={setToolbarHost} />}

        <div className="pane-header-actions">
          {path[0] && isMappings(path[0].title) && <OverviewButton />}
          {focusedBlock ? (
            <Popover label="Pane actions" button={isTarget ? <Crosshair size={15} color="var(--accent)" /> : <MoreVertical size={15} />}>
              <button aria-keyshortcuts="t" onClick={() => setTargetPane(isTarget ? null : pane.id)}><Crosshair size={14} />{isTarget ? 'Unset target' : 'Set target pane'} <kbd>T</kbd></button>
              <button aria-keyshortcuts="f Alt+p" onClick={() => togglePaneSticky(pane.id)}>
                <Pin size={14} />{pane.sticky ? 'Unpin pane' : 'Pin pane'} <kbd>F</kbd>
              </button>
              <button onClick={() => openPage(page.id, { newPane: true, focusedBlockId: pane.focusedBlockId, sourcePaneId: pane.id })}>
                <Columns2 size={14} />Split pane
              </button>
              <button onClick={() => onExportPage(page.id)}><Download size={14} />Export page</button>
            </Popover>
          ) : <>
          {targetButton}
          <button
            type="button"
            className={`icon-btn${pane.sticky ? ' active' : ''}`}
            title={pane.sticky ? 'Unpin sticky pane (F)' : 'Pin as sticky pane (F)'}
            aria-keyshortcuts="f Alt+p"
            aria-label={pane.sticky ? 'Unpin sticky pane' : 'Pin as sticky pane'}
            onClick={() => togglePaneSticky(pane.id)}
          >
            {pane.sticky ? <PinOff size={14} /> : <Pin size={14} />}
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Split pane (open beside)"
            aria-label="Open this page in a new pane beside"
            onClick={() =>
              openPage(page.id, {
                newPane: true,
                focusedBlockId: pane.focusedBlockId,
                sourcePaneId: pane.id,
              })
            }
          >
            <Columns2 size={14} />
          </button>
          {!page.pdf && (
            <button
              type="button"
              className="icon-btn"
              title="Export page as Markdown"
              aria-label="Export page as Markdown"
              onClick={() => onExportPage(page.id)}
            >
              <Download size={14} />
            </button>
          )}
          </>}
          {canClose && (
            <button
              type="button"
              className="icon-btn"
              title="Close pane"
              aria-label="Close pane"
              onClick={() => closePane(pane.id)}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </header>

      {page.pdf ? (
        <PdfPaneView page={page} paneId={pane.id} isSticky={pane.sticky} />
      ) : focusedBlock && focusedBlock.type === 'diagram' ? (
        <div className="pane-body-focused" data-block-id={focusedBlock.id} data-block-type={focusedBlock.type}>
          <DiagramEditor
            key={focusedBlock.id + focusedBlock.activeTab.id}
            pageId={page.id}
            block={focusedBlock}
            paneId={pane.id}
            focused
            toolbarHost={toolbarHost}
            openDrillLinkMap={openDrillLinkMap}
            onToggleFocus={() => setPaneFocusedBlock(pane.id, undefined)}
          />
        </div>
      ) : focusedBlock?.type === 'scene' ? (
        <div className="pane-body-focused" data-block-id={focusedBlock.id} data-block-type="scene">
          <SceneEditor pageId={page.id} block={focusedBlock} paneId={pane.id} focused toolbarHost={toolbarHost}
            onToggleFocus={() => setPaneFocusedBlock(pane.id, undefined)} />
        </div>
      ) : focusedBlock && focusedBlock.type === 'sketch' ? (
        <div className="pane-body-focused" data-block-id={focusedBlock.id} data-block-type={focusedBlock.type}>
          <SketchEditor
            openDrillLinkMap={openDrillLinkMap}
            pageId={page.id}
            block={focusedBlock}
            paneId={pane.id}
            focused
            toolbarHost={toolbarHost}
            onToggleFocus={() => setPaneFocusedBlock(pane.id, undefined)}
          />
        </div>
      ) : (
        <div className="pane-body scroller" key={scroll.visit} ref={scroll.ref}>
          <div className="page-title-row">
            <PageTitle title={page.title} editable={editMode} onRename={(t) => renamePage(page.id, t)} />
          </div>

          <div className={`block-list${editMode ? ' is-editing' : ''}`}>
            {editMode && (
              <div className="block-insert-zone">
                <div className="block-insert-line" />
                <div className="block-insert-pills">
                  <button
                    type="button"
                    className="insert-pill"
                    onClick={() => addBlock(page.id, 'markdown', '__START__')}
                  >
                    <Plus size={11} /> Text
                  </button>
                  <button
                    type="button"
                    className="insert-pill"
                    onClick={() => addBlock(page.id, 'diagram', '__START__')}
                  >
                    <Plus size={11} /> Diagram
                  </button>
                  <button
                    type="button"
                    className="insert-pill"
                    onClick={() => addBlock(page.id, 'sketch', '__START__')}
                  >
                    <Plus size={11} /> Sketch
                  </button>
                  <button
                    type="button"
                    className="insert-pill"
                    onClick={() => addBlock(page.id, 'scene', '__START__')}
                  >
                    <Plus size={11} /> 3D
                  </button>
                  <button
                    type="button"
                    className="insert-pill"
                    onClick={() => addBlock(page.id, 'columns', '__START__')}
                  >
                    <Plus size={11} /> Columns
                  </button>
                </div>
                <div className="block-insert-line" />
              </div>
            )}

            {page.blocks.map((block, idx) => (
              <React.Fragment key={block.id}>
                <div
                  className="block-wrapper"
                  data-block-id={block.id}
                  data-block-type={block.type}
                >
                  {editMode && (
                    <div className="block-controls">
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 22, height: 22, minWidth: 22 }}
                        disabled={idx === 0}
                        title="Move block up"
                        onClick={() => moveBlock(page.id, block.id, 'up')}
                      >
                        <ArrowUp size={12} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 22, height: 22, minWidth: 22 }}
                        disabled={idx === page.blocks.length - 1}
                        title="Move block down"
                        onClick={() => moveBlock(page.id, block.id, 'down')}
                      >
                        <ArrowDown size={12} />
                      </button>
                      {block.type !== 'columns' && (
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 22, height: 22, minWidth: 22 }}
                          title="Split into 2 side-by-side columns"
                          onClick={() => splitBlockIntoColumns(page.id, block.id)}
                        >
                          <Columns2 size={12} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon-btn danger"
                        style={{ width: 22, height: 22, minWidth: 22 }}
                        title="Delete block"
                        onClick={() => deleteBlock(page.id, block.id)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  )}

                  {block.type === 'columns' ? (
                    <ColumnsBlockView
                      pageId={page.id}
                      block={block}
                      renderLeaf={renderLeafBlock}
                    />
                  ) : (
                    renderLeafBlock(block)
                  )}
                </div>

                {editMode && (
                  <div className="block-insert-zone">
                    <div className="block-insert-line" />
                    <div className="block-insert-pills">
                      <button
                        type="button"
                        className="insert-pill"
                        onClick={() => addBlock(page.id, 'markdown', block.id)}
                      >
                        <Plus size={11} /> Text
                      </button>
                      <button
                        type="button"
                        className="insert-pill"
                        onClick={() => addBlock(page.id, 'diagram', block.id)}
                      >
                        <Plus size={11} /> Diagram
                      </button>
                      <button
                        type="button"
                        className="insert-pill"
                        onClick={() => addBlock(page.id, 'sketch', block.id)}
                      >
                        <Plus size={11} /> Sketch
                      </button>
                      <button
                        type="button"
                        className="insert-pill"
                        onClick={() => addBlock(page.id, 'scene', block.id)}
                      >
                        <Plus size={11} /> 3D
                      </button>
                      <button
                        type="button"
                        className="insert-pill"
                        onClick={() => addBlock(page.id, 'columns', block.id)}
                      >
                        <Plus size={11} /> Columns
                      </button>
                    </div>
                    <div className="block-insert-line" />
                  </div>
                )}
              </React.Fragment>
            ))}
          </div>

          {editMode && (
            <div className="add-block-row">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => addBlock(page.id, 'diagram')}
              >
                <Network size={13} /> Add Diagram
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => addBlock(page.id, 'sketch')}
              >
                <PenTool size={13} /> Add Sketch
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => addBlock(page.id, 'scene')}
              >
                <Box size={13} /> Add 3D
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => addBlock(page.id, 'markdown')}
              >
                <FileText size={13} /> Add Text
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => addBlock(page.id, 'columns')}
              >
                <Columns2 size={13} /> Add Columns
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => createPage(page.id, 'Untitled Subpage', undefined, { sourcePaneId: pane.id })}
              >
                <FilePlus size={13} /> New Subpage
              </button>
            </div>
          )}

          {childPages.length > 0 && (
            <section className="subpages-section">
              <div className="subpages-header">
                <span>Subpages ({childPages.length})</span>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 22, height: 22, minWidth: 22 }}
                  title="New child page"
                  onClick={() => createPage(page.id, 'Untitled Subpage', undefined, { sourcePaneId: pane.id })}
                >
                  <Plus size={13} />
                </button>
              </div>
              <div className="subpages-grid">
                {childPages.map((child) => {
                  const leaves = flattenLeafBlocks(child.blocks);
                  const diagCount = leaves.filter((b) => b.type === 'diagram').length;
                  const sceneCount = leaves.filter(b => b.type === 'scene').length;
                  const sketchCount = leaves.filter((b) => b.type === 'sketch').length;
                  const grandCount = Object.values(state.pages).filter(
                    (p) => p.parentId === child.id
                  ).length;
                  const metaParts = [
                    diagCount > 0 ? `${diagCount} diag` : '',
                    sceneCount > 0 ? sceneCount + ' 3D' : '',
                    sketchCount > 0 ? `${sketchCount} sketch` : '',
                    grandCount > 0 ? `${grandCount} sub` : '',
                  ].filter(Boolean);
                  const link = openDrillLinkMap[child.id];
                  return (
                    <button
                      key={child.id}
                      type="button"
                      data-page-link={child.id}
                      className={`subpage-card${link ? ' is-open' : ''}${link && hoveredLinkPageId === child.id ? ' is-hot' : ''}`}
                      style={link ? ({ '--link-color': link.color } as React.CSSProperties) : undefined}
                      onMouseEnter={link ? () => setHoveredLinkPageId(child.id) : undefined}
                      onMouseLeave={link ? () => setHoveredLinkPageId(null) : undefined}
                      title="Click to open · Cmd+Click for new pane"
                      onClick={(e) =>
                        openPage(child.id, {
                          newPane: e.metaKey || e.ctrlKey,
                          sourcePaneId: pane.id,
                        })
                      }
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                        {link ? (
                          <span className="drill-link-badge" style={{ background: link.color }}>
                            {link.index}
                          </span>
                        ) : grandCount > 0 ? (
                          <Folder size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                        ) : (
                          <FileText size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                        )}
                        <span className="subpage-card-title">{child.title}</span>
                      </div>
                      <span className="subpage-card-meta">
                        {metaParts.join(' · ')}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </section>
  );
};
