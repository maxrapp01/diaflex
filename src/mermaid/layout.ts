import { layoutSequence } from './sequence';
import { BoxIndex, type Box } from '../utils/edgeRouting';
import type { DiagramData, DiagramNode, DiagramSubgraph } from '../types/model';

/**
 * Clean hierarchical layered layout (Sugiyama-inspired) supporting TD, LR, BT, RL
 * and automatic subgraph bounding box packing with nesting support.
 */
export function autoLayoutDiagram(diagram: DiagramData): DiagramData {
  if (diagram.sequence) return layoutSequence(diagram);
  const nodes: DiagramNode[] = diagram.nodes.map((n) => ({ ...n }));
  const subgraphs: DiagramSubgraph[] = diagram.subgraphs.map((s) => ({ ...s }));
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  if (nodes.length === 0) {
    const horizontal = diagram.direction === 'LR' || diagram.direction === 'RL';
    let offset = 40;
    for (const sg of subgraphs) {
      if (!sg.lane) continue;
      sg.x = horizontal ? 40 : offset;
      sg.y = horizontal ? offset : 40;
      offset += (horizontal ? sg.height : sg.width) + 16;
    }
    return { ...diagram, nodes, subgraphs };
  }

  // Build adjacency & in-degree for topological layering
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const n of nodes) {
    outgoing.set(n.id, []);
    incoming.set(n.id, []);
  }
  for (const e of diagram.edges) {
    if (nodeMap.has(e.source) && nodeMap.has(e.target) && e.source !== e.target) {
      outgoing.get(e.source)!.push(e.target);
      incoming.get(e.target)!.push(e.source);
    }
  }

  // Longest-path layering. Edges that close a cycle do not count.
  const rank = new Map<string, number>();
  const state = new Map<string, 'open' | 'done'>();
  const settled: string[] = [];
  const ahead = new Map<string, string[]>(nodes.map(n => [n.id, []]));

  // Roots first (nodes with 0 incoming edges)
  const roots = nodes.filter((n) => (incoming.get(n.id)?.length ?? 0) === 0);
  for (const root of [...roots, ...nodes]) {
    if (state.has(root.id)) continue;
    state.set(root.id, 'open');
    const stack = [{ id: root.id, next: 0 }];
    while (stack.length) {
      const top = stack[stack.length - 1];
      const target = outgoing.get(top.id)![top.next++];
      if (target === undefined) {
        state.set(top.id, 'done');
        settled.push(top.id);
        stack.pop();
        continue;
      }
      if (state.get(target) === 'open') continue;
      ahead.get(top.id)!.push(target);
      if (!state.has(target)) {
        state.set(target, 'open');
        stack.push({ id: target, next: 0 });
      }
    }
  }
  for (const id of settled.reverse()) {
    const depth = rank.get(id) ?? 0;
    rank.set(id, depth);
    for (const next of ahead.get(id)!) rank.set(next, Math.max(rank.get(next) ?? 0, depth + 1));
  }

  // Group nodes into layers
  const layers = new Map<number, DiagramNode[]>();
  let maxRank = 0;
  for (const n of nodes) {
    const r = rank.get(n.id) ?? 0;
    maxRank = Math.max(maxRank, r);
    const list = layers.get(r) ?? [];
    list.push(n);
    layers.set(r, list);
  }

  orderLayers(layers, maxRank, incoming, outgoing);

  const dir = diagram.direction || 'LR';
  const isHorizontal = dir === 'LR' || dir === 'RL';
  const isReversed = dir === 'RL' || dir === 'BT';

  const layerGap = isHorizontal ? 96 : 84;
  const siblingGap = isHorizontal ? 44 : 56;
  const startOffset = 64;

  // Compute maximum cross-axis extent for centering layers nicely
  const layerPrimarySizes: number[] = [];
  const layerCrossSizes: number[] = [];
  for (let r = 0; r <= maxRank; r++) {
    const list = layers.get(r) ?? [];
    let maxPrimary = 0;
    let totalCross = 0;
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      maxPrimary = Math.max(maxPrimary, isHorizontal ? n.width : n.height);
      totalCross += isHorizontal ? n.height : n.width;
      if (i > 0) totalCross += siblingGap;
    }
    layerPrimarySizes.push(maxPrimary);
    layerCrossSizes.push(totalCross);
  }

  const maxCross = Math.max(...layerCrossSizes, 0);

  // When a branch skips a step and rejoins, centering all three puts the
  // shortcut and its label directly through the skipped step. Reserve the
  // center line for the shortcut. Swimlanes place their own cross-axis rows.
  const bypassed = new Set<number>();
  if (!subgraphs.some(s => s.lane)) {
    for (const edge of diagram.edges) {
      const from = rank.get(edge.source);
      const to = rank.get(edge.target);
      if (from === undefined || to === undefined || to <= from + 1) continue;
      if (layers.get(from)?.length !== 1 || layers.get(to)?.length !== 1) continue;
      for (let r = from + 1; r < to; r++) {
        if (layers.get(r)?.length === 1) bypassed.add(r);
      }
    }
  }

  // Side by side, a label needs the width of the gap it sits in.
  const labelRoom = new Map<number, number>();
  if (isHorizontal) for (const edge of diagram.edges) {
    const from = rank.get(edge.source), to = rank.get(edge.target);
    if (!edge.label || from === undefined || to === undefined || Math.abs(from - to) !== 1) continue;
    const gapId = Math.min(from, to);
    labelRoom.set(gapId, Math.max(labelRoom.get(gapId) ?? 0, Math.min(240, edge.label.length * 6.8 + 54)));
  }

  const gapAfter = (r: number) => Math.max(layerGap, Math.round(labelRoom.get(r) ?? 0), borderRoom(r));
  const borderRoom = groupBorders(nodes, subgraphs, rank, isHorizontal, isReversed);

  let primaryCursor = startOffset;
  const rankOrder = Array.from({ length: maxRank + 1 }, (_, i) => (isReversed ? maxRank - i : i));

  for (const r of rankOrder) {
    const list = layers.get(r) ?? [];
    const primarySize = layerPrimarySizes[r];
    const crossSize = layerCrossSizes[r];
    let crossCursor = startOffset + Math.round((maxCross - crossSize) / 2);
    if (bypassed.has(r)) crossCursor = startOffset + Math.round(maxCross / 2) + siblingGap;

    for (const n of list) {
      if (isHorizontal) {
        n.x = Math.round(primaryCursor + (primarySize - n.width) / 2);
        n.y = Math.round(crossCursor);
        crossCursor += n.height + siblingGap;
      } else {
        n.x = Math.round(crossCursor);
        n.y = Math.round(primaryCursor + (primarySize - n.height) / 2);
        crossCursor += n.width + siblingGap;
      }
    }
    primaryCursor += primarySize + gapAfter(isReversed ? r - 1 : r);
  }

  // Fit subgraphs around their member nodes and child subgraphs (bottom-up)
  const fitSubgraphBounds = (sgList: DiagramSubgraph[]) => {
    const depthOf = (sg: DiagramSubgraph): number => {
      let d = 0;
      let cur = sg.parentId;
      const seen = new Set<string>([sg.id]);
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        const parent = sgList.find((s) => s.id === cur);
        if (!parent) break;
        d++;
        cur = parent.parentId;
      }
      return d;
    };

    const sorted = [...sgList].sort((a, b) => depthOf(b) - depthOf(a));
    const padTop = isHorizontal ? PAD.top : PAD_TOP_VERTICAL;
    for (const sg of sorted) {
      const childNodes = nodes.filter((n) => n.subgraphId === sg.id);
      const childSgs = sgList.filter((s) => s.parentId === sg.id);

      if (childNodes.length === 0 && childSgs.length === 0) continue;

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      for (const n of childNodes) {
        minX = Math.min(minX, n.x);
        minY = Math.min(minY, n.y);
        maxX = Math.max(maxX, n.x + n.width);
        maxY = Math.max(maxY, n.y + n.height);
      }
      for (const c of childSgs) {
        minX = Math.min(minX, c.x);
        minY = Math.min(minY, c.y);
        maxX = Math.max(maxX, c.x + c.width);
        maxY = Math.max(maxY, c.y + c.height);
      }

      sg.x = Math.round(minX - PAD.x);
      sg.y = Math.round(minY - padTop);
      sg.width = Math.max(180, Math.round(maxX - minX + PAD.x * 2));
      sg.height = Math.max(120, Math.round(maxY - minY + padTop + PAD.bottom));
    }
  };

  fitSubgraphBounds(subgraphs);

  // Keep the ranks along the flow axis. Stack each owner's actions on the
  // other axis, in declaration order, with room for parallel actions.
  const lanes = subgraphs.filter(s => s.lane && !s.parentId);
  if (lanes.length) {
    const groups = new Map(subgraphs.map(s => [s.id, s]));
    // Leave room for ordinary subgraph titles and borders within a lane.
    const members = new Map<string, DiagramNode[]>();
    let depth = 0;
    for (const node of nodes) {
      let group = node.subgraphId && groups.get(node.subgraphId);
      let level = 0;
      while (group && group.parentId && level < groups.size) {
        group = groups.get(group.parentId);
        level++;
      }
      if (!group || !group.lane) continue;
      depth = Math.max(depth, level);
      if (!members.has(group.id)) members.set(group.id, []);
      members.get(group.id)!.push(node);
    }
    const padX = depth * 28;
    const padY = depth * 44;
    const cross = isHorizontal ? 'y' : 'x';
    const size = isHorizontal ? 'height' : 'width';
    let cursor = 20;
    for (const lane of lanes) {
      const occupants = members.get(lane.id) ?? [];
      const byRank = new Map<number, DiagramNode[]>();
      for (const node of occupants) {
        node[isHorizontal ? 'x' : 'y'] += isHorizontal ? padX : padY;
        const r = rank.get(node.id)!;
        if (!byRank.has(r)) byRank.set(r, []);
        byRank.get(r)!.push(node);
      }
      const extent = (list: DiagramNode[]) =>
        list.reduce((sum, n) => sum + n[size] + siblingGap, -siblingGap);
      const breadth = Math.max(isHorizontal ? 58 : 148, ...Array.from(byRank.values(), extent));
      for (const list of byRank.values()) {
        let offset = cursor + (isHorizontal ? 54 + padY : 24 + padX) + (breadth - extent(list)) / 2;
        for (const node of list) {
          node[cross] = Math.round(offset);
          offset += node[size] + siblingGap;
        }
      }
      if (isHorizontal) {
        Object.assign(lane, { x: 36, y: cursor, width: primaryCursor - layerGap - 8 + padX * 2, height: breadth + 82 + padY * 2 });
      } else {
        Object.assign(lane, { x: cursor, y: 12, width: breadth + 48 + padX * 2, height: primaryCursor - layerGap + 16 + padY * 2 });
      }
      cursor += lane[size] + 16;
    }
    const assigned = new Set([...members.values()].flat());
    for (const node of nodes) {
      if (!assigned.has(node)) node[cross] += cursor;
    }
    fitSubgraphBounds(subgraphs.filter(s => !lanes.includes(s)));
    return { ...diagram, nodes, subgraphs };
  }

  // Layers are centred one by one, so a node that is NOT in a subgraph can land inside that
  // subgraph's box and read as a member. Slide such nodes out, across the flow direction.
  const gap = 28;
  const overlaps = (a: { x: number; y: number; width: number; height: number }, b: typeof a, pad = 0) =>
    a.x < b.x + b.width + pad && a.x + a.width + pad > b.x && a.y < b.y + b.height + pad && a.y + a.height + pad > b.y;

  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const sg of subgraphs) {
      // Only loose (top-level) nodes are moved; a node in another subgraph stays with its group
      for (const n of nodes) {
        if (n.subgraphId || !overlaps(n, sg, 8)) continue;
        const before = isHorizontal ? sg.y - gap - n.height : sg.x - gap - n.width;
        const after = isHorizontal ? sg.y + sg.height + gap : sg.x + sg.width + gap;
        const cur = isHorizontal ? n.y : n.x;
        let target = Math.abs(cur - before) <= Math.abs(after - cur) ? before : after;
        const step = target === before ? -1 : 1;
        // Keep going in the same direction until it is clear of the other loose nodes too
        for (let guard = 0; guard < 12; guard++) {
          const probe = isHorizontal ? { ...n, y: target } : { ...n, x: target };
          const hit = nodes.find((o) => o.id !== n.id && overlaps(probe, o, 12));
          if (!hit) break;
          target = step < 0
            ? (isHorizontal ? hit.y - gap - n.height : hit.x - gap - n.width)
            : (isHorizontal ? hit.y + hit.height + gap : hit.x + hit.width + gap);
        }
        if (isHorizontal) n.y = Math.round(target);
        else n.x = Math.round(target);
        moved = true;
      }
    }
    if (!moved) break;
    fitSubgraphBounds(subgraphs);
  }

  separateGroups(nodes, subgraphs, isHorizontal, () => fitSubgraphBounds(subgraphs));

  return {
    ...diagram,
    nodes,
    subgraphs,
  };
}

