import { SHAPE_MAP } from '../grammar/visualGrammar';
import type { DiagramData, DiagramEdge, DiagramNode, DiagramSubgraph, PageItem } from '../types/model';
import { resolvePageRef } from '../utils/pageLinks';

/** The subgraph plus every subgraph nested inside it. */
function collectSubgraphIds(diagram: DiagramData, sgId: string): Set<string> {
  const ids = new Set<string>([sgId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const s of diagram.subgraphs) {
      if (s.parentId && ids.has(s.parentId) && !ids.has(s.id)) {
        ids.add(s.id);
        grew = true;
      }
    }
  }
  return ids;
}

function uniqueId(base: string, taken: Set<string>): string {
  let id = base;
  let i = 2;
  while (taken.has(id)) id = `${base}_${i++}`;
  taken.add(id);
  return id;
}

/**
 * Builds the diagram for a subgraph's own drill-down page: everything inside the subgraph,
 * plus a gray stand-in for each outside node it is wired to, so the page shows where the
 * flow comes from and goes to. Returns null when the subgraph is empty.
 */
export function buildSubgraphChildDiagram(diagram: DiagramData, sgId: string): DiagramData | null {
  const root = diagram.subgraphs.find((s) => s.id === sgId);
  if (!root) return null;
  const sgIds = collectSubgraphIds(diagram, sgId);
  const members = diagram.nodes.filter((n) => n.subgraphId && sgIds.has(n.subgraphId));
  if (members.length === 0) return null;
  const memberIds = new Set(members.map((n) => n.id));
  const nodeById = new Map(diagram.nodes.map((n) => [n.id, n]));

  const nodes: DiagramNode[] = members.map((n) => ({
    ...n,
    subgraphId: n.subgraphId === sgId ? undefined : n.subgraphId,
  }));
  const subgraphs: DiagramSubgraph[] = diagram.subgraphs
    .filter((s) => sgIds.has(s.id) && s.id !== sgId)
    .map((s) => ({ ...s, parentId: s.parentId === sgId ? undefined : s.parentId }));

  const taken = new Set(diagram.nodes.map((n) => n.id));
  const contextIdFor = new Map<string, string>();
  const contextNode = (outsideId: string): string | undefined => {
    const existing = contextIdFor.get(outsideId);
    if (existing) return existing;
    const outside = nodeById.get(outsideId);
    if (!outside) return undefined;
    const id = uniqueId(`ctx_${outside.id}`, taken);
    contextIdFor.set(outsideId, id);
    nodes.push({
      id,
      label: outside.label,
      shape: outside.shape,
      color: 'gray',
      x: outside.x,
      y: outside.y,
      width: outside.width,
      height: outside.height,
    });
    return id;
  };

  const edges: DiagramEdge[] = [];
  for (const e of diagram.edges) {
    const srcIn = memberIds.has(e.source);
    const tgtIn = memberIds.has(e.target);
    if (!srcIn && !tgtIn) continue;
    const source = srcIn ? e.source : contextNode(e.source);
    const target = tgtIn ? e.target : contextNode(e.target);
    if (!source || !target) continue;
    edges.push({ ...e, id: `e_${source}_${target}_${edges.length + 1}`, source, target });
  }

  // Keep the parent's arrangement (neighbours stay on the side they were on), moved to the origin
  const minX = Math.min(...nodes.map((n) => n.x), ...subgraphs.map((s) => s.x));
  const minY = Math.min(...nodes.map((n) => n.y), ...subgraphs.map((s) => s.y));
  const dx = 48 - minX;
  const dy = 48 - minY;

  return {
    direction: root.direction ?? diagram.direction,
    nodes: nodes.map((n) => ({ ...n, x: Math.round(n.x + dx), y: Math.round(n.y + dy) })),
    subgraphs: subgraphs.map((s) => ({ ...s, x: Math.round(s.x + dx), y: Math.round(s.y + dy) })),
    edges,
    legend: diagram.legend ? { ...diagram.legend } : undefined,
  };
}

/**
 * Replaces a subgraph and everything in it with one Subprocess node that drills down to
 * `childPageId`. Edges that crossed the subgraph's border are re-attached to that node.
 */
export function collapseSubgraphToNode(diagram: DiagramData, sgId: string, childPageId: string): DiagramData {
  const root = diagram.subgraphs.find((s) => s.id === sgId);
  if (!root) return diagram;
  const sgIds = collectSubgraphIds(diagram, sgId);
  const memberIds = new Set(
    diagram.nodes.filter((n) => n.subgraphId && sgIds.has(n.subgraphId)).map((n) => n.id)
  );
  const keptNodes = diagram.nodes.filter((n) => !memberIds.has(n.id));
  const nodeId = uniqueId(sgId, new Set(keptNodes.map((n) => n.id)));
  const spec = SHAPE_MAP.subroutine;

  const seen = new Set<string>();
  const edges: DiagramEdge[] = [];
  for (const e of diagram.edges) {
    const source = memberIds.has(e.source) ? nodeId : e.source;
    const target = memberIds.has(e.target) ? nodeId : e.target;
    if (source === target) continue;
    const key = `${source}>${target}>${e.kind}>${e.label ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push(source === e.source && target === e.target ? e : { ...e, source, target, sourcePort: undefined, targetPort: undefined });
  }

  return {
    ...diagram,
    subgraphs: diagram.subgraphs.filter((s) => !sgIds.has(s.id)),
    nodes: [
      ...keptNodes,
      {
        id: nodeId,
        label: root.title,
        shape: 'subroutine',
        color: root.color,
        x: Math.round(root.x + (root.width - spec.defaultWidth) / 2),
        y: Math.round(root.y + (root.height - spec.defaultHeight) / 2),
        width: spec.defaultWidth,
        height: spec.defaultHeight,
        subgraphId: root.parentId,
        drillDownPageId: childPageId,
      },
    ],
    edges,
  };
}

/**
 * `%% @drill` may name a page by title (easier to write by hand or by an AI). Turns those
 * into page ids; a target that matches no page is dropped and reported.
 */
export function resolveDrillTargets(
  diagram: DiagramData,
  pages: Record<string, PageItem>,
  fromPageId?: string
): { diagram: DiagramData; unresolved: string[] } {
  const unresolved: string[] = [];
  const fix = <T extends { drillDownPageId?: string }>(item: T): T => {
    if (!item.drillDownPageId || pages[item.drillDownPageId]) return item;
    const page = resolvePageRef(pages, item.drillDownPageId, fromPageId);
    if (!page) unresolved.push(item.drillDownPageId);
    return { ...item, drillDownPageId: page?.id };
  };
  const nodes = diagram.nodes.map(fix);
  const subgraphs = diagram.subgraphs.map(fix);
  return { diagram: { ...diagram, nodes, subgraphs }, unresolved };
}
