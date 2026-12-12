import { useCallback, useRef } from 'react';
import type { PaneItem } from '../types/model';

// Per-tab, per-visit offsets survive a full dev reload without syncing scroll to other tabs.
const storageKey = 'diaflex.scroll.v1';

function restoreCache(): Map<string, number> {
  try {
    return new Map(JSON.parse(sessionStorage.getItem(storageKey) ?? '[]'));
  } catch {
    return new Map();
  }
}

const cache = restoreCache();

function persist() {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify([...cache]));
  } catch {
    // In-memory history still works with storage disabled.
  }
}

export function usePaneScroll(pane: PaneItem, showingPage: boolean) {
  const positions = useRef(new Map<string, number>());
  const index = pane.historyIndex ?? (pane.history?.length ?? 1) - 1;
  const visit = pane.historyKeys?.[index] ?? `${index}:${pane.pageId}`;

  const key = pane.id + '/' + visit;
  const ref = useCallback((scroller: HTMLDivElement | null) => {
    if (!scroller || !showingPage) return;
    const saved = scroller.scrollTop || positions.current.get(visit) || cache.get(key) || 0;
    let pending = saved > 0;
    let observer: ResizeObserver | undefined;
    const stop = () => {
      pending = false;
      observer?.disconnect();
    };
    const restore = () => {
      if (!pending) return;
      scroller.scrollTop = saved;
      if (Math.abs(scroller.scrollTop - saved) < 1) stop();
    };
    restore();
    if (pending) {
      observer = new ResizeObserver(restore);
      for (const child of scroller.children) observer.observe(child);
    }
    const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    if (pending) for (const event of events) scroller.addEventListener(event, stop, { passive: true });
    let timer: number | undefined;
    const remember = () => {
      if (pending) return;
      const top = scroller.scrollTop;
      positions.current.set(visit, top);
      cache.delete(key);
      if (top > 0) cache.set(key, top);
      if (cache.size > 200) cache.delete(cache.keys().next().value!);
      window.clearTimeout(timer);
      timer = window.setTimeout(persist, 150);
    };
    const flush = () => {
      window.clearTimeout(timer);
      persist();
    };
    window.addEventListener('pagehide', flush);
    scroller.addEventListener('scroll', remember, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', remember);
      window.removeEventListener('pagehide', flush);
      flush();
      for (const event of events) scroller.removeEventListener(event, stop);
      stop();
      const local = positions.current;
      if (local.size > 50) local.delete(local.keys().next().value!);
    };
  }, [visit, key, showingPage]);
  return { ref, visit };
}