/** Space the borders and titles of groups need between one rank and the next. */
function groupBorders(nodes: DiagramNode[], subgraphs: DiagramSubgraph[], rank: Map<string, number>, isHorizontal: boolean, isReversed: boolean) {
  const groups = new Map(subgraphs.map(s => [s.id, s]));
  const chain = (id?: string) => {
    const ids: string[] = [];
    for (let sg = id ? groups.get(id) : undefined; sg && !ids.includes(sg.id); sg = sg.parentId ? groups.get(sg.parentId) : undefined) ids.push(sg.id);
    return ids;
  };
  const span = new Map<string, { first: number; last: number }>();
  for (const n of nodes) for (const id of chain(n.subgraphId)) {
    const r = rank.get(n.id)!, s = span.get(id) ?? { first: r, last: r };
    span.set(id, { first: Math.min(s.first, r), last: Math.max(s.last, r) });
  }
  const opening = new Map<number, number>(), closing = new Map<number, number>();
  for (const n of nodes) {
    const r = rank.get(n.id)!, ids = chain(n.subgraphId);
    opening.set(r, Math.max(opening.get(r) ?? 0, ids.filter(id => span.get(id)!.first === r).length));
    closing.set(r, Math.max(closing.get(r) ?? 0, ids.filter(id => span.get(id)!.last === r).length));
  }
  const [top, bottom] = isHorizontal ? [PAD.x, PAD.x] : [PAD_TOP_VERTICAL, PAD.bottom];
  const [before, after] = isReversed ? [bottom, top] : [top, bottom];
  return (r: number) => {
    const ends = closing.get(r) ?? 0, starts = opening.get(r + 1) ?? 0;
    return ends || starts ? ends * after + starts * before + 20 : 0;
  };
}

