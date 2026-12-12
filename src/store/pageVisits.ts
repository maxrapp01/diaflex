import { useEffect, useMemo, useState } from 'react';
import type { PageItem, PaneItem } from '../types/model';

const KEY = 'diaflex.pageVisits';
interface Visits {
  since: number;
  opened: string[];
}

// On upgrade, recover the last few hours from the available navigation history.
// Freeze the cutoff so an unopened page never ages out after that.
export function initialVisits(panes: PaneItem[], recent: string[], now: number): Visits {
  return {
    since: now - 6 * 60 * 60 * 1000,
    opened: [...new Set([...recent, ...panes.flatMap(p => p.history ?? [])])],
  };
}

function readVisits(): Visits | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (Number.isFinite(saved?.since) && Array.isArray(saved.opened)) return saved;
  } catch { /* session only */ }
  return null;
}

export function recordViews(visits: Visits, panes: PaneItem[]): Visits {
  const opened = new Set(visits.opened);
  for (const pane of panes) if (pane.pageId) opened.add(pane.pageId);
  return opened.size === visits.opened.length ? visits : { ...visits, opened: [...opened] };
}

export function unopenedIds(visits: Visits | null, pages: Record<string, PageItem>) {
  const ids = new Set<string>();
  if (visits) {
    const opened = new Set(visits.opened);
    for (const page of Object.values(pages)) {
      if (page.createdAt >= visits.since && !opened.has(page.id)) ids.add(page.id);
    }
  }
  return ids;
}

export function useUnopenedPages(ready: boolean, panes: PaneItem[], recent: string[], pages: Record<string, PageItem>) {
  const [visits, setVisits] = useState(readVisits);

  useEffect(() => {
    if (!ready) return;
    const markVisible = () => {
      if (document.hidden) return;
      setVisits(prev => recordViews(prev ?? initialVisits(panes, recent, Date.now()), panes));
    };
    const sync = (event: StorageEvent) => {
      if (event.key !== KEY) return;
      const saved = readVisits();
      if (!saved) return;
      setVisits(prev => {
        if (!prev) return saved;
        const opened = new Set([...prev.opened, ...saved.opened]);
        return opened.size === prev.opened.length ? prev : { ...prev, opened: [...opened] };
      });
    };
    markVisible();
    document.addEventListener('visibilitychange', markVisible);
    window.addEventListener('storage', sync);
    return () => {
      document.removeEventListener('visibilitychange', markVisible);
      window.removeEventListener('storage', sync);
    };
  }, [ready, panes, recent]);

  useEffect(() => {
    if (!visits) return;
    try { localStorage.setItem(KEY, JSON.stringify(visits)); } catch { /* session only */ }
  }, [visits]);

  return useMemo(() => unopenedIds(visits, pages), [visits, pages]);
}
