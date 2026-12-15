import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Box, Check, ChevronDown, Columns2, Expand, Maximize2, MoreHorizontal, Pencil, PenTool, Scan, Workflow, X, ZoomIn, ZoomOut, type LucideIcon } from 'lucide-react';
import { useWorkspace } from '../store/workspaceStore';
import type { CanvasView } from '../utils/sketchTabs';
import { CanvasTabs } from './CanvasTabs';
import { Popover } from './Popover';

type Item = { label: string; icon: LucideIcon; run: () => void; active?: boolean; disabled?: boolean };
type Props = {
  block: CanvasView;
  pageId: string;
  paneId: string;
  focused: boolean;
  onToggleFocus: () => void;
  onOpenInNewPane?: () => void;
  onCloseLightbox?: () => void;
  fit?: () => void;
  zoom?: (dir: 'in' | 'out') => void;
  add?: Item[];
  layout?: Item[];
  view: Item[];
  layers?: ReactNode;
};

export function CanvasToolbar({ block, pageId, paneId, focused, onToggleFocus, onOpenInNewPane,
  onCloseLightbox, fit, zoom, add = [], layout = [], view, layers }: Props) {
  const { editMode, toggleEditMode, openLightbox, addSketchTab } = useWorkspace();
  const bar = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(bar.current!);
    return () => observer.disconnect();
  }, []);

  const available = width - (layers ? 30 : 0) - (onCloseLightbox ? 30 : 0);
  const compact = available < 280;
  const tabsInMenu = available < 152;
  const groups = [
    { name: 'Add', items: [...add,
      { label: 'Sketch tab', icon: PenTool, run: () => addSketchTab(pageId, block.id, { type: 'sketch' }) },
      { label: '3D tab', icon: Box, run: () => addSketchTab(pageId, block.id, { type: 'scene' }) },
      { label: 'Diagram tab', icon: Workflow, run: () => addSketchTab(pageId, block.id, { type: 'diagram' }) },
    ] },
    { name: 'Layout', items: layout },
    { name: 'View', items: [
      ...fit && !onCloseLightbox ? [{ label: 'Fit view (0)', icon: Scan, run: fit }] : [],
      ...zoom ? [
        { label: 'Zoom in', icon: ZoomIn, run: () => zoom('in') },
        { label: 'Zoom out', icon: ZoomOut, run: () => zoom('out') },
      ] : [],
      ...view,
      ...onCloseLightbox ? [] : [
        ...focused ? [] : [{ label: 'Focus in pane', icon: Maximize2, run: onToggleFocus }],
        ...onOpenInNewPane ? [{ label: 'Open in new pane', icon: Columns2, run: onOpenInNewPane }] : [],
      ],
    ] },
  ].filter(g => g.items.length);
  const wide = available >= (layout.length ? 510 : 420);
  const actions = (items: Item[]) => items.map(({ label, icon: Icon, run, active, disabled }) =>
    <button key={label} type="button" disabled={disabled} onClick={run} aria-pressed={active}>
      <Icon size={14} />{label}{active && <Check size={13} />}
    </button>);
  const tabs = <CanvasTabs block={block} pageId={pageId} focused={focused} />;

  return <div ref={bar} className="diagram-toolbar">
    <div className="canvas-title">{!tabsInMenu && tabs}</div>
    {wide ? groups.map(g => <Popover key={g.name} label={g.name}
      button={<>{g.name}<ChevronDown size={11} /></>}>{actions(g.items)}</Popover>) :
      <Popover label="More" button={<MoreHorizontal size={16} />}>
        {tabsInMenu && tabs}
        {groups.map(g => <div key={g.name}><small>{g.name}</small>{actions(g.items)}</div>)}
      </Popover>}
    {!onCloseLightbox ? <button type="button" className="icon-btn" title="Full screen (E)" aria-label="Full screen"
      onClick={() => openLightbox({ pageId, blockId: block.id, paneId })}>
      <Expand size={14} />{!compact && 'Full'}
    </button> : fit && <button type="button" className="icon-btn" title="Fit view (0)" aria-label="Fit view" onClick={fit}>
      <Scan size={14} />{!compact && 'Fit'}
    </button>}
    {layers}
    <button className={'icon-btn' + (editMode ? ' active' : '')} title={editMode ? 'Done (Cmd+E)' : 'Edit (Cmd+E)'}
      aria-label={editMode ? 'Done' : 'Edit'} onClick={toggleEditMode}>
      {editMode ? <Check size={14} /> : <Pencil size={14} />}{!compact && (editMode ? 'Done' : 'Edit')}
    </button>
    {onCloseLightbox && <button className="icon-btn" title="Close (Esc)" aria-label="Close overlay" onClick={onCloseLightbox}><X size={15} /></button>}
  </div>;
}