/**
 * Groups that share a stretch of the flow each get their own band across it: from the top (or left),
 * a group that would overlap an earlier one moves past it with everything inside. Innermost first.
 */
function separateGroups(nodes: DiagramNode[], subgraphs: DiagramSubgraph[], isHorizontal: boolean, refit: () => void) {
  if (subgraphs.length < 2) return;
  const side = isHorizontal ? 'y' : 'x', breadth = isHorizontal ? 'height' : 'width';
  type Block = { box: DiagramNode | DiagramSubgraph; group: boolean };
  const known = new Set(subgraphs.map(s => s.id));
  const children = new Map<string, Block[]>();
  for (const box of nodes) push(children, box.subgraphId && known.has(box.subgraphId) ? box.subgraphId : '', { box, group: false });
  for (const box of subgraphs) push(children, box.parentId && known.has(box.parentId) ? box.parentId : '', { box, group: true });

  const shift = ({ box, group }: Block, by: number) => {
    box[side] += by;
    if (group) for (const child of children.get(box.id) ?? []) shift(child, by);
  };
  const arrange = (id: string) => {
    const blocks = children.get(id) ?? [];
    const groups = blocks.filter(b => b.group);
    for (const { box } of groups) arrange(box.id);
    if (!groups.length) return;
    refit();
    const settled = new BoxIndex<Block>();
    for (const block of [...blocks].sort((a, b) => a.box[side] - b.box[side])) {
      for (let tries = 0; tries < blocks.length; tries++) {
        let edge = -Infinity;
        settled.find(block.box, 0, (other, box) => {
          if (block.group || other.group) edge = Math.max(edge, box[side] + box[breadth]);
          return false;
        });
        if (edge === -Infinity) break;
        shift(block, Math.round(edge + 28 - block.box[side]));
      }
      settled.add(block.box, block);
    }
  };
  arrange('');
  refit();
}

