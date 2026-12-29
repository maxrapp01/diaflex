import type { ReactNode } from 'react';
import { drillIcon } from './drillIcons';
import { Network } from 'lucide-react';
import type { PaneItem } from '../types/model';
import { useWorkspace } from '../store/workspaceStore';
import { findBlockById } from '../utils/pageBlocks';
import { canvasView, isCanvas, type CanvasView } from '../utils/sketchTabs';
import type { DrillParentSource } from './PagePane';
import { Popover } from './Popover';

type Step = NonNullable<PaneItem['diagramTrail']>[number];
type Props = {
  pageId: string;
  pane: Pick<PaneItem, 'id' | 'diagramTrail'>;
  onPreview?: (step: Step, before: Step[]) => void;
  block: CanvasView;
  sources: Map<string, DrillParentSource[]>;
};

export function CanvasContext({ pageId, pane, block, sources, onPreview }: Props) {
  const { state, setActiveSketchTab, setActivePane, openPage, setHoveredLinkPageId, closeLightbox } = useWorkspace();
  const pages = state.pages;

  const trail = pane.diagramTrail?.filter(step => {
    const target = pages[step.pageId];
    const canvas = target && findBlockById(target.blocks, step.blockId);
    return isCanvas(canvas) && canvasView(canvas, step.tabId).activeTab.id === step.tabId;
  }) ?? [];

  function visit(step: Step, before: Step[], newPane = false, ancestor = true) {
    setHoveredLinkPageId(null);
    setActiveSketchTab(step.blockId, step.tabId);
    if (onPreview && !newPane) return onPreview(step, before);
    if (onPreview) closeLightbox();
    const existing = state.panes.find(p => p.pageId === step.pageId &&
      (!p.focusedBlockId || p.focusedBlockId === step.blockId));
    if (ancestor && !newPane && existing) setActivePane(existing.id);
    else openPage(step.pageId, { sourcePaneId: pane.id, focusedBlockId: step.blockId, diagramTrail: before, newPane });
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
  const current = { pageId, blockId: block.id, tabId: block.activeTab.id };
  if (!chain.length && ![...sources].some(([target, refs]) =>
    target !== pageId && isCanvas(pages[target]?.blocks[0]) &&
    refs.some(s => s.sourceKind !== 'link' && s.parentPageId === pageId && s.blockId === block.id)
  )) return null;
  return (
    <nav className="diagram-trail" aria-label="Diagram path">
      <Popover align="start" label="Context" className="canvas-context" button={<><Network size={13} /><span>Context</span></>}>
        <ContextTree path={[...chain, current]} sources={sources} visit={visit} />
        {!!other.length && <small>Also nested in</small>}
        {other.map(s => (
          <button key={[s.parentPageId, s.blockId, s.tabId, s.sourceId].join('/')}
            onClick={() => visit({ pageId: s.parentPageId, blockId: s.blockId, tabId: s.tabId ?? 'main' }, [])}>
            {s.parentPageTitle} · {s.sourceLabel}
          </button>
        ))}
      </Popover>
      {!onPreview && trail.map((step, i) => (
        <button key={step.pageId + '/' + step.blockId} className="trail-step" title={pages[step.pageId].title}
          onClick={() => visit(step, trail.slice(0, i))}><span>{pages[step.pageId].title}</span></button>
      ))}
    </nav>
  );
}

// Build the full branch list only while the popover is open.
function ContextTree({ path, sources, visit }: {
  path: Step[];
  sources: Props['sources'];
  visit: (step: Step, before: Step[], newPane: boolean, ancestor: boolean) => void;
}) {
  const { state: { pages } } = useWorkspace();
  const branches = new Map<string, { target: string; source: DrillParentSource }[]>();
  for (const [target, refs] of sources) {
    if (!isCanvas(pages[target]?.blocks[0])) continue;
    for (const ref of refs) {
      if (ref.sourceKind === 'link') continue;
      const children = branches.get(ref.parentPageId) ?? [];
      children.push({ target, source: ref });
      branches.set(ref.parentPageId, children);
    }
  }

  // Put the current route first. A shared destination or a back edge gets just one row.
  const seen = new Set(path.map(step => step.pageId));
  const rows: ReactNode[] = [];
  function append(step: Step, before: Step[], onPath: boolean) {
    const depth = before.length;
    const style = { paddingLeft: 10 + Math.min(depth, 7) * 17 };
    const title = pages[step.pageId].title;
    const canvas = findBlockById(pages[step.pageId].blocks, step.blockId);
    const Icon = drillIcon(isCanvas(canvas) ? canvasView(canvas, step.tabId).type : undefined);
    if (onPath && depth === path.length - 1) {
      rows.push(<strong key={step.pageId} aria-current="location" style={style}><Icon size={15} />{title}</strong>);
    } else {
      rows.push(
        <button key={step.pageId} style={style} className={onPath ? undefined : 'context-child'}
          onClick={e => visit(step, before, e.metaKey || e.ctrlKey, onPath)}>
          <Icon size={15} />{title}
        </button>
      );
    }
    if (onPath && path[depth + 1]) append(path[depth + 1], [...before, step], true);
    // Prefer links on this tab when a canvas is reachable from several tabs.
    const links = (branches.get(step.pageId) ?? []).filter(({ source }) => source.blockId === step.blockId);
    links.sort((a, b) => Number(b.source.tabId === step.tabId) - Number(a.source.tabId === step.tabId));
    for (const { target, source } of links) {
      if (seen.has(target)) continue;
      seen.add(target);
      const first = pages[target].blocks[0];
      append({ pageId: target, blockId: first.id, tabId: 'main' },
        [...before, { ...step, tabId: source.tabId ?? 'main' }], false);
    }
  }
  append(path[0], [], true);
  return <div className="context-tree">{rows}</div>;
}
