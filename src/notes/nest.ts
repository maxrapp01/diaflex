import type { CanvasTab } from '../types/model';

/** The selected text stays the link label, even if the child has a different title. */
export interface NestSource {
  blockId: string;
  text?: string;
  offset?: number;
  tabId?: string;
  pickedId?: string;
}

// If a highlight has moved, only relink it when it still has one unambiguous match.
// Callers place a separate link beside the source when markup makes this unsafe.
export function linkHighlight(markdown: string, source: NestSource, childId: string): string | null {
  const text = source.text?.trim();
  if (!text || /[\n\r[\]|`*~]/.test(text)) return null;
  const index = source.offset !== undefined && markdown.startsWith(text, source.offset)
    ? source.offset : markdown.indexOf(text) === markdown.lastIndexOf(text) ? markdown.indexOf(text) : -1;
  if (index < 0) return null;
  const end = index + text.length;
  const before = markdown.slice(0, index);
  const line = markdown.split('\n')[before.split('\n').length - 1];
  if (/^\s*\|/.test(line)) return null;
  for (const match of markdown.matchAll(/```[\s\S]*?(?:```|$)|`[^`\n]*`|\[\[.*?\]\]|\[[^\]\n]*\]\([^\n)]*\)|https?:\/\/\S+/g)) {
    if (match.index < end && match.index + match[0].length > index) return null;
  }
  return before + `[[${childId}|${text}]]` + markdown.slice(end);
}

/** One free, explicitly picked object can host the child. Never replace an existing link. */
export function linkCanvasPick(tab: CanvasTab, pick: string, childId: string) {
  if ('diagram' in tab) {
    const { nodes, subgraphs } = tab.diagram;
    const target = [...nodes, ...subgraphs].find(item => item.id === pick);
    if (!target || target.drillDownPageId) return null;
    const attach = <T extends { id: string }>(item: T) =>
      item.id === pick ? { ...item, drillDownPageId: childId } : item;
    return { diagram: { ...tab.diagram, nodes: nodes.map(attach), subgraphs: subgraphs.map(attach) } };
  }
  if ('scene' in tab) {
    const target = tab.scene.objects.find(o => o.id === pick);
    if (!target || target.drillDownPageId) return null;
    return { scene: { ...tab.scene, objects: tab.scene.objects.map(o => o === target
      ? { ...o, drillDownPageId: childId } : o) } };
  }
  const target = tab.sketch.elements.find(e => e.id === pick && !e.isDeleted);
  if (!target || target.link) return null;
  const elements = tab.sketch.elements.map(e => e !== target ? e : {
    ...e, link: 'diaflex://' + childId, version: Number(e.version ?? 0) + 1,
    versionNonce: Math.floor(Math.random() * 2147483647), updated: Date.now(),
  });
  return { sketch: { ...tab.sketch, elements } };
}
