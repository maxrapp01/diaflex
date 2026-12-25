import { revealTogglePath } from './useToggleState';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useWorkspace } from '../store/workspaceStore';
import type { DrillLink, PaneItem } from '../types/model';
import type { DrillParentSource } from './PagePane';

type Camera = { x: number; y: number; zoom: number };
type Shift = { x: number; y: number; restore?: () => void };

// Each mounted canvas owns its camera. A click can reveal a panned-away
// shape without modifying the saved scene or scrolling another pane.
export function useRevealShape(host: RefObject<HTMLDivElement | null>, view: Camera,
  setView: (v: Camera) => void, moved: RefObject<boolean>) {
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const reveal = (event: Event) => {
      const shift = (event as CustomEvent<Shift>).detail;
      const previous = moved.current;
      moved.current = true;
      setView({ ...view, x: view.x + shift.x, y: view.y + shift.y });
      shift.restore = () => { moved.current = previous; setView(view); };
    };
    el.addEventListener('diaflex:reveal', reveal);
    return () => el.removeEventListener('diaflex:reveal', reveal);
  });
}

function locate(shell: Element, source: DrillParentSource) {
  const block = shell.querySelector('[data-block-id="' + CSS.escape(source.blockId) + '"]');
  const id = CSS.escape(source.sourceId);
  const node = block?.querySelector(source.sourceKind === 'link' ? 'a[href="#page:' + id + '"]'
    : '[data-' + source.sourceKind + '-id="' + id + '"]');
  const target = node ?? block;
  const host = node?.closest('.diagram-canvas-host');
  const body = shell.querySelector('.pane-body');
  const pane = (body ?? shell).getBoundingClientRect();
  const box = target?.getBoundingClientRect();
  const clip = host?.getBoundingClientRect() ?? pane;
  const direction = !box ? '↗' : box.top + box.height / 2 <= Math.max(pane.top, clip.top) ? '↑'
    : box.top + box.height / 2 >= Math.min(pane.bottom, clip.bottom) ? '↓'
    : box.left + box.width / 2 >= clip.right ? '→' : box.left + box.width / 2 <= clip.left ? '←' : node ? '' : '↗';
  return { direction, host, body, box, clip, pane };
}

export function ConnectionCue({ pane, sources, links }: {
  pane: PaneItem;
  sources: Map<string, DrillParentSource[]>;
  links: Record<string, DrillLink>;
}) {
  const { hoveredLinkPageId: child, setPaneFocusedBlock, activeSketchTabs, setActiveSketchTab } = useWorkspace();
  const marker = useRef<HTMLSpanElement>(null);
  const [cue, setCue] = useState<{ direction: string; source: DrillParentSource; color: string }>();
  const [back, setBack] = useState<() => void>();
  const [held, setHeld] = useState(false);
  const link = child && links[child];
  const source = link && child && link.parentPageId === pane.pageId &&
    sources.get(child)?.find(s => s.parentPageId === pane.pageId);
  useEffect(() => {
    if (back || held) return;
    if (!source || !link) {
      // Give the pointer time to travel from the other pane.
      const timer = setTimeout(() => setCue(undefined), 1800);
      return () => clearTimeout(timer);
    }
    const shell = marker.current!.parentElement!;
    const measure = () => {
      const { direction } = locate(shell, source);
      setCue(direction ? { direction, source, color: link.color } : undefined);
    };
    measure();
    shell.addEventListener('scroll', measure, true);
    return () => shell.removeEventListener('scroll', measure, true);
  }, [source, link, held, back]);

  const reveal = (s: DrillParentSource) => {
    const shell = marker.current!.parentElement!;
    const top = shell.querySelector('.pane-body')?.scrollTop ?? 0;
    const tab = activeSketchTabs[s.blockId] ?? 'main';
    const focus = pane.focusedBlockId;
    if (focus && focus !== s.blockId) setPaneFocusedBlock(pane.id, undefined);
    if (s.tabId) setActiveSketchTab(s.blockId, s.tabId);
    revealTogglePath(shell, s.blockId);
    let restore: Shift['restore'];
    const jump = () => {
      if (!shell.isConnected) return;
      const { host, body, box, clip, pane: bounds } = locate(shell, s);
      if (!box) return;
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const pan = host && (x < clip.left || x > clip.right || y < clip.top || y > clip.bottom);
      const center = clip.top + clip.height / 2;
      if (pan) {
        const shift: Shift = { x: clip.left + clip.width / 2 - x, y: center - y };
        host.dispatchEvent(new CustomEvent('diaflex:reveal', { detail: shift }));
        restore = shift.restore;
      }
      if (body) body.scrollTop += (pan ? center : y) - bounds.top - bounds.height / 2;
    };
    requestAnimationFrame(() => requestAnimationFrame(jump));
    setCue(undefined);
    setHeld(false);
    setBack(() => () => {
      restore?.();
      if (s.tabId) setActiveSketchTab(s.blockId, tab);
      if (focus && focus !== s.blockId) setPaneFocusedBlock(pane.id, focus);
      requestAnimationFrame(() => {
        const body = shell.querySelector('.pane-body');
        if (body) body.scrollTop = top;
      });
      setBack(undefined);
    });
  };
  return <>
    <span hidden ref={marker} />
    {back ? <button className="connection-cue" onClick={back}>↩ Back to reading</button> :
      cue && <button className={'connection-cue ' + (cue.direction === '↓' ? 'bottom' : '')}
        style={{ borderColor: cue.color }} onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
        onClick={() => reveal(cue.source)}>{cue.direction} {cue.source.sourceLabel}</button>}
  </>;
}
