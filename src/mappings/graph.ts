import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force';
import type { PageItem } from '../types/model';
import { flattenLeafBlocks } from '../utils/pageBlocks.ts';
import { isCanvas, listCanvasTabs } from '../utils/sketchTabs.ts';

export type Source = { pageId: string; blockId: string; tabId: string; title: string; label: string };
export type Point = {
  id: string; label: string; sources: Source[]; pageId?: string; group: boolean;
  branch: number; major: boolean; x: number; y: number;
  /** Part of a worked example. It stays faint until the reader zooms in or selects nearby. */
  detail: boolean;
  /** How much hangs off this point. Bigger ones are drawn bigger. */
  weight: number;
  /** Smallest scale (screen pixels per map unit) with room to name this point. Before that it is a small dot. */
  from: number;
};
export type Relation = {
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
      detail: true, weight: 0, from: 0,
    });
    const p = points.get(id)!;
    p.pageId ??= pageId;
    if (p.major || branch.has(p.pageId ?? '')) p.detail = false;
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
    // A diagram that includes its own page's concept maps that concept. Without it,
    // the diagram is a worked example, and its unlinked nodes are parts of the example.
    const conceptMap = pageId === rootId || data.nodes.some(n => key(n.label) === key(pages[pageId].title));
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
      if (conceptMap && 'label' in item) p.detail = false;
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
  const parents = new Map([...branch.keys()].map(id => [id, id === rootId ? null : pages[id].parentId]));
  return { nodes, links, diagrams: diagrams.length, pages: branch.size, parents, start: root };
}

export type Graph = ReturnType<typeof mappingGraph>;

// Positions are resolved once, from deterministic seeds. Pan, zoom and hover never
// run physics, and an edit leaves every point the reader already knows in place.
export function layoutGraph(graph: Graph, previous?: Graph) {
  const { nodes } = graph;
  const before = new Map(previous?.nodes.map(p => [p.id, p]));
  const added = nodes.filter(p => {
    const old = before.get(p.id);
    if (old) { p.x = old.x; p.y = old.y; }
    return !old;
  });
  if (added.length && added.length < nodes.length / 4) placeBeside(graph, new Set(added));
  else if (added.length && nodes.length > 240) layoutByPage(graph);
  else if (added.length) layoutAtOnce(graph);
  return setReveal(graph);
}

function layoutAtOnce({ nodes, links }: Graph) {
  spiral(nodes);
  forceSimulation(nodes).stop()
    .force('links', forceLink<Point, Relation>(links).distance(l => l.kind === 'group' ? 72 : 94)
      .strength(l => l.kind === 'group' ? 0.15 : 0.65))
    .force('charge', forceManyBody<Point>().strength(-740))
    .force('spacing', forceCollide<Point>().radius(n => n.major ? 64 : 38))
    .force('x', forceX<Point>().strength(0.026))
    .force('y', forceY<Point>().strength(0.054))
    .tick(220);
  for (const p of nodes) { p.x *= 1.15; p.y *= 1.12; }
}

function spiral(nodes: Point[]) {
  nodes.forEach((p, i) => {
    p.x = Math.cos(i * 2.4) * Math.sqrt(i) * 24;
    p.y = Math.sin(i * 2.4) * Math.sqrt(i) * 24;
  });
}

type Cluster = { x: number; y: number; radius: number; nodes: Point[]; links: Relation[] };

// The points of one diagram page, arranged around their own center.
function pageClusters(points: Iterable<Point>, links: Relation[]) {
  const clusters = new Map<string, Cluster>();
  const owner = new Map<Point, Cluster>();
  const list = [...points];
  const pages = new Set(list.flatMap(p => p.sources.map(s => s.pageId)));
  for (const p of list) {
    const id = p.pageId && pages.has(p.pageId) ? p.pageId : p.sources[0]?.pageId ?? p.pageId ?? p.id;
    if (!clusters.has(id)) clusters.set(id, { x: 0, y: 0, radius: 0, nodes: [], links: [] });
    clusters.get(id)!.nodes.push(p);
    owner.set(p, clusters.get(id)!);
  }
  for (const l of links) {
    const c = owner.get(l.source);
    if (c && c === owner.get(l.target)) c.links.push(l);
  }
  for (const c of clusters.values()) {
    settle(c);
    c.radius = Math.max(...c.nodes.map(n => Math.hypot(n.x, n.y))) + 38;
  }
  return clusters;
}

