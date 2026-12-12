import type { DrillLink, PageItem } from '../types/model';

// Independent of semantic node colours. A pane flip must not change the pair.
const inks = ['#087f80', '#c25215', '#4365c5', '#b13b71'];

export function openConnections(
  ids: (string | null)[],
  pages: Record<string, PageItem>,
  sources: Map<string, { parentPageId: string }[]>
): Record<string, DrillLink> {
  const open = new Set(ids.filter((id): id is string => !!id && !!pages[id]));
  const parents = new Map<string, string>();
  for (const id of open) {
    const parent = pages[id].parentId;
    const source = sources.get(id)?.find(s => s.parentPageId !== id && open.has(s.parentPageId));
    if (parent && open.has(parent)) parents.set(id, parent);
    else if (source) parents.set(id, source.parentPageId);
  }
  function depth(id: string) {
    const seen = new Set<string>();
    while (parents.has(id) && !seen.has(id)) {
      seen.add(id);
      id = parents.get(id)!;
    }
    return seen.size;
  }
  const sorted = [...parents.keys()].sort((a, b) => depth(a) - depth(b) || a.localeCompare(b));
  return Object.fromEntries(sorted.map((id, i) => [id, {
    index: i + 1, color: inks[i % inks.length], parentPageId: parents.get(id)!,
  }]));
}
