import { drillIcon } from './drillIcons';
import { Network } from 'lucide-react';
import type { PaneItem } from '../types/model';
import { useWorkspace } from '../store/workspaceStore';
import { findBlockById } from '../utils/pageBlocks';
import { canvasView, isCanvas, type CanvasView } from '../utils/sketchTabs';
import type { DrillParentSource } from './PagePane';
import { Popover } from './Popover';
import { useCanvasDrill } from './useCanvasDrill';

type Step = NonNullable<PaneItem['diagramTrail']>[number];
type Props = {
  pageId: string;
  pane: PaneItem;
  block: CanvasView;
  sources: Map<string, DrillParentSource[]>;
};

export function CanvasContext({ pageId, pane, block, sources }: Props) {
  const { state, setActiveSketchTab, setActivePane, openPage } = useWorkspace();
  const pages = state.pages;
  const drill = useCanvasDrill(pageId, pane.id, block);
  const trail = pane.diagramTrail?.filter(step => {
    const target = pages[step.pageId];
    const canvas = target && findBlockById(target.blocks, step.blockId);
    return isCanvas(canvas) && canvasView(canvas, step.tabId).activeTab.id === step.tabId;
  }) ?? [];

  function visit(step: Step, before: Step[]) {
    const existing = state.panes.find(p => p.pageId === step.pageId &&
      (!p.focusedBlockId || p.focusedBlockId === step.blockId));
    setActiveSketchTab(step.blockId, step.tabId);
    if (existing) setActivePane(existing.id);
    else openPage(step.pageId, { sourcePaneId: pane.id, focusedBlockId: step.blockId, diagramTrail: before });
  }

  // Follow real incoming canvas links, preferring the page hierarchy when a subject has several homes.
  const incoming = (id: string) => {
    const first = pages[id]?.blocks[0];
    if (!isCanvas(first) || (id === pageId && first.id !== block.id)) return [];
    return (sources.get(id) ?? []).filter(s =>
      s.sourceKind !== 'link' && s.parentPageId !== id && pages[s.parentPageId]);
  };
  const chain = [...trail];
  const seen = new Set([pageId, ...trail.map(s => s.pageId)]);
  let id = chain[0]?.pageId ?? pageId;
  while (true) {
    const parents = incoming(id).filter(s => !seen.has(s.parentPageId));
    const from = parents.find(s => s.parentPageId === pages[id]?.parentId) ?? parents[0];
    if (!from) break;
    id = from.parentPageId;
    seen.add(id);
    chain.unshift({ pageId: id, blockId: from.blockId, tabId: from.tabId ?? 'main' });
  }
  const other = incoming(pageId).filter(s => s.parentPageId !== chain.at(-1)?.pageId);
  const children = [...sources].filter(([target, refs]) => target !== pageId && isCanvas(pages[target]?.blocks[0]) &&
    refs.some(s => s.parentPageId === pageId && s.blockId === block.id && s.tabId === block.activeTab.id));
  if (!chain.length && !children.length) return null;
  const title = pages[pageId].title;
  return (
    <nav className="diagram-trail" aria-label="Diagram path">
      <Popover align="start" label="Context" className="canvas-context" button={<><Network size={13} /><span>Context</span></>}>
        <div className="context-tree">
          {chain.map((step, i) => (
            <button key={step.pageId} onClick={() => visit(step, chain.slice(0, i))}>
              <span className="context-dot" />{pages[step.pageId].title}
            </button>
          ))}
          <strong aria-current="location"><span className="context-dot" />{title}</strong>
          {children.map(([target]) => {
            const first = pages[target].blocks[0];
            const Icon = drillIcon(first?.type);
            return <button key={target} className="context-child" onClick={e => drill(target, e.metaKey || e.ctrlKey)}>
              <Icon size={14} />{pages[target].title}
            </button>;
          })}
        </div>
        {!!other.length && <small>Also nested in</small>}
        {other.map(s => (
          <button key={[s.parentPageId, s.blockId, s.tabId, s.sourceId].join('/')}
            onClick={() => visit({ pageId: s.parentPageId, blockId: s.blockId, tabId: s.tabId ?? 'main' }, [])}>
            {s.parentPageTitle} · {s.sourceLabel}
          </button>
        ))}
      </Popover>
      {trail.map((step, i) => (
        <button key={step.pageId + '/' + step.blockId} className="trail-step" title={pages[step.pageId].title}
          onClick={() => visit(step, trail.slice(0, i))}><span>{pages[step.pageId].title}</span></button>
      ))}
    </nav>
  );
}
