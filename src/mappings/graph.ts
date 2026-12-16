import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from 'd3-force';
import type { PageItem } from '../types/model';
import { flattenLeafBlocks } from '../utils/pageBlocks.ts';
import { isCanvas, listCanvasTabs } from '../utils/sketchTabs.ts';

export type Source = { pageId: string; blockId: string; tabId: string; title: string; label: string };
export type Point = {
  id: string; label: string; sources: Source[]; pageId?: string; group: boolean;
  branch: number; major: boolean; x: number; y: number;
};
type Relation = {
  source: Point; target: Point; label: string; kind: 'edge' | 'group' | 'nested';
  direction: 'forward' | 'both' | 'none';
};

const key = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

// Only a shared drill target can join concepts across diagrams. Two nodes
// named "Worker" or "API" do not, by themselves, denote the same thing.
export function mappingGraph(pages: Record<string, PageItem>, rootId: string) {
  const children = new Map<string, string[]>();
  for (const p of Object.values(pages)) {
    if (!p.parentId) continue;
    if (!children.has(p.parentId)) children.set(p.parentId, []);
    children.get(p.parentId)!.push(p.id);
  }
  const branch = new Map([[rootId, -1]]);
  for (const [id, parentBranch] of branch) {
    children.get(id)?.sort((a, b) => pages[a].order - pages[b].order).forEach((child, i) => {
      if (!branch.has(child)) branch.set(child, id === rootId ? i : parentBranch);
    });
  }
  const diagrams = [...branch.keys()].flatMap(pageId =>
    flattenLeafBlocks(pages[pageId].blocks).flatMap(block => !isCanvas(block) ? [] :
      listCanvasTabs(block).flatMap(tab => 'diagram' in tab ? [{
        pageId, blockId: block.id, tabId: tab.id, title: tab.title, data: tab.diagram,
      }] : [])));
  // Index only unambiguous, local concepts. The same term may have different
  // meanings on two tabs, so ambiguous drills stay attached to the page.
  const specific = new Map<string, string | null>();
  for (const { pageId, blockId, tabId, data } of diagrams) {
    for (const n of data.nodes) {
      if (n.drillDownPageId || key(n.label) === key(pages[pageId].title)) continue;
      const k = pageId + '/' + key(n.label);
      specific.set(k, specific.has(k) ? null : [pageId, blockId, tabId, n.id].join('/'));
    }
  }
  const points = new Map<string, Point>();
  const links: Relation[] = [];
  const hub = (id: string) => 'page/' + id;
  function point(id: string, label: string, pageId: string | undefined, owner: string, group = false) {
    if (!points.has(id)) points.set(id, {
      id, label, pageId, sources: [], group, x: 0, y: 0,
      branch: branch.get(pageId ?? '') ?? branch.get(owner)!,
      major: pages[pageId ?? '']?.parentId === rootId,
    });
    const p = points.get(id)!;
    p.pageId ??= pageId;
    return p;
  }
  const connect = (source: Point, target: Point, kind: Relation['kind'], label: string, direction: Relation['direction'] = 'none') => {
    if (source !== target || kind === 'edge') links.push({ source, target, kind, label, direction });
  };
  const incoming = new Set<string>();
  const drills = new Map<Point, string>();
  const entries = new Map<string, Point[]>();
  for (const { data, ...source } of diagrams) {
    const { pageId } = source;
    const local = new Map<string, Point>();
    const prefix = [pageId, source.blockId, source.tabId, ''].join('/');
    const targets = new Set(data.edges.map(e => e.target));
    for (const item of [...data.nodes, ...data.subgraphs]) {
      const label = 'label' in item ? item.label : item.title;
      const dest = item.drillDownPageId && pages[item.drillDownPageId]?.id;
      const isRoot = pageId !== rootId && !dest && key(label) === key(pages[pageId].title);
      let id = isRoot ? hub(pageId) : prefix + item.id;
      let drill = false;
      if (dest) {
        if (branch.has(dest)) {
          const match = specific.get(dest + '/' + key(label));
          const prior = points.get(hub(dest));
          // Different drills can explain different concepts on one page.
          // Maintain their identities and connect them to the shared page.
          if (match) id = match;
          else if (prior && ![prior.label, pages[dest].title].some(name =>
            key(name) === key(label) || key(label.split('\n')[0]) === key(name))) drill = true;
          else id = hub(dest);
          if (!match && dest !== pageId) incoming.add(dest);
        } else id = 'lesson/' + dest + '/' + key(label);
      }
      const p = point(id, label, dest || (isRoot ? pageId : undefined), pageId, 'title' in item);
      if (pageId === rootId && 'label' in item && !targets.has(item.id)) p.major = true;
      if (drill && dest) drills.set(p, dest);
      p.sources.push({ ...source, label });
      local.set(item.id, p);
    }
    for (const edge of data.edges) {
      const a = local.get(edge.source), b = local.get(edge.target);
      if (a && b) connect(a, b, 'edge', edge.label || '', edge.kind === 'bidirectional' ? 'both' :
        edge.kind.startsWith('open') ? 'none' : 'forward');
    }
    for (const item of [...data.nodes, ...data.subgraphs]) {
      const parent = local.get(('label' in item ? item.subgraphId : item.parentId) ?? '');
      if (parent) connect(parent, local.get(item.id)!, 'group', 'contains');
    }
    // Attach a nested example to its entry points if it doesn't restate
    // the parent's concept. Never infer a semantic verb for this link.
    const roots = data.nodes.filter(n => !targets.has(n.id));
    const start = roots.length ? roots : data.nodes.slice(0, 1);
    if (!entries.has(pageId)) entries.set(pageId, []);
    entries.get(pageId)!.push(...start.map(n => local.get(n.id)!));
  }
  const pagePoint = (id: string) => point(hub(id), pages[id].title, id, id);
  for (const [p, dest] of drills) connect(p, pagePoint(dest), 'nested', 'opens');
  const root = entries.get(rootId)?.[0];
  for (const id of branch.keys()) {
    if (id === rootId) continue;
    const anchor = pagePoint(id);
    if (!incoming.has(id)) {
      const parent = pages[id].parentId!;
      connect(parent === rootId && root ? root : pagePoint(parent), anchor, 'nested', 'child page');
    }
    for (const entry of entries.get(id) ?? []) connect(anchor, entry, 'nested', 'diagram entry');
  }
  const nodes = [...points.values()];
  return { nodes, links, diagrams: diagrams.length, pages: branch.size };
}

