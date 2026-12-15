import { ChevronDown, Network } from 'lucide-react';
import type { CanvasBlock } from '../types/model';
import { makeNewLeafBlock, useWorkspace } from '../store/workspaceStore';
import { drillIcon } from './drillIcons';
import { Popover } from './Popover';

export type NestKind = CanvasBlock['type'] | 'page';

export function NestMenu({ onChoose }: { onChoose(kind: NestKind): void }) {
  return <Popover label="Nest" className="nest-options"
    button={<><Network size={13} />Nest<ChevronDown size={11} /></>}>
    {(['diagram', 'sketch', 'scene', 'page'] as const).map(kind => {
      const Icon = drillIcon(kind);
      const label = { diagram: 'Diagram', sketch: 'Sketch', scene: '3D scene', page: 'Page' }[kind];
      return <button key={kind} onClick={() => onChoose(kind)}><Icon size={14} />{label}</button>;
    })}
  </Popover>;
}

export function useNest(pageId: string, paneId: string, blockId: string, tabId: string) {
  const { state, createPage } = useWorkspace();
  return (pickedId: string, title: string, kind: NestKind) => {
    const first = kind === 'page' ? undefined : makeNewLeafBlock('blk-' + crypto.randomUUID().slice(0, 8), kind);
    const pane = state.panes.find(p => p.id === paneId);
    const trail = pane?.focusedBlockId === blockId ? pane.diagramTrail ?? [] : [];
    createPage(pageId, title, first ? [first] : undefined, {
      sourcePaneId: paneId, newPane: true, focusedBlockId: first?.id,
      diagramTrail: first ? [...trail, { pageId, blockId, tabId }] : undefined,
    }, { blockId, tabId, pickedId });
  };
}
