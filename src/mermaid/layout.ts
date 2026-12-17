import { layoutSequence } from './sequence';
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

  // Longest-path layering with cycle protection
  const rank = new Map<string, number>();
  const visited = new Set<string>();
  const inStack = new Set<string>();

  // Order roots first (nodes with 0 incoming edges)
  const roots = nodes.filter((n) => (incoming.get(n.id)?.length ?? 0) === 0);
  const queue: string[] = roots.length > 0 ? roots.map((r) => r.id) : [nodes[0].id];

  for (const r of queue) {
    rank.set(r, 0);
  }

  const dfs = (id: string, depth: number) => {
    if (inStack.has(id)) return;
    const prev = rank.get(id) ?? -1;
    if (depth <= prev && visited.has(id)) return;
    rank.set(id, Math.max(prev, depth));
    visited.add(id);
    inStack.add(id);
    for (const next of outgoing.get(id) ?? []) {
      dfs(next, depth + 1);
    }
    inStack.delete(id);
  };

  for (const r of queue) dfs(r, 0);
  for (const n of nodes) {
    if (!visited.has(n.id)) dfs(n.id, 0);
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

  // Sort nodes within each layer to cluster same-subgraph nodes and reduce crossings
  for (let r = 0; r <= maxRank; r++) {
    const list = layers.get(r) ?? [];
    list.sort((a, b) => {
      const sgA = a.subgraphId ?? '';
      const sgB = b.subgraphId ?? '';
      if (sgA !== sgB) return sgA.localeCompare(sgB);
      // Barycenter heuristic using previous layer
      const predsA = incoming.get(a.id) ?? [];
      const predsB = incoming.get(b.id) ?? [];
      const avgA =
        predsA.length > 0
          ? predsA.reduce((acc, pid) => acc + (nodeMap.get(pid)?.y ?? 0), 0) / predsA.length
          : 0;
      const avgB =
        predsB.length > 0
          ? predsB.reduce((acc, pid) => acc + (nodeMap.get(pid)?.y ?? 0), 0) / predsB.length
          : 0;
      return avgA - avgB;
    });
  }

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
    primaryCursor += primarySize + layerGap;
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
    const padX = 28;
    const padTop = 44;
    const padBottom = 26;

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

      sg.x = Math.round(minX - padX);
      sg.y = Math.round(minY - padTop);
      sg.width = Math.max(180, Math.round(maxX - minX + padX * 2));
      sg.height = Math.max(120, Math.round(maxY - minY + padTop + padBottom));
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

  return {
    ...diagram,
    nodes,
    subgraphs,
  };
}
