import type { DiagramData, DiagramOverlay } from '../types/model';

export const overlayAnchor = (diagram: DiagramData, id: string) =>
  diagram.nodes.find(n => n.id === id) ?? diagram.subgraphs.find(s => s.id === id);

const supported = new Set(['ellipse', 'rectangle', 'diamond', 'freedraw', 'text', 'arrow', 'line']);

/** Stored in diagram space relative to the anchor's top left. No external files or links. */
export function readOverlay(value: unknown): DiagramOverlay {
  const item = value as DiagramOverlay;
  if (!item || typeof item.anchor !== 'string' || !item.anchor.trim() || !Array.isArray(item.elements)
    || item.elements.some(el => !el || !supported.has(String(el.type)) || el.link || el.fileId)) {
    throw new Error('Use an anchor ID and compact drawing elements without links or files.');
  }
  return { anchor: item.anchor, elements: item.elements };
}

export function replaceOverlay(diagram: DiagramData, layer: DiagramOverlay): DiagramData {
  if (!overlayAnchor(diagram, layer.anchor)) throw new Error('Unknown overlay anchor: ' + layer.anchor);
  const overlays = (diagram.overlays ?? []).filter(o => o.anchor !== layer.anchor);
  if (layer.elements.length) overlays.push(layer);
  return { ...diagram, overlays: overlays.length ? overlays : undefined };
}
