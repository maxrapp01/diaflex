import type { DiagramData, DiagramOverlay } from '../types/model';
import { overlayAnchor } from './diagramOverlays';
import { hydrateSketchInput } from './sketchCodec';
import { renderSketchToSvgString } from './sketchExport';

type Theme = 'light' | 'dark';
export interface OverlayImage {
  anchor: string;
  href: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

const cache = new WeakMap<DiagramOverlay, Partial<Record<Theme, Promise<OverlayImage>>>>();

async function paint(layer: DiagramOverlay, theme: Theme): Promise<OverlayImage> {
  const { sketch, warnings } = await hydrateSketchInput(structuredClone(layer.elements));
  // Before the editor loads, the browser may measure a label in a narrower fallback
  // font. Leave room for the hand-drawn glyphs embedded in the exported SVG.
  const padding = sketch.elements.reduce((pad, el) => {
    if (el.type !== 'text') return pad;
    return Math.max(pad, Number(el.fontSize) + Math.ceil(Number(el.width) * 0.25));
  }, 8);
  const result = await renderSketchToSvgString(sketch, theme, { exportBackground: false, padding });
  if (!result || warnings.length) throw new Error(warnings.join(', ') || 'Empty drawing');
  return {
    anchor: layer.anchor, href: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(result.svg),
    x: result.originX, y: result.originY, width: result.width, height: result.height,
  };
}

export function overlayImages(layers: DiagramOverlay[], theme: Theme) {
  return Promise.all(layers.map(layer => {
    const entry = cache.get(layer) ?? {};
    cache.set(layer, entry);
    return entry[theme] ??= paint(layer, theme).catch(error => {
      delete entry[theme];
      throw error;
    });
  }));
}

export function placeImages(diagram: DiagramData, images: OverlayImage[]) {
  return images.flatMap(image => {
    const from = overlayAnchor(diagram, image.anchor);
    return from ? [{ ...image, x: from.x + image.x, y: from.y + image.y }] : [];
  });
}
