import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import type { PageBlock, PageItem, PaneItem } from '../types/model';

const revealEvent = 'diaflex:reveal-toggle-path';

/** Ask this pane alone to mount a hidden target before scrolling to it. */
export function revealTogglePath(pane: Element, blockId: string) {
  pane.dispatchEvent(new CustomEvent(revealEvent, { bubbles: true, detail: blockId }));
}

/** Scroll the active pane to a block and flash it, once the page has mounted. */
export function revealBlock(pageId: string, id: string) {
  const started = performance.now();
  const tick = () => {
    const pane = document.querySelector<HTMLElement>(
      `.app-shell .pane-shell.is-active[data-page-id="${CSS.escape(pageId)}"]`
    );
    const block = pane?.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(id)}"]`);
    const summary = block?.dataset.blockType === 'toggle' ? block.querySelector<HTMLElement>('.toggle-summary') : null;
    const el = summary ?? block;
    if (el && summary?.getAttribute('aria-expanded') !== 'false') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.remove('note-flash');
      void el.offsetWidth;
      el.classList.add('note-flash');
      window.setTimeout(() => el.classList.remove('note-flash'), 1600);
      return;
    }
    // A hidden answer mounts once its owning pane expands the path to it.
    if (pane) revealTogglePath(pane, id);
    if (performance.now() - started < 1500) window.setTimeout(tick, 50);
  };
  window.setTimeout(tick, 30);
}

function pathTo(blocks: PageBlock[], id: string): string[] | undefined {
  for (const block of blocks) {
    if (block.id === id) return block.type === 'toggle' ? [id] : [];
    if (block.type === 'toggle') {
      const path = pathTo(block.blocks, id);
      if (path) return [block.id, ...path];
    } else if (block.type === 'columns') {
      for (const col of block.columns) {
        const path = pathTo(col, id);
        if (path) return path;
      }
    }
  }
}

/** Like scroll offsets, disclosure state belongs to the reader in one pane.
 * Keep it out of shared pages, edit history, exported files and other tabs. */
export function useToggleState(pane: PaneItem, page?: PageItem) {
  const key = 'diaflex.toggles.' + pane.id;
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(sessionStorage.getItem(key) ?? '[]')); }
    catch { return new Set(); }
  });

  useEffect(() => {
    try { sessionStorage.setItem(key, JSON.stringify([...expanded])); }
    catch { /* In-memory state still works. */ }
  }, [expanded, key]);

  const setOpen = useCallback((id: string, open: boolean) => {
    setExpanded(prev => {
      if (prev.has(id) === open) return prev;
      const next = new Set(prev);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  useLayoutEffect(() => {
    if (!page) return;
    const reveal = (blockId: string) => {
      for (const id of pathTo(page.blocks, blockId) ?? []) setOpen(id, true);
    };
    if (pane.focusedBlockId) reveal(pane.focusedBlockId);
    const onReveal = (e: Event) => {
      if (e.target instanceof HTMLElement && e.target.dataset.paneId === pane.id)
        reveal((e as CustomEvent<string>).detail);
    };
    window.addEventListener(revealEvent, onReveal);
    return () => window.removeEventListener(revealEvent, onReveal);
  }, [page, pane.id, pane.focusedBlockId, setOpen]);

  return { expanded, setOpen };
}
