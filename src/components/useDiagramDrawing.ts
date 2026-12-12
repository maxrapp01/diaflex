import { useEffect, useMemo, useState } from 'react';
import { overlayImages, placeImages, type OverlayImage } from '../utils/overlayImages';
import { getEffectiveScheme, subscribeColorScheme } from '../utils/theme';
import type { DiagramData } from '../types/model';

const none: OverlayImage[] = [];

// Canvas visibility belongs to the reader. Toggling it never edits shared content.
export function useDiagramDrawing(diagram: DiagramData, id: string) {
  const key = 'diaflex.hideDrawing.' + id;
  const [shown, setShown] = useState(() => {
    try { return !sessionStorage.getItem(key); } catch { return true; }
  });
  const [theme, setTheme] = useState(getEffectiveScheme);
  const [failed, setFailed] = useState(false);
  const [painted, setPainted] = useState<OverlayImage[]>(none);
  const layers = diagram.overlays;
  useEffect(() => {
    if (!layers?.length) return;
    setTheme(getEffectiveScheme());
    return subscribeColorScheme(() => setTheme(getEffectiveScheme()));
  }, [layers]);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    if (!layers?.length) { setPainted(none); return; }
    overlayImages(layers, theme).then(images => {
      if (alive) setPainted(images);
    }).catch(() => {
      if (alive) { setPainted(none); setFailed(true); }
    });
    return () => { alive = false; };
  }, [layers, theme]);
  const images = useMemo(() => shown && painted.length ? placeImages(diagram, painted) : none,
    [diagram, painted, shown]);
  function toggle() {
    setShown(!shown);
    try {
      if (shown) sessionStorage.setItem(key, '1');
      else sessionStorage.removeItem(key);
    } catch { /* Session storage may be disabled. */ }
  }
  return { images, shown, toggle, failed };
}