export type Graph = ReturnType<typeof mappingGraph>;

// Resolve once, with deterministic seeds. Pan, zoom and hover never run physics.
export function layoutGraph(graph: Graph, previous?: Graph) {
  const { nodes, links } = graph;
  const before = new Map(previous?.nodes.map(p => [p.id, p]));
  const same = previous && previous.nodes.length === nodes.length && previous.links.length === links.length &&
    nodes.every(p => before.has(p.id)) && links.every((l,i) => l.source.id === previous.links[i].source.id &&
      l.target.id === previous.links[i].target.id && l.kind === previous.links[i].kind);
  if (!same && nodes.length > 240) return layoutByPage(graph);
  nodes.forEach((p, i) => {
    const old = before.get(p.id);
    if (old) {
      p.x = same ? old.x : old.x / 1.15;
      p.y = same ? old.y : old.y / 1.12;
      return;
    }
    const angle = i * 2.4;
    p.x = Math.cos(angle) * Math.sqrt(i) * 24;
    p.y = Math.sin(angle) * Math.sqrt(i) * 24;
  });
  if (same) return graph;
  // Use the previous view as the starting point for incremental edits.
  // A fresh workspace always starts from the deterministic spiral above.
  forceSimulation(nodes).stop().alpha(before.size ? .32 : 1)
    .force('links', forceLink<Point, Relation>(links).distance(l => l.kind === 'group' ? 72 : 94)
      .strength(l => l.kind === 'group' ? 0.15 : 0.65))
    .force('charge', forceManyBody<Point>().strength(-740))
    .force('spacing', forceCollide<Point>().radius(n => n.major ? 64 : 38))
    .force('x', forceX<Point>().strength(0.026))
    .force('y', forceY<Point>().strength(0.054))
    .tick(220);
  for (const p of nodes) { p.x *= 1.15; p.y *= 1.12; }
  return graph;
}

// Past a few hundred points, solve independent page interiors and the smaller
// network between pages. Crossing links still use their real endpoints on screen.
function layoutByPage(graph: Graph) {
  type Cluster = {
    x: number; y: number; radius: number; nodes: Point[]; links: Relation[];
  };
  const clusters = new Map<string, Cluster>();
  const owner = new Map<Point, Cluster>();
  const pages = new Set(graph.nodes.flatMap(p => p.sources.map(s => s.pageId)));
  for (const p of graph.nodes) {
    const id = p.pageId && pages.has(p.pageId) ? p.pageId : p.sources[0]?.pageId ?? p.id;
    if (!clusters.has(id)) clusters.set(id, { x: NaN, y: NaN, radius: 0, nodes: [], links: [] });
    const c = clusters.get(id)!;
    p.x = p.y = NaN;
    c.nodes.push(p);
    owner.set(p, c);
  }
  const bridges = [];
  for (const l of graph.links) {
    const source = owner.get(l.source)!, target = owner.get(l.target)!;
    if (source === target) source.links.push(l);
    else bridges.push({ source, target });
  }
  const groups = [...clusters.values()];
  for (const c of groups) {
    forceSimulation(c.nodes).stop().alphaDecay(.135)
      .force('links', forceLink<Point, Relation>(c.links).distance(80).strength(.5))
      .force('charge', forceManyBody<Point>().strength(-600))
      .force('spacing', forceCollide<Point>(36))
      .force('x', forceX<Point>().strength(.08))
      .force('y', forceY<Point>().strength(.08))
      .tick(34);
    c.radius = Math.max(...c.nodes.map(n => Math.hypot(n.x, n.y))) + 38;
  }
  if (groups.length > 1) {
    forceSimulation(groups).stop().alphaDecay(.05)
      .force('links', forceLink<Cluster, { source: Cluster; target: Cluster }>(bridges)
        .distance(l => l.source.radius + l.target.radius + 60))
      .force('spacing', forceCollide<Cluster>(g => g.radius).iterations(2))
      .force('x', forceX<Cluster>().strength(.03))
      .force('y', forceY<Cluster>().strength(.1))
      .tick(105);
    for (const c of groups) for (const p of c.nodes) {
      p.x = (c.x + p.x) * 1.35;
      p.y += c.y;
    }
  }
  return graph;
}
