import React, { useEffect, useRef, useState } from 'react';
import { Box, PenTool, Plus, Workflow, X } from 'lucide-react';
import { useWorkspace } from '../store/workspaceStore';
import { MAIN_SKETCH_TAB_ID, type CanvasView } from '../utils/sketchTabs';

export function CanvasTabs({ block, pageId, focused }: { block: CanvasView; pageId: string; focused?: boolean }) {
  const { state, editMode, updateDiagramBlockMeta, setActiveSketchTab, renameSketchTab, deleteSketchTab } = useWorkspace();
  const [renaming, setRenaming] = useState<string>();
  const [draft, setDraft] = useState('');
  const strip = useRef<HTMLDivElement>(null);
  const pageTitle = state.pages[pageId]?.title;
  const prefix = pageTitle + ' · ';
  const shortTitle = block.title.startsWith(prefix) ? block.title.slice(prefix.length) : block.title;
  const active = block.activeTab.id;
  const tabs = block.allTabs;
  useEffect(() => {
    const row = strip.current;
    const item = row?.querySelector<HTMLElement>('.active');
    if (!row || !item) return;
    const show = () => {
      const r = row.getBoundingClientRect();
      const t = item.getBoundingClientRect();
      row.scrollLeft += Math.min(0, t.left - r.left) + Math.max(0, t.right - r.right);
    };
    show();
    const observer = new ResizeObserver(show);
    observer.observe(row);
    return () => observer.disconnect();
  }, [active, tabs.length]);

  return <>
    {tabs.length === 1 ? editMode ? (
      <input className="diagram-title-input" value={block.title}
        aria-label={block.type === 'diagram' ? 'Diagram title' : block.type === 'scene' ? 'Scene title' : 'Sketch title'}
        onChange={(e) => updateDiagramBlockMeta(pageId, block.id, { title: e.target.value })} />
    ) : (
      <span className="diagram-title-static" title={block.title}>
        {focused ? (shortTitle === pageTitle ? '' : shortTitle) : block.title}
      </span>
    ) : (
      <div className="sketch-tabs" role="tablist" aria-label="Canvas tabs" ref={strip}>
        {tabs.map((tab) => {
          const Icon = 'diagram' in tab ? Workflow : 'scene' in tab ? Box : PenTool;
          if (renaming === tab.id) {
            const commit = () => {
              renameSketchTab(pageId, block.id, tab.id, draft);
              setRenaming(undefined);
            };
            return <input key={tab.id} className="sketch-tab-rename" autoFocus aria-label="Tab name"
              value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commit();
                if (e.key === 'Escape') setRenaming(undefined);
                e.stopPropagation();
              }} />;
          }
          return <div key={tab.id} role="tab" aria-selected={tab.id === active} tabIndex={0}
            className={`sketch-tab${tab.id === active ? ' active' : ''}${tab.id === MAIN_SKETCH_TAB_ID ? ' is-main' : ''}`}
            title={`${tab.title} · ${'diagram' in tab ? 'Mermaid' : 'scene' in tab ? '3D' : 'Excalidraw'} · double-click to rename · [ ] to switch`}
            onClick={() => setActiveSketchTab(block.id, tab.id)}
            onKeyDown={(e) => {
              if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                setActiveSketchTab(block.id, tab.id);
              }
            }}
            onDoubleClick={() => { setDraft(tab.title); setRenaming(tab.id); }}>
            <Icon size={13} style={{ flexShrink: 0 }} />
            <span className="sketch-tab-label">{tab.title}</span>
            {tab.id !== MAIN_SKETCH_TAB_ID && (
              <button type="button" className="sketch-tab-close" title={`Delete tab "${tab.title}" (Cmd+Z to undo)`}
                aria-label={`Delete tab ${tab.title}`} onClick={(e) => {
                  e.stopPropagation();
                  deleteSketchTab(pageId, block.id, tab.id);
                }}><X size={11} /></button>
            )}
          </div>;
        })}
      </div>
    )}
  </>;
}

export function AddTabButtons({pageId, blockId}: {pageId: string; blockId: string}) {
  const { addSketchTab } = useWorkspace();
  return <>{(['sketch', 'diagram', 'scene'] as const).map((type) => {
      const Icon = type === 'diagram' ? Workflow : type === 'scene' ? Box : PenTool;
      return <button key={type} type="button" className="sketch-tab-add"
        title={type === 'scene' ? 'Add a 3D tab' : type === 'diagram' ? 'Add a Mermaid diagram tab' : 'Add an Excalidraw drawing tab'}
        aria-label={`Add a ${type} tab`} onClick={() => addSketchTab(pageId, blockId, { type })}>
        <Plus size={11} /><Icon size={14} />
      </button>;
    })}
  </>;
}

export function useTabKeys(block: CanvasView) {
  const { editMode, setActiveSketchTab } = useWorkspace();
  return (e: React.KeyboardEvent) => {
    if (editMode || e.metaKey || e.ctrlKey || e.altKey || (e.key !== '[' && e.key !== ']')) return;
    if ((e.target as HTMLElement).closest('input,textarea,select,[contenteditable]')) return;
    const tabs = block.allTabs;
    if (tabs.length < 2) return;
    e.preventDefault();
    const idx = tabs.indexOf(block.activeTab);
    setActiveSketchTab(block.id, tabs[(idx + (e.key === ']' ? 1 : -1) + tabs.length) % tabs.length].id);
    const host = e.currentTarget.closest('dialog, [data-pane-id]');
    requestAnimationFrame(() => {
      host?.querySelector<HTMLElement>(`[data-zoom-canvas-id="${CSS.escape(block.id)}"]`)?.focus({ preventScroll: true });
    });
  };
}