// Springs along links and a push between every pair. One page has few points, so
// plain loops beat a general solver, which rebuilds a search tree on every step.
function settle({ nodes, links }: Cluster) {
  spiral(nodes);
  if (nodes.length > 400) {
    forceSimulation(nodes).stop()
      .force('links', forceLink<Point, Relation>(links).distance(80))
      .force('spacing', forceCollide<Point>(38))
      .tick(60);
    return;
  }
  const index = new Map(nodes.map((p, i) => [p, i]));
  const ends = links.map(l => [index.get(l.source)!, index.get(l.target)!]);
  // A busy point is pulled by every link at once. Share each pull so they cannot add up to
  // more than the distance, which would throw the page further apart on every step.
  const degree = nodes.map(() => 0);
  for (const [a, b] of ends) { degree[a]++; degree[b]++; }
  const xs = nodes.map(p => p.x), ys = nodes.map(p => p.y);
  for (let step = 0; step < 44; step++) {
    const heat = 1 - step / 44;
    const dx = xs.map(x => -x * .04 * heat), dy = ys.map(y => -y * .04 * heat);
    for (let a = 0; a < xs.length; a++) for (let b = a + 1; b < xs.length; b++) {
      const x = xs[a] - xs[b] || .1, y = ys[a] - ys[b];
      const gap = Math.max(4, Math.sqrt(x * x + y * y));
      const push = 420 * heat / (gap * gap) + Math.max(0, 74 - gap) / gap * .4;
      dx[a] += x * push; dy[a] += y * push;
      dx[b] -= x * push; dy[b] -= y * push;
    }
    for (const [a, b] of ends) {
      const x = xs[b] - xs[a], y = ys[b] - ys[a];
      const pull = (1 - 84 / Math.max(4, Math.hypot(x, y))) * .5 * heat / Math.min(degree[a], degree[b]);
      const share = degree[b] / (degree[a] + degree[b]);
      dx[a] += x * pull * share; dy[a] += y * pull * share;
      dx[b] -= x * pull * (1 - share); dy[b] -= y * pull * (1 - share);
    }
    for (let i = 0; i < xs.length; i++) { xs[i] += dx[i]; ys[i] += dy[i]; }
  }
  nodes.forEach((p, i) => { p.x = xs[i]; p.y = ys[i]; });
}

// Past a few hundred points, give each page its own territory with its child pages
// packed around it, so a subject stays in one place however deep it grows.
function layoutByPage({ nodes, links, parents }: Graph) {
  type Disc = SimulationNodeDatum & { x: number; y: number; radius: number; id: string };
  const clusters = pageClusters(nodes, links);
  const inside = new Map<string, Disc[]>();
  const order = [...new Set([...parents.keys(), ...clusters.keys()])];
  const root = order[0];
  const radius = new Map<string, number>();
  // Children come after their parents, so walking backward packs the deepest first.
  for (const id of order.reverse()) {
    const own = clusters.get(id)?.radius ?? 0;
    const children = (inside.get(id) ?? []).sort((a, b) => b.radius - a.radius);
    if (children.length) {
      let ring = own;
      children.forEach((c, i) => {
        const angle = i * 2 * Math.PI / Math.min(children.length, 7) + (id.length + i) % 3 * .2;
        if (i % 7 === 0) ring += c.radius * 1.6;
        c.x = Math.cos(angle) * ring;
        c.y = Math.sin(angle) * ring;
      });
      const center: Disc = { id, radius: own, x: 0, y: 0, fx: 0, fy: 0 };
      forceSimulation([center, ...children]).stop()
        .force('spacing', forceCollide<Disc>(c => c.radius + 8).iterations(3))
        .force('x', forceX<Disc>().strength(.12))
        .force('y', forceY<Disc>().strength(.12))
        .tick(90);
    }
    radius.set(id, Math.max(own, ...children.map(c => Math.hypot(c.x, c.y) + c.radius)));
    if (id === root) continue;
    const parent = parents.get(id) ?? root;
    if (!inside.has(parent)) inside.set(parent, []);
    inside.get(parent)!.push({ id, radius: radius.get(id)!, x: 0, y: 0 });
  }
  const queue = [{ id: root, x: 0, y: 0 }];
  for (const { id, x, y } of queue) {
    for (const p of clusters.get(id)?.nodes ?? []) {
      p.x = (p.x + x) * 1.35;
      p.y += y;
    }
    for (const c of inside.get(id) ?? []) queue.push({ id: c.id, x: x + c.x, y: y + c.y });
  }
}

