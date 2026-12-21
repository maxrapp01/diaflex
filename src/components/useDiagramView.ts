import { useLayoutEffect, useRef, useState } from 'react';

type Camera = { x: number; y: number; zoom: number };

// Each pane, presentation mode and diagram tab owns a separate camera.
// Save only on unmount or reload so dragging never writes to storage.
export function useDiagramView(id: string) {
  const [view, setView] = useState<Camera>({ x: 16, y: 16, zoom: 1 });
  const moved = useRef(false);
  const latest = useRef(view);
  useLayoutEffect(() => { latest.current = view; }, [view]);

  useLayoutEffect(() => {
    const key = 'diaflex.camera.v1.' + id;
    moved.current = false;
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Camera | null;
      if (saved && [saved.x, saved.y, saved.zoom].every(Number.isFinite) && saved.zoom > 0) {
        moved.current = true;
        latest.current = saved;
        setView(saved);
      }
    } catch { /* Invalid or unavailable session storage. */ }

    function save() {
      try {
        if (moved.current) sessionStorage.setItem(key, JSON.stringify(latest.current));
        else sessionStorage.removeItem(key);
      } catch { /* Storage can be disabled. */ }
    }
    window.addEventListener('pagehide', save);
    return () => {
      window.removeEventListener('pagehide', save);
      save();
    };
  }, [id]);

  return { view, setView, userMovedRef: moved };
}