/**
 * Orders each layer so arrows between neighbouring layers cross as little as possible. Members of
 * a subgraph stay together, and the written order is kept unless another one really crosses less.
 */
function orderLayers(
  layers: Map<number, DiagramNode[]>,
  maxRank: number,
  incoming: Map<string, string[]>,
  outgoing: Map<string, string[]>
) {
  const order: DiagramNode[][] = [];
  for (let r = 0; r <= maxRank; r++) {
    order.push((layers.get(r) ?? []).sort((a, b) => (a.subgraphId ?? '').localeCompare(b.subgraphId ?? '')));
  }
  const place = new Map<string, number>();
  const layerOf = new Map<string, number>();
  order.forEach((list, r) => list.forEach(n => layerOf.set(n.id, r)));
  const number = (list: DiagramNode[]) => list.forEach((n, i) => place.set(n.id, i));
  const crossings = () => {
    order.forEach(number);
    let total = 0;
    for (let r = 0; r < maxRank; r++) {
      const ends = order[r].flatMap(n => (outgoing.get(n.id) ?? []).filter(id => layerOf.get(id) === r + 1).map(id => place.get(id)!).sort((a, b) => a - b));
      // Count pairs out of order with a prefix-sum tree.
      const size = order[r + 1].length, tree = new Array<number>(size + 1).fill(0);
      ends.forEach((end, seen) => {
        let before = 0;
        for (let i = end + 1; i > 0; i -= i & -i) before += tree[i];
        total += seen - before;
        for (let i = end + 1; i <= size; i += i & -i) tree[i]++;
      });
    }
    return total;
  };

  let best = crossings();
  let kept = order.map(list => [...list]);
  for (let sweep = 0; sweep < 6 && best > 0; sweep++) {
    const down = sweep % 2 === 0;
    for (let i = 1; i <= maxRank; i++) {
      const r = down ? i : maxRank - i, fixed = down ? r - 1 : r + 1;
      const average = new Map(order[r].map((n, own) => {
        const near = ((down ? incoming : outgoing).get(n.id) ?? []).filter(id => layerOf.get(id) === fixed);
        // Compare as a fraction of the layer, so layers of different sizes line up.
        const at = near.length ? near.reduce((sum, id) => sum + place.get(id)! + 0.5, 0) / near.length / order[fixed].length : (own + 0.5) / order[r].length;
        return [n.id, at];
      }));
      order[r].sort((a, b) => (a.subgraphId ?? '').localeCompare(b.subgraphId ?? '') || average.get(a.id)! - average.get(b.id)!);
      number(order[r]);
    }
    const now = crossings();
    if (now < best) {
      best = now;
      kept = order.map(list => [...list]);
    }
  }
  kept.forEach((list, r) => layers.set(r, list));
}