// Settle new points page by page, then slide each group to the nearest open space
// beside something it connects to.
function placeBeside({ nodes, links }: Graph, added: Set<Point>) {
  const cell = 76;
  const taken = new Map<string, Point[]>();
  const at = (x: number, y: number) => Math.floor(x / cell) + '/' + Math.floor(y / cell);
  const claim = (p: Point) => {
    const id = at(p.x, p.y);
    if (!taken.has(id)) taken.set(id, []);
    taken.get(id)!.push(p);
  };
  const free = (x: number, y: number) => {
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) {
      if (taken.get(at(x + i * cell, y + j * cell))?.some(p => Math.hypot(p.x - x, p.y - y) < cell)) return false;
    }
    return true;
  };
  for (const p of nodes) if (!added.has(p)) claim(p);
  const beside = new Map<Point, Point[]>();
  for (const { source, target } of links) for (const [p, other] of [[source, target], [target, source]]) {
    if (!added.has(p)) continue;
    if (!beside.has(p)) beside.set(p, []);
    beside.get(p)!.push(other);
  }
  const waiting = [...pageClusters(added, links).values()];
  while (waiting.length) {
    let anchor: Point | undefined;
    // Start with a group that touches the map. The rest can hang off that one.
    const next = Math.max(0, waiting.findIndex(c => c.nodes.some(p =>
      anchor = beside.get(p)?.find(other => !added.has(other)))));
    const [{ nodes: group }] = waiting.splice(next, 1);
    const { x: ax, y: ay } = anchor ?? { x: 0, y: 0 };
    for (let i = 1; ; i++) {
      const x = ax + Math.cos(i * 2.4) * Math.sqrt(i) * 34, y = ay + Math.sin(i * 2.4) * Math.sqrt(i) * 34;
      if (!group.every(p => free(p.x + x, p.y + y))) continue;
      for (const p of group) { p.x += x; p.y += y; added.delete(p); claim(p); }
      break;
    }
  }
}

/** From here up there is room for every name. */
const ROOMY = .5;

