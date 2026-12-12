import { useEffect, useLayoutEffect, useRef } from 'react';
import { useWorkspace } from '../store/workspaceStore';
import type { PaneItem } from '../types/model';

function indexOf(pane: PaneItem) {
  return pane.historyIndex ?? (pane.history?.length ?? 1) - 1;
}

// Some browser hosts consume side buttons before the page receives a mouse event.
// Mirror visits in the tab's native history so those commands also move the pane.
export function useMouseHistory() {
  const workspace = useWorkspace();
  const current = useRef(workspace);
  current.current = workspace;
  const { state, workspaceReady } = workspace;
  const previous = useRef<PaneItem[]>([]);
  const cursor = useRef(0);
  const end = useRef(0);
  const expected = useRef<number | null>(null);
  const fromBrowser = useRef(false);

  // Let the workspace consume incoming canvas links before rebuilding browser history.
  useEffect(() => {
    if (!workspaceReady) return;
    const pane = state.panes.find(p => p.id === state.activePaneId);
    if (!pane) return;
    const before = previous.current.find(p => p.id === pane.id);
    previous.current = state.panes;
    const push = () => {
      history.pushState({ diaflexStep: ++cursor.current }, '');
      end.current = cursor.current;
    };
    const move = (delta: number) => {
      expected.current = cursor.current + delta;
      history.go(delta);
    };

    if (!Number.isInteger(history.state?.diaflexStep)) {
      // Restore real visits once after disk hydration. Leave room for prior sites.
      cursor.current = end.current = 0;
      history.replaceState({ ...history.state, diaflexStep: 0 }, '');
      const available = Math.max(0, 49 - history.length);
      const back = Math.min(indexOf(pane), available);
      const forward = Math.min((pane.history?.length ?? 1) - indexOf(pane) - 1, available - back);
      for (let i = 0; i < back + forward; i++) push();
      if (forward > 0) move(-forward);
      return;
    }
    if (fromBrowser.current) {
      fromBrowser.current = false;
      return;
    }
    if (!before) {
      cursor.current = history.state.diaflexStep;
      end.current = Math.max(end.current, cursor.current + (pane.history?.length ?? 1) - indexOf(pane) - 1);
      return;
    }
    if (!pane.pageId || !before.pageId) return;
    const delta = indexOf(pane) - indexOf(before);
    if (pane.history !== before.history && pane.pageId !== before.pageId) {
      // Includes branching after Back and appending at the 50-visit limit.
      push();
    } else if (delta && cursor.current + delta >= 0 && cursor.current + delta <= end.current) {
      move(delta);
    }
  }, [workspaceReady, state.panes, state.activePaneId]);

  useLayoutEffect(() => {
    if (!workspaceReady) return;
    const restoration = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    let fallback: number | undefined;
    let pressed: { button: number; paneId: string } | undefined;
    const navigate = (paneId: string, delta: number, native: boolean) => {
      const c = current.current;
      const pane = c.state.panes.find(p => p.id === paneId);
      if (delta < 0 && c.lightboxTarget) return c.closeLightbox();
      if (delta < 0 && pane?.focusedBlockId) return c.setPaneFocusedBlock(paneId, undefined);
      if (delta < 0 ? !c.canGoBack(paneId) : !c.canGoForward(paneId)) return;
      fromBrowser.current = native;
      const go = delta < 0 ? c.goBackPane : c.goForwardPane;
      for (let i = 0; i < Math.abs(delta); i++) go(paneId);
    };
    const onPop = (event: PopStateEvent) => {
      const step = event.state?.diaflexStep;
      if (!Number.isInteger(step)) return;
      window.clearTimeout(fallback);
      const paneId = pressed?.paneId ?? current.current.state.activePaneId;
      pressed = undefined;
      const delta = step - cursor.current;
      cursor.current = step;
      const synced = expected.current === step;
      expected.current = null;
      if (!synced && delta) navigate(paneId, delta, true);
    };
    const handle = (event: MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) return;
      const c = current.current;
      const paneId = c.lightboxTarget?.paneId ??
        (event.target as Element | null)?.closest?.<HTMLElement>('[data-pane-id]')?.dataset.paneId ?? c.state.activePaneId;
      event.stopPropagation();
      if (event.type === 'pointerdown') return;
      if (event.type === 'mousedown') {
        pressed = { button: event.button, paneId };
        return;
      }
      // Let the browser traverse first. If it only emits mouse events, do the
      // same thing as the toolbar. A native pop cancels this fallback.
      if (event.type === 'mouseup' && pressed?.button === event.button) {
        const press = pressed;
        fallback = window.setTimeout(() => {
          if (pressed !== press) return;
          pressed = undefined;
          navigate(press.paneId, press.button === 3 ? -1 : 1, false);
        }, 100);
      }
    };
    window.addEventListener('popstate', onPop);
    const events = ['pointerdown', 'mousedown', 'mouseup'] as const;
    for (const name of events) window.addEventListener(name, handle, true);
    return () => {
      history.scrollRestoration = restoration;
      window.clearTimeout(fallback);
      window.removeEventListener('popstate', onPop);
      for (const name of events) window.removeEventListener(name, handle, true);
    };
  }, [workspaceReady]);
}