/** Room inside a subgraph's border, with space for its title. */
const PAD = { x: 28, top: 44, bottom: 26 };
/** Arrows come from above in vertical flows and need room to turn below the title. */
const PAD_TOP_VERTICAL = 66;

/**
 * Places new nodes in a diagram that already has an arrangement, without moving anything in it.
 * A new node joins the row or column of its siblings (targets of the same node), else it goes one
 * step after the node that points at it, else before the one it points at, else at the end. It takes
 * the next free spot there. Inside a subgraph it stays with the members, and the box grows to hold it.
 * A new subgraph is laid out on its own first and then placed like a single node. Edits in place.
 */
export function placeBesideRelatives(diagram: DiagramData): void {
  const { nodes, edges, subgraphs } = diagram;
  const across = diagram.direction === 'LR' || diagram.direction === 'RL';
  const back = diagram.direction === 'RL' || diagram.direction === 'BT';
  // `main` runs along the arrows, `side` across them.
  const main = across ? 'x' : 'y', side = across ? 'y' : 'x';
  const length = across ? 'width' : 'height', breadth = across ? 'height' : 'width';
  const gap = 48, clearance = 20;
  const has = (b: Box) => Number.isFinite(b.x) && Number.isFinite(b.y);
  const groups = new Map(subgraphs.map(s => [s.id, s]));

  type Item = Box & { id: string; group?: string; nodes: DiagramNode[]; subgraphs: DiagramSubgraph[] };
  type Link = { item: Item; label: number };
  const itemOf = new Map<string, Item>();
  const boxes = new BoxIndex<Item | DiagramSubgraph>();
  const members = new Map<string, Item[]>();
  const placed = new Set<Item>();

  const ancestors = (id?: string) => {
    const chain: DiagramSubgraph[] = [];
    for (let sg = id ? groups.get(id) : undefined; sg && !chain.includes(sg); sg = sg.parentId ? groups.get(sg.parentId) : undefined) chain.push(sg);
    return chain;
  };
  // A subgraph written around nodes that are already placed takes its box from them.
  const inside = new Map<string, Box[]>();
  for (const n of nodes) if (n.subgraphId && has(n)) push(inside, n.subgraphId, n);
  for (const sg of [...subgraphs].sort((a, b) => ancestors(b.id).length - ancestors(a.id).length)) {
    const held = inside.get(sg.id);
    if (!has(sg) && held) Object.assign(sg, around(held));
    if (sg.parentId && has(sg)) push(inside, sg.parentId, sg);
  }
  const fresh = new Map<string, Item>();
  for (const sg of subgraphs) {
    const top = ancestors(sg.id).filter(s => !has(s)).at(-1);
    if (!top) continue;
    if (!fresh.has(top.id)) fresh.set(top.id, { id: top.id, group: top.parentId, nodes: [], subgraphs: [], x: NaN, y: NaN, width: 0, height: 0 });
    fresh.get(top.id)!.subgraphs.push(sg);
  }
  for (const n of nodes) {
    const block = has(n) ? undefined : ancestors(n.subgraphId).map(s => fresh.get(s.id)).find(Boolean);
    if (block) block.nodes.push(n);
    itemOf.set(n.id, block ?? { id: n.id, group: n.subgraphId, nodes: [n], subgraphs: [], x: n.x, y: n.y, width: n.width, height: n.height });
  }
  for (const block of fresh.values()) {
    const ids = new Set(block.nodes.map(n => n.id));
    const own = autoLayoutDiagram({ ...diagram, nodes: block.nodes, edges: edges.filter(e => ids.has(e.source) && ids.has(e.target)),
      subgraphs: block.subgraphs.map(s => s.id === block.id ? { ...s, parentId: undefined } : s) });
    const spot = new Map<string, Box>([...own.nodes, ...own.subgraphs].map(b => [b.id, has(b) ? b : { ...b, x: 0, y: 0 }]));
    for (const b of [...block.nodes, ...block.subgraphs]) {
      const { x, y, width, height } = spot.get(b.id)!;
      Object.assign(b, { x, y, width, height });
    }
    const { width, height } = spot.get(block.id)!;
    Object.assign(block, { width, height });
  }

  const into = new Map<Item, Link[]>(), outOf = new Map<Item, Link[]>();
  for (const e of edges) {
    const a = itemOf.get(e.source), b = itemOf.get(e.target);
    if (!a || !b || a === b) continue;
    const label = (e.label?.length ?? 0) * 6.8;
    push(into, b, { item: a, label });
    push(outOf, a, { item: b, label });
  }

  const settle = (item: Item) => {
    placed.add(item);
    if (!item.subgraphs.length) boxes.add(item, item);
    if (item.group) push(members, item.group, item);
  };
  for (const sg of subgraphs) if (!fresh.has(sg.id) && has(sg)) boxes.add(sg, sg);
  const items = [...new Set([...itemOf.values(), ...fresh.values()])];
  for (const item of items) if (has(item)) settle(item);

  const queue = items.filter(item => !has(item));
  const waiting = new Set(queue);
  // Relatives first, so a chain of new nodes grows out of the arrangement one step at a time.
  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    if (!waiting.has(item) || !anchor(item)) continue;
    place(item);
    for (const { item: next } of [...into.get(item) ?? [], ...outOf.get(item) ?? []]) if (waiting.has(next)) queue.push(next);
  }
  for (const item of queue) {
    if (!waiting.has(item)) continue;
    place(item);
    // Its own relatives can now line up with it.
    for (const { item: next } of [...outOf.get(item) ?? [], ...into.get(item) ?? []]) if (waiting.has(next)) queue.push(next);
  }

  function anchor(item: Item) {
    return (into.get(item) ?? []).find(l => placed.has(l.item)) ?? (outOf.get(item) ?? []).find(l => placed.has(l.item));
  }

  /** Where the item would like to be: along the flow, and where to start looking across it. */
  function wish(item: Item): { at: number; from: number } {
    const parent = (into.get(item) ?? []).find(l => placed.has(l.item));
    const near = parent ?? anchor(item);
    const center = (b: Box) => b[main] + b[length] / 2;
    const under = (b: Box, others: Item[]) => {
      const column = others.filter(o => o[main] < b[main] + b[length] && b[main] < o[main] + o[length]);
      return { at: center(b) - item[length] / 2, from: Math.max(...column.map(o => o[side] + o[breadth])) + gap };
    };
    const peers = item.group ? members.get(item.group) ?? [] : [];
    if (parent) {
      const targets = (outOf.get(parent.item) ?? []).map(l => l.item).filter(o => placed.has(o));
      const close = targets.filter(o => o.group === item.group);
      const siblings = close.length || item.group ? close : targets;
      // With siblings in several columns, join the one closest to the parent.
      const far = (o: Item) => Math.abs(center(o) - center(parent.item));
      if (siblings.length) return under(siblings.reduce((a, b) => far(b) < far(a) ? b : a), siblings);
    }
    if (near) {
      const step = Math.max(130, near.label + 50), box = near.item;
      const at = Boolean(parent) !== back ? box[main] + box[length] + step : box[main] - item[length] - step;
      const from = box[side] + (box[breadth] - item[breadth]) / 2;
      const home = item.group ? groups.get(item.group) : undefined;
      if (!home || box.group === item.group || home.lane && at > home[main]) return { at, from: home?.lane && box.group !== item.group ? home[side] : from };
    }
    if (peers.length) return under(peers.at(-1)!, peers);
    const home = item.group ? groups.get(item.group) : undefined;
    if (home) return { at: home[main], from: home[side] };
    const all = items.filter(o => placed.has(o)), outer = subgraphs.filter(s => !fresh.has(s.id) && has(s));
    if (!all.length && !outer.length) return { at: 40, from: 40 };
    const taken = around([...all, ...outer]);
    return { at: taken[main] + (across ? PAD.x : PAD.top), from: taken[side] + taken[breadth] };
  }

  function place(item: Item) {
    const { at, from } = wish(item);
    const homes = ancestors(item.group);
    const home = homes[0];
    const inner = home && { x: home.x + PAD.x, y: home.y + PAD.top, right: home.x + home.width - PAD.x, bottom: home.y + home.height - PAD.bottom };
    const spot = (along: number, over: number): Box => ({ ...(across ? { x: along, y: over } : { x: over, y: along }), width: item.width, height: item.height });

    /** Slides across the flow to the next free spot. */
    const slide = (along: number, start: number): Box => {
      const probe = spot(inner ? Math.max(along, inner[main]) : along, inner ? Math.max(start, inner[side]) : start);
      for (let tries = 0; tries <= nodes.length + subgraphs.length; tries++) {
        let edge = -Infinity;
        boxes.find(probe, clearance, box => {
          if (!homes.includes(box as DiagramSubgraph)) edge = Math.max(edge, box[side] + box[breadth]);
          return false;
        });
        if (edge === -Infinity) break;
        probe[side] = edge + (home ? 30 : gap);
      }
      return probe;
    };
    let best = slide(at, from);
    if (home && inner) {
      const end = across ? inner.right : inner.bottom, limit = across ? inner.bottom : inner.right;
      const fits = (b: Box) => b[main] + b[length] <= end + 1 && b[side] + b[breadth] <= limit + 1;
      // Growing the box must not swallow something that is not a member.
      const grows = (b: Box) => homes.every(sg => !boxes.find(union(sg, padded(b)), 8, box =>
        !homes.includes(box as DiagramSubgraph) && !belongs(box, sg) && !overlap(sg, box)));
      const columns = [...new Set((members.get(home.id) ?? []).map(o => o[main] + o[length] / 2 - item[length] / 2))]
        .sort((a, b) => Math.abs(a - at) - Math.abs(b - at));
      const relative = anchor(item)?.item, level = relative ? relative[side] + (relative[breadth] - item[breadth]) / 2 : inner[side];
      const options = [best, ...[at, ...columns].flatMap(along => [slide(along, level), slide(along, inner[side])])];
      const last = Math.max(inner[main], ...(members.get(home.id) ?? []).map(o => o[main] + o[length] + gap * 2));
      // Free room inside, else a longer row, else a new column at the end.
      best = options.find(fits) ?? (grows(best) ? best : slide(last, inner[side]));
      if (!fits(best)) for (const sg of homes) {
        const need = union(sg, padded(best));
        sg.width = need.width;
        sg.height = need.height;
        boxes.add(sg, sg);
      }
    }
    const dx = Math.round(best.x), dy = Math.round(best.y);
    const origin = item.subgraphs.length ? { ...groups.get(item.id)! } : { x: 0, y: 0 };
    Object.assign(item, { x: dx, y: dy });
    if (item.subgraphs.length) {
      for (const b of [...item.nodes, ...item.subgraphs]) Object.assign(b, { x: b.x - origin.x + dx, y: b.y - origin.y + dy });
      for (const sg of item.subgraphs) boxes.add(sg, sg);
    } else Object.assign(item.nodes[0], { x: dx, y: dy });
    waiting.delete(item);
    settle(item);
  }

  function belongs(box: Item | DiagramSubgraph, sg: DiagramSubgraph) {
    return ancestors('nodes' in box ? box.group : box.parentId).includes(sg);
  }
}

function push<K, V>(lists: Map<K, V[]>, key: K, value: V) {
  const list = lists.get(key);
  if (list) list.push(value);
  else lists.set(key, [value]);
}

const padded = (b: Box): Box =>
  ({ x: b.x - PAD.x, y: b.y - PAD.top, width: b.width + PAD.x * 2, height: b.height + PAD.top + PAD.bottom });
const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** `a`, grown right and down to cover `b`. */
function union(a: Box, b: Box): Box {
  return { x: a.x, y: a.y, width: Math.max(a.x + a.width, b.x + b.width) - a.x, height: Math.max(a.y + a.height, b.y + b.height) - a.y };
}

function around(boxes: Box[]): Box {
  const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
  const right = Math.max(...boxes.map(b => b.x + b.width)), bottom = Math.max(...boxes.map(b => b.y + b.height));
  return { x: x - PAD.x, y: y - PAD.top, width: Math.max(180, right - x + PAD.x * 2), height: Math.max(120, bottom - y + PAD.top + PAD.bottom) };
}