// Decide how far out each point keeps its name. Main subjects claim their space first,
// then mapped pages by the amount below them, then unlinked concepts and examples.
function setReveal(graph: Graph) {
  const { nodes, start } = graph;
  const near = connections(graph);
  const order: Point[] = [];
  const toward = new Map<Point, Point>();
  const seen = new Set<Point>();
  // Stay with one subject's concepts first, then the insides of its examples. Cross
  // to another subject only where nothing closer leads there.
  for (const first of start ? [start, ...nodes] : nodes) {
    const queues: [Point, Point?][][] = [[[first]], [], []];
    const next = [0, 0, 0];
    for (;;) {
      const level = queues.findIndex((queue, i) => next[i] < queue.length);
      if (level < 0) break;
      const [p, up] = queues[level][next[level]++];
      if (seen.has(p)) continue;
      seen.add(p);
      if (up) toward.set(p, up);
      order.push(p);
      for (const { source, target } of near.get(p) ?? []) {
        const other = source === p ? target : source;
        if (!seen.has(other)) queues[other.branch !== p.branch && p !== start ? 2 : Number(other.detail)].push([other, p]);
      }
    }
  }
  for (const p of order.slice().reverse()) {
    const up = toward.get(p);
    if (up) up.weight += p.weight + 1;
  }
  const tier = (p: Point) => p === start ? 0 : p.major ? 1 : p.detail ? 4 : p.pageId ? 2 : 3;
  let waiting = order.sort((a, b) => tier(a) - tier(b) || b.weight - a.weight);
  // A small map fits on one screen. Labels alone compete for room there.
  if (nodes.length <= 240) return graph;
  let reach = 1;
  for (const p of nodes) reach = Math.max(reach, Math.abs(p.x), Math.abs(p.y));
  const shown = waiting.filter(p => p === start || p.major);
  waiting = waiting.slice(shown.length);
  const farthest = 200 / reach;
  for (let scale = farthest; scale < ROOMY; scale *= 1.4) {
    // One label's worth of screen space around every visible point.
    const wide = 112 / scale, tall = 44 / scale;
    const columns = Math.ceil(reach * 2 / wide) + 3;
    const cell = (p: Point) => (Math.floor((p.y + reach) / tall) + 1) * columns + Math.floor((p.x + reach) / wide) + 1;
    const taken = new Map<number, Point[]>();
    const claim = (p: Point) => {
      const id = cell(p);
      if (taken.has(id)) taken.get(id)!.push(p);
      else taken.set(id, [p]);
    };
    shown.forEach(claim);
    waiting = waiting.filter(p => {
      const id = cell(p);
      for (const row of [-columns, 0, columns]) for (const column of [-1, 0, 1]) {
        if (taken.get(id + row + column)?.some(o => Math.abs(o.x - p.x) < wide && Math.abs(o.y - p.y) < tall)) {
          // A hub without room yet keeps its place, so a small neighbor cannot take the name first.
          if (p.weight > 5) claim(p);
          return true;
        }
      }
      p.from = scale === farthest ? 0 : scale;
      claim(p);
      shown.push(p);
      return false;
    });
  }
  for (const p of waiting) p.from = ROOMY;
  return graph;
}

export function connections({ links }: Pick<Graph, 'links'>) {
  const near = new Map<Point, Relation[]>();
  for (const l of links) for (const p of l.source === l.target ? [l.source] : [l.source, l.target]) {
    if (near.has(p)) near.get(p)!.push(l);
    else near.set(p, [l]);
  }
  return near;
}

// What a page says its subject is: the first plain sentence, plus what follows when
// that alone is only a heading or a question.
export function firstSentence(page: PageItem, pages: Record<string, PageItem>) {
  for (const block of flattenLeafBlocks(page.blocks)) {
    if (block.type !== 'markdown') continue;
    const text = block.content.replace(/^(```|~~~)[\s\S]*?^\1.*$/gm, '').replace(/!`[^`]*`/g, '');
    for (const paragraph of text.split(/\n\s*\n/)) {
      if (/^\s*([#|:<]|[-*+] |\d+[.)] |---)/.test(paragraph)) continue;
      const plain = paragraph.replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, id, title) => title ?? pages[id]?.title ?? id)
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/^\s*> ?/gm, '')
        .replace(/\*\*|__|[*`]/g, '').replace(/\s+/g, ' ').trim();
      const sentences = plain.match(/.+?[.!?]["”’)]*(?=\s+["“(]?[\p{Lu}\d]|$)/gu);
      if (!sentences) continue;
      let lead = '';
      for (const sentence of sentences.slice(0, 3)) {
        lead += sentence;
        if (lead.length >= 40 && !lead.endsWith('?')) break;
      }
      return lead.length > 260 ? lead.slice(0, 259).trim() + '…' : lead;
    }
  }
}
