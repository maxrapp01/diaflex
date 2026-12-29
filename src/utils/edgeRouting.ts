import { getShapePortOffset, type PortName } from '../components/ShapeSvg';
import type { DiagramEdge, DiagramNode, DiagramSubgraph, FlowDirection } from '../types/model';

/**
 * How an arrow finds its way:
 * 1. It uses the sides that face each other along the flow (left/right in LR and RL, top/bottom in
 *    TD and BT). Parallel arrows prefer the wider gap so they have room to turn.
 * 2. If that curve is blocked, try one rounded turn into the target's side before routing through
 *    the open channels between columns.
 * 3. A group is an obstacle too, unless one end of the arrow is inside it. When the way around is
 *    closed or far too long, the arrow goes through.
 *    A run that ends beside its target turns into that side.
 * 4. Arrows sharing a side spread along it in the order they fan out, so siblings do not cross.
 * 5. A label takes the clear spot nearest the middle of its own arrow.
 */

type Point = { x: number; y: number };
export type Box = { x: number; y: number; width: number; height: number };

export interface EdgePath {
  d: string;
  midX: number;
  midY: number;
  tightSpan?: number;
}

export type RoutedEdge = EdgePath & { p1: Point; p2: Point; sp: PortName; tp: PortName };

export interface FlowContext {
  direction?: FlowDirection;
  subgraphs?: DiagramSubgraph[];
  /** The last result, while something is being dragged: only arrows near the change are routed again. */
  previous?: ReadonlyMap<string, EdgePath>;
}

/** Room kept between an arrow and the nodes it passes, and between arrows running side by side. */
const CLEAR = 6;
const LANE = 8;
const LANE_GAP = 9;
const LABEL_GAP = 24;
/** A way around a group may be this many times as long as the way through it, plus a fixed allowance. */
const DETOUR = 3;
const DETOUR_ROOM = 240;

export function getPortPoint(node: DiagramNode, port: PortName, slide = 0): Point {
  const offset = getShapePortOffset(node.shape, node.width, node.height, port, slide);
  return { x: node.x + offset.x, y: node.y + offset.y };
}

/** Buckets boxes by area, so a lookup only visits what is nearby. */
export class BoxIndex<T> {
  private cells = new Map<number, { box: Box; item: T }[]>();

  constructor(private size = 160) {}

  add(box: Box, item: T) {
    const s = this.size, entry = { box, item };
    const right = Math.floor((box.x + box.width) / s), bottom = Math.floor((box.y + box.height) / s);
    for (let cx = Math.floor(box.x / s); cx <= right; cx++) {
      for (let cy = Math.floor(box.y / s); cy <= bottom; cy++) {
        const cell = this.cells.get(cx * 1e6 + cy);
        if (cell) cell.push(entry);
        else this.cells.set(cx * 1e6 + cy, [entry]);
      }
    }
  }

  /** First box closer than `pad` that `accept` agrees to. */
  find(area: Box, pad: number, accept: (item: T, box: Box) => boolean): T | undefined {
    const s = this.size;
    const x0 = area.x - pad, y0 = area.y - pad, x1 = area.x + area.width + pad, y1 = area.y + area.height + pad;
    const right = Math.floor(x1 / s), bottom = Math.floor(y1 / s);
    for (let cx = Math.floor(x0 / s); cx <= right; cx++) {
      for (let cy = Math.floor(y0 / s); cy <= bottom; cy++) {
        const cell = this.cells.get(cx * 1e6 + cy);
        if (!cell) continue;
        for (const { box, item } of cell) {
          if (x0 < box.x + box.width && box.x < x1 && y0 < box.y + box.height && box.y < y1 && accept(item, box)) return item;
        }
      }
    }
    return undefined;
  }

  all(area: Box): Set<T> {
    const found = new Set<T>();
    this.find(area, 0, item => { found.add(item); return false; });
    return found;
  }
}

const between = (a: Point, b: Point): Box =>
  ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });
const grow = (b: Box, pad: number): Box =>
  ({ x: b.x - pad, y: b.y - pad, width: b.width + pad * 2, height: b.height + pad * 2 });
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const holds = (outer: Box, b: Box) =>
  b.x >= outer.x && b.y >= outer.y && b.x + b.width <= outer.x + outer.width && b.y + b.height <= outer.y + outer.height;

function segmentHits(a: Point, b: Point, box: Box, pad: number) {
  let from = 0, to = 1;
  const enter = (start: number, delta: number, low: number, high: number) => {
    if (delta === 0) return start > low && start < high;
    const t1 = (low - start) / delta, t2 = (high - start) / delta;
    from = Math.max(from, Math.min(t1, t2));
    to = Math.min(to, Math.max(t1, t2));
    return from < to;
  };
  return enter(a.x, b.x - a.x, box.x - pad, box.x + box.width + pad) &&
    enter(a.y, b.y - a.y, box.y - pad, box.y + box.height + pad);
}

export function subgraphTitleBox(sg: DiagramSubgraph): Box {
  return { x: sg.x + 10, y: sg.y + 8, width: Math.min(sg.width - 20, Math.max(64, sg.title.length * 7 + 18)), height: 22 };
}

/** One end of an arrow. `ahead` and `aside` say where it goes first, along and across its side's outward direction. */
interface Contact {
  node: DiagramNode;
  port: PortName;
  ahead: number;
  aside: number;
  slide: number;
  /** Signed position among automatic edges joining the same two nodes. */
  parallel?: number;
  crowded?: boolean;
}

/** A flat run past obstacles, in flow coordinates. */
interface Lane {
  from: number;
  to: number;
  at: number;
  /** No room to turn before (or after) this run, so it follows that end of the arrow. */
  held?: 'start' | 'end';
}

interface Route {
  edge: DiagramEdge;
  start: Contact;
  end: Contact;
  lanes: Lane[];
  /** Runs from one facing side to the other, so it can be routed in flow coordinates. */
  facing: boolean;
  /** Unchanged since the previous result, which it reuses. */
  kept?: Route;
  points: Point[];
  path?: RoutedEdge;
  label?: Box;
}

/** What a result was made from, so the next one can tell what changed. */
interface Memory {
  nodes: Map<string, DiagramNode>;
  subgraphs: DiagramSubgraph[];
  along?: boolean;
  routes: Map<string, Route>;
}
const memories = new WeakMap<ReadonlyMap<string, EdgePath>, Memory>();

type Obstacle = { box: Box; node?: DiagramNode; group?: string };

const horizontalPort = (port: PortName) => port === 'e' || port === 'w';
const OPPOSITE: Record<PortName, PortName> = { e: 'w', w: 'e', n: 's', s: 'n' };

/** Turns the page so that a route always runs forward along `u` and drifts across along `v`. */
function flowFrame(port: PortName) {
  const sign = port === 'e' || port === 's' ? 1 : -1;
  const across = horizontalPort(port);
  return {
    enter: (p: Point) => across ? { u: p.x * sign, v: p.y } : { u: p.y * sign, v: p.x },
    leave: (u: number, v: number): Point => across ? { x: u * sign, y: v } : { x: v, y: u * sign },
    span(b: Box) {
      const [u, length, v, breadth] = across ? [b.x, b.width, b.y, b.height] : [b.y, b.height, b.x, b.width];
      return { u0: sign > 0 ? u : -u - length, u1: sign > 0 ? u + length : -u, v0: v, v1: v + breadth };
    },
    area(u0: number, u1: number, v0: number, v1: number): Box {
      const u = sign > 0 ? u0 : -u1;
      return across ? { x: u, y: v0, width: u1 - u0, height: v1 - v0 } : { x: v0, y: u, width: v1 - v0, height: u1 - u0 };
    },
  };
}

/** Place all arrows together, regardless of which way each one points. */
export function routeEdges(nodes: DiagramNode[], edges: DiagramEdge[], flow: FlowContext = {}) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const obstacles = new BoxIndex<Obstacle>();
  for (const node of nodes) obstacles.add(node, { box: node, node });
  const groups = flow.subgraphs ?? [];
  for (const sg of groups) obstacles.add(sg, { box: sg, group: sg.id });
  const homes = groupHomes(nodes, groups);
  /** Whether an arrow has to keep off something. `around` false lets it through groups. */
  const inWay = ({ node, group }: Obstacle, { start, end }: Route, around: boolean) => group === undefined
    ? node !== start.node && node !== end.node
    : around && !homes.get(start.node.id)?.has(group) && !homes.get(end.node.id)?.has(group);
  const along = flow.direction ? (flow.direction === 'LR' || flow.direction === 'RL') : mainAxis(byId, edges);

  const sides = new Map<string, Contact[]>();
  const routes: Route[] = [];
  const memory = flow.previous && memories.get(flow.previous);
  const changed = memory && memory.along === along ? changes(memory, byId, groups) : undefined;

  function connect(route: Route, sp: PortName, tp: PortName) {
    const ends = route.start === route.end ? [[route.start, sp]] as const : [[route.start, sp], [route.end, tp]] as const;
    for (const [contact, port] of ends) {
      const old = sides.get(contact.node.id + ':' + contact.port);
      if (old?.includes(contact)) old.splice(old.indexOf(contact), 1);
      contact.port = port;
      const key = contact.node.id + ':' + port;
      const side = sides.get(key);
      if (side) side.push(contact);
      else sides.set(key, [contact]);
    }
    route.facing = tp === OPPOSITE[sp];
    aim(route);
  }

  // Count both directions together. Stable edge order gives each curve the same
  // position across the gap at both ends, even when it runs backwards.
  const pairs = new Map<string, { count: number; next: number }>();
  const pairKey = ({ source: a, target: b }: DiagramEdge) => a < b ? a + '\0' + b : b + '\0' + a;
  for (const edge of edges) {
    if (edge.source === edge.target || edge.sourcePort || edge.targetPort) continue;
    const key = pairKey(edge), group = pairs.get(key);
    if (group) group.count++;
    else pairs.set(key, { count: 1, next: 0 });
  }

  for (const edge of edges) {
    const src = byId.get(edge.source);
    const tgt = byId.get(edge.target);
    if (!src || !tgt) continue;
    const contact = (node: DiagramNode): Contact => ({ node, port: 'n', ahead: 0, aside: 0, slide: 0 });
    const start = contact(src);
    const route: Route = { edge, start, end: src === tgt ? start : contact(tgt), lanes: [], facing: false, points: [] };
    const pair = edge.sourcePort || edge.targetPort ? undefined : pairs.get(pairKey(edge));
    if (pair && pair.count > 1) {
      start.parallel = route.end.parallel = pair.next++ - (pair.count - 1) / 2;
    }
    const last = changed && memory?.routes.get(edge.id);
    if (last && last.edge === edge && last.start.parallel === start.parallel &&
        last.start.node === src && last.end.node === tgt && !changed.some(box => passes(last.points, box))) {
      route.kept = last;
      route.lanes = last.lanes;
    }
    if (src === tgt) {
      // A loop stays off the flow sides, on whichever free side is open.
      const [first, second]: PortName[] = along === false ? ['e', 'w'] : ['n', 's'];
      const room = (port: PortName) => !obstacles.find(loopBox(src, port, edge.label), 4, o => !o.group && o.node !== src);
      const port = route.kept?.start.port ?? (room(first) || !room(second) ? first : second);
      const box = loopBox(src, port, edge.label);
      obstacles.add(box, { box, node: src });
      connect(route, port, port);
    } else {
      const axis = start.parallel === undefined ? along : gapAlong(src, tgt, true) >= gapAlong(src, tgt, false);
      const [sp, tp] = route.kept ? [route.kept.start.port, route.kept.end.port] : facingSides(src, tgt, axis);
      connect(route, edge.sourcePort ?? sp, edge.targetPort ?? tp);
    }
    routes.push(route);
  }
  for (const side of sides.values()) spread(side);
  for (const route of routes) {
    // A neighbour on the same side may have pushed it along.
    if (route.kept && (route.kept.start.slide !== route.start.slide || route.kept.end.slide !== route.end.slide)) route.kept = undefined;
  }

  // Short arrows choose first and keep closest to the nodes they pass; longer ones nest outside them.
  const reach = (r: Route) => Math.abs(r.start.node.x - r.end.node.x) + Math.abs(r.start.node.y - r.end.node.y);
  const ordered = routes.map(route => ({ route, reach: reach(route) }))
    .sort((a, b) => a.reach - b.reach || (a.route.edge.id < b.route.edge.id ? -1 : 1)).map(o => o.route);
  // Flat stretches already in use, sideways and upright, so arrows run beside each other and never merge.
  const taken = { sideways: new BoxIndex<Route>(), upright: new BoxIndex<Route>() };
  const sidesOf = ({ start, end }: Route) => [sides.get(start.node.id + ':' + start.port)!, sides.get(end.node.id + ':' + end.port)!];
  for (const route of ordered) if (route.kept) claim(route);
  let unchecked = ordered.filter(route => !route.kept && !route.lanes.length && route.facing && route.start !== route.end);
  // Spreading a side again moves the arrows on it, so those get a second look.
  for (let pass = 0; pass < 2 && unchecked.length; pass++) {
    const moved = new Set<Contact[]>();
    for (const route of unchecked.filter(route => !clear(route))) {
      const before = sidesOf(route);
      if (goAround(route)) for (const side of [...before, ...sidesOf(route)]) moved.add(side);
    }
    for (const side of moved) spread(side);
    unchecked = unchecked.filter(route => route.facing && !route.lanes.length && sidesOf(route).some(side => moved.has(side)));
  }

  /** Around boxes and groups if that is not much longer, else around the boxes alone. */
  function goAround(route: Route) {
    const { start, end } = route;
    const ports = [start.port, end.port] as const;
    if (detour(route, true)) {
      const direct = Math.hypot(start.node.x - end.node.x, start.node.y - end.node.y);
      if (!groups.length || lengthOf(trace(pieces(route))) <= direct * DETOUR + DETOUR_ROOM) {
        claim(route);
        return true;
      }
      route.lanes = [];
      connect(route, ...ports);
    }
    if (groups.length && clear(route, undefined, false)) return false;
    if (!detour(route, false)) return false;
    claim(route);
    return true;
  }

  function clear(route: Route, points = trace(pieces(route)), around = true) {
    for (let i = 1; i < points.length; i++) if (blocker(points[i - 1], points[i], route, around)) return false;
    for (let i = 1; i < points.length; i++) {
      const area = between(points[i - 1], points[i]);
      if (area.height < area.width / 6) taken.sideways.add(area, route);
      else if (area.width < area.height / 6) taken.upright.add(area, route);
    }
    return true;
  }

  function claim(route: Route) {
    const frame = flowFrame(route.start.port), used = taken[horizontalPort(route.start.port) ? 'sideways' : 'upright'];
    for (const lane of route.lanes) used.add(frame.area(lane.from, lane.to, lane.at, lane.at), route);
  }

  function blocker(a: Point, b: Point, route: Route, around: boolean) {
    return obstacles.find(between(a, b), CLEAR, (o, box) =>
      inWay(o, route, around) && segmentHits(a, b, box, o.node ? CLEAR : 1));
  }

  function detour(route: Route, around: boolean) {
    const { start, end } = route;
    const sp = start.port, tp = end.port;
    const other = facingSides(start.node, end.node, !horizontalPort(sp));
    const turns = !route.edge.sourcePort && !route.edge.targetPort && other[0] !== sp;
    // Avoid squeezing a long sideways run into the last gap above a node. Only take a
    // free side so a second spread cannot shift the bend into an obstacle.
    if (turns && gapAlong(start.node, end.node, horizontalPort(sp)) >= 24 &&
        gapAlong(start.node, end.node, !horizontalPort(sp)) >= 24 &&
        sidesOf(route)[0].length === 1 && !sides.get(end.node.id + ':' + other[1])?.length) {
      const turn = elbow(getPortPoint(start.node, sp), getPortPoint(end.node, other[1]), sp);
      if (clear(route, trace(turn), around)) {
        connect(route, sp, other[1]);
        return true;
      }
    }
    // Prefer the flow sides and squeeze the last turn only as a fallback.
    for (const room of [14, 2]) {
      for (const [from, to] of turns ? [[sp, tp], other] : [[sp, tp]]) {
        const lanes = findLanes(getPortPoint(start.node, from, from === sp ? start.slide : 0),
          getPortPoint(end.node, to, to === tp ? end.slide : 0), from, route, room, around);
        if (!lanes) continue;
        route.lanes = lanes;
        if (from !== sp) connect(route, from, to);
        else aim(route);
        turnIn(route, around);
        return true;
      }
    }
    return false;
  }

  /** An arrow running up beside its target enters that side, rather than bending into a narrow gap before it. */
  function turnIn(route: Route, around: boolean) {
    const { start, end, edge, lanes } = route, last = lanes.at(-1)!, sp = start.port, tp = end.port;
    if (edge.targetPort || last.held) return;
    const frame = flowFrame(sp), side = frame.span(end.node);
    const before = last.at < side.v0;
    const beside = before ? side.v0 - last.at : last.at - side.v1;
    if (beside <= 0 || side.u0 - last.to > 40) return;
    const port: PortName = horizontalPort(sp) ? (before ? 'n' : 's') : (before ? 'w' : 'e');
    if (sides.get(end.node.id + ':' + port)?.length) return;
    const used = taken[horizontalPort(sp) ? 'sideways' : 'upright'];
    connect(route, sp, port);
    // Room for the bend and a straight arrowhead.
    for (const room of [28, 22, beside]) {
      const at = before ? side.v0 - room : side.v1 + room;
      const to = (side.u0 + side.u1) / 2;
      if (room < 16 || used.find(frame.area(last.from, to, at, at), LANE_GAP, () => true)) continue;
      // Runs that lined up with the last one move along, so the arrow stays straight.
      const from = lanes.findLastIndex(lane => lane.at !== last.at || lane.held) + 1;
      route.lanes = lanes.map((lane, i) => i < from ? lane : { ...lane, at, to: lane === last ? to : lane.to });
      if (clear(route, undefined, around)) return aim(route);
    }
    route.lanes = lanes;
    connect(route, sp, tp);
  }

  /** Cheapest way through the columns of obstacles between two points, as one lane per column. */
  function findLanes(p1: Point, p2: Point, port: PortName, route: Route, turnRoom: number, around: boolean): Lane[] | undefined {
    const frame = flowFrame(port), used = taken[horizontalPort(port) ? 'sideways' : 'upright'];
    const a = frame.enter(p1), b = frame.enter(p2);
    const length = b.u - a.u;
    if (length < 8) return undefined;
    for (let room = 120; room < 8000; room *= 3) {
      const low = Math.min(a.v, b.v) - room, high = Math.max(a.v, b.v) + room;
      const found = [...obstacles.all(frame.area(a.u, b.u, low, high))]
        .filter(o => inWay(o, route, around))
        .map(o => {
          const s = frame.span(o.box);
          // Leave the turn as much of a tight channel as possible.
          const pad = 8;
          return { from: s.u0 - pad, to: s.u1 + pad, v0: s.v0, v1: s.v1 };
        })
        .sort((x, y) => x.from - y.from);
      const columns: { from: number; to: number; boxes: typeof found }[] = [];
      for (const box of found) {
        const last = columns.at(-1);
        // A channel too thin to turn in is part of the column.
        if (last && box.from < last.to + 6) {
          last.to = Math.max(last.to, box.to);
          last.boxes.push(box);
        } else columns.push({ from: box.from, to: box.to, boxes: [box] });
      }
      const lanes = cheapest(columns.map(column => {
        const stuckStart = column.from < a.u + 2, stuckEnd = column.to > b.u - turnRoom;
        const gaps = openings(column.boxes, low, high);
        const fits = (v: number) => gaps.some(g => v >= g.from && v <= g.to);
        let options = [a.v, b.v].filter(fits);
        if (stuckStart || stuckEnd) options = options.filter(v => (!stuckStart || v === a.v) && (!stuckEnd || v === b.v));
        else {
          const middle = (a.v + b.v) / 2;
          const edges = gaps.flatMap(g => [Math.min(g.middle, g.from + 6), Math.max(g.middle, g.to - 6)]).filter(v => v > low && v < high);
          options.push(...edges.sort((x, y) => Math.abs(x - middle) - Math.abs(y - middle)).slice(0, 14));
        }
        const from = Math.max(a.u, column.from), to = Math.min(b.u, column.to);
        return { from, to, held: stuckStart ? 'start' as const : stuckEnd ? 'end' as const : undefined, gaps, options };
      }), a.v, b.v);
      if (!lanes) continue;
      let previous: number | undefined;
      return lanes.map(({ from, to, at, gap, held }) => {
        // Run beside arrows already in this opening, never on top of them, with room for a label if possible.
        const busy: { v0: number; v1: number }[] = [];
        const free = (v: number, apart: number) => v >= gap.from && v <= gap.to && !busy.some(b => v > b.v0 - apart && v < b.v1 + apart);
        const pick = () => {
          const area = frame.area(from, to, Math.max(gap.from, at - 130), Math.min(gap.to, at + 130));
          used.find(area, LABEL_GAP, (_, box) => { busy.push(frame.span(box)); return false; });
          if (previous !== undefined && Math.abs(previous - at) < 40 && free(previous, LANE_GAP)) return previous;
          for (const apart of route.edge.label ? [LABEL_GAP, LANE_GAP] : [LANE_GAP]) for (let i = 0; i < 40; i++) {
            const v = at + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 5;
            if (free(v, apart)) return v;
          }
          return at;
        };
        return { from, to, at: previous = held ? at : pick(), held };
      });
    }
    return undefined;
  }

  const lines = new BoxIndex<{ a: Point; b: Point; route: Route }>(48);
  const labels = new BoxIndex<Route>();
  const trail = (route: Route) => {
    for (let i = 1; i < route.points.length; i++) {
      const a = route.points[i - 1], b = route.points[i];
      lines.add(between(a, b), { a, b, route });
    }
  };
  // During a drag, labels also keep off the reused arrows that share a side with one drawn again.
  const active = new Set(routes.filter(route => !route.kept).flatMap(sidesOf));
  for (const route of routes) {
    if (route.kept) {
      Object.assign(route, { points: route.kept.points, path: route.kept.path, label: route.kept.label, kept: undefined });
      if (route.label) labels.add(route.label, route);
      if (sidesOf(route).some(side => active.has(side))) trail(route);
      continue;
    }
    const parts = pieces(route);
    route.points = trace(parts);
    const d = parts.map((p, i) => (i ? '' : `M ${p[0].x} ${p[0].y} `) + (p.length === 2
      ? `L ${p[1].x} ${p[1].y}` : `C ${p[1].x} ${p[1].y}, ${p[2].x} ${p[2].y}, ${p[3].x} ${p[3].y}`)).join(' ');
    trail(route);
    route.path = { p1: route.points[0], p2: route.points.at(-1)!, sp: route.start.port, tp: route.end.port, d, midX: 0, midY: 0 };
  }
  // Group titles reserve space for text only. They must not move ports or bend arrows.
  for (const sg of groups) {
    const box = subgraphTitleBox(sg);
    obstacles.add(box, { box });
  }
  // Labels wait until every arrow is drawn, so they can keep off the others.
  for (const route of ordered) if (!route.label && !(route.path!.midX || route.path!.midY)) {
    const { x, y, tightSpan } = labelSpot(route);
    route.path = { ...route.path!, midX: x, midY: y, tightSpan };
  }
  const paths = new Map(routes.map(route => [route.edge.id, route.path!]));
  memories.set(paths, { nodes: byId, subgraphs: groups, along, routes: new Map(routes.map(route => [route.edge.id, route])) });
  return paths;

  function labelSpot(route: Route) {
    const { points } = route;
    const p1 = points[0], p2 = points.at(-1)!;
    const dx = Math.abs(p2.x - p1.x), dist = Math.hypot(dx, p2.y - p1.y);
    const tight = dx > Math.abs(p2.y - p1.y) && dist < 116 ? dist : undefined;
    const at = pointsAlong(points);
    const text = route.edge.label?.trim();
    if (!text) return { ...at(0.5), tightSpan: tight };

    let best = { ...at(0.5), tightSpan: tight, cost: Infinity };
    // Wrap a label only where its own gap is too narrow for one line.
    for (const tightSpan of tight || dx > 200 ? [tight] : [undefined, Math.max(58, dx)]) {
      const size = labelSize(text, tightSpan);
      for (const t of [0.5, 0.42, 0.58, 0.34, 0.66, 0.27, 0.73, 0.2, 0.8, 0.14, 0.86, 0.91]) {
        const { x, y } = at(t);
        const box = { x: x - size.width / 2, y: y - size.height / 2, ...size };
        let cost = Math.abs(t - 0.5) + (tightSpan === tight ? 0 : 0.5);
        if (obstacles.find(box, 2, o => !o.group)) cost += 100;
        if (labels.find(box, 2, () => true)) cost += 100;
        if (groups.some(sg => overlaps(box, sg) && !holds(sg, box))) cost += 0.5;
        // Leave the arrowhead in sight.
        if (overlaps(grow(box, 10), { ...p2, width: 0, height: 0 })) cost += 20;
        if (cost >= best.cost) continue;
        const crossed = new Set<Route>();
        lines.find(box, 0, line => {
          if (line.route !== route && segmentHits(line.a, line.b, box, 1)) crossed.add(line.route);
          return cost + crossed.size * 5 >= best.cost || crossed.size > 9;
        });
        cost += crossed.size * 5;
        if (cost < best.cost) best = { x, y, tightSpan, cost };
        if (cost < 0.5) break;
      }
      if (best.cost < 100) break;
    }
    if (best.cost >= 1) best = { ...best, ...partedSpot(route, at, labelSize(text, best.tightSpan)) };
    const size = labelSize(text, best.tightSpan);
    route.label = { x: best.x - size.width / 2, y: best.y - size.height / 2, ...size };
    labels.add(route.label, route);
    return best;
  }

  /** Where a label touches no arrow but its own: along it first, then with the arrow nearer one end of the label. */
  function partedSpot(route: Route, at: (t: number) => Point, size: { width: number; height: number }): Point | undefined {
    const tip = route.points.at(-1)!, out = portDirection(route.end.port);
    const head = grow(between(tip, { x: tip.x + out.x * 12, y: tip.y + out.y * 12 }), 4);
    const steps = Array.from({ length: 30 }, (_, i) => at(0.5 + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 0.03));
    for (const shift of [0, 0.2, -0.2, 0.36, -0.36, 0.44, -0.44]) {
      const spot = steps.find(p => {
        const box = { x: p.x + (shift - 0.5) * size.width, y: p.y - size.height / 2, ...size };
        return !overlaps(head, box) && !obstacles.find(box, 2, o => !o.group) && !labels.find(box, 2, () => true) &&
          !lines.find(box, 2, line => line.route !== route && segmentHits(line.a, line.b, box, 2));
      });
      if (spot) return { x: spot.x + shift * size.width, y: spot.y };
    }
    return undefined;
  }
}

/** Every group each node is in, from its own to the outermost. */
function groupHomes(nodes: DiagramNode[], groups: DiagramSubgraph[]) {
  const parents = new Map(groups.map(sg => [sg.id, sg.parentId]));
  const homes = new Map<string, Set<string>>();
  for (const { id, subgraphId } of nodes) {
    const home = new Set<string>();
    for (let at = subgraphId; at && !home.has(at); at = parents.get(at)) home.add(at);
    homes.set(id, home);
  }
  return homes;
}

const lengthOf = (points: Point[]) => points.reduce((sum, p, i) => i ? sum + Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) : 0, 0);

/** Every place something left or arrived, or nothing when so much moved that starting over is quicker. */
function changes(memory: Memory, nodes: Map<string, DiagramNode>, subgraphs: DiagramSubgraph[]): Box[] | undefined {
  const boxes: Box[] = [];
  for (const [id, node] of nodes) if (memory.nodes.get(id) !== node) boxes.push(node);
  for (const [id, node] of memory.nodes) if (nodes.get(id) !== node) boxes.push(node);
  if (subgraphs !== memory.subgraphs) {
    const now = new Set(subgraphs), before = new Set(memory.subgraphs);
    for (const sg of subgraphs) if (!before.has(sg)) boxes.push(sg);
    for (const sg of memory.subgraphs) if (!now.has(sg)) boxes.push(sg);
  }
  return boxes.length < 80 ? boxes : undefined;
}

function passes(points: Point[], box: Box) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], pad = 2 * LANE;
    if (Math.max(a.x, b.x) < box.x - pad || Math.min(a.x, b.x) > box.x + box.width + pad) continue;
    if (segmentHits(a, b, box, pad)) return true;
  }
  return false;
}

function mainAxis(byId: Map<string, DiagramNode>, edges: DiagramEdge[]): boolean | undefined {
  let votes = 0;
  for (const { source, target } of edges) {
    const a = byId.get(source), b = byId.get(target);
    if (a && b) votes += Number(gapAlong(a, b, true) > 0) - Number(gapAlong(a, b, false) > 0);
  }
  return votes ? votes > 0 : undefined;
}

/** Clear distance between two boxes along one axis, negative when they overlap on it. */
function gapAlong(a: Box, b: Box, horizontal: boolean) {
  return horizontal ? Math.max(b.x - a.x - a.width, a.x - b.x - b.width) : Math.max(b.y - a.y - a.height, a.y - b.y - b.height);
}

function facingSides(src: Box, tgt: Box, along?: boolean): [PortName, PortName] {
  const dx = tgt.x + tgt.width / 2 - (src.x + src.width / 2);
  const dy = tgt.y + tgt.height / 2 - (src.y + src.height / 2);
  let across: boolean;
  if (along === undefined) {
    // No flow to follow: box proportions decide.
    const aspect = (src.width + tgt.width) / (src.height + tgt.height);
    across = Math.abs(dx) >= Math.abs(dy) * Math.max(0.5, Math.min(2, aspect));
  } else {
    // An arrow needs some room to turn, unless the other pair of sides has even less.
    const main = gapAlong(src, tgt, along), other = gapAlong(src, tgt, !along);
    across = main >= 24 || main >= other ? along : !along;
  }
  return across ? (dx >= 0 ? ['e', 'w'] : ['w', 'e']) : (dy >= 0 ? ['s', 'n'] : ['n', 's']);
}

/** Records where each end of a route heads first, which decides its place on its side. */
function aim({ start, end, lanes, facing }: Route) {
  if (start === end) {
    start.aside = Infinity;
    return;
  }
  const frame = flowFrame(start.port);
  const a = frame.span(start.node), b = frame.span(end.node);
  const va = (a.v0 + a.v1) / 2, vb = (b.v0 + b.v1) / 2;
  const first = lanes.find(l => l.held !== 'start'), last = lanes.findLast(l => l.held !== 'end');
  start.ahead = (first ? first.from : b.u0) - a.u1;
  start.aside = (first ? first.at : vb) - va;
  end.ahead = b.u0 - (last ? last.to : a.u1);
  end.aside = (last ? last.at : va) - vb;
  if (!facing) {
    const back = flowFrame(end.port), from = back.span(start.node), to = back.span(end.node);
    end.ahead = Math.abs(from.u0 - to.u0);
    end.aside = (from.v0 + from.v1 - to.v0 - to.v1) / 2;
  }
}

/** Orders a side by where its arrows are when the nearer one arrives, then spaces them evenly. */
function spread(contacts: Contact[]) {
  const drift = (c: Contact, ahead: number) => {
    const t = c.ahead > 0 ? Math.min(1, Math.max(0, ahead / c.ahead)) : 1;
    return c.aside * t * t * (3 - 2 * t);
  };
  // Stable sort keeps parallel arrows in the same order at both ends.
  contacts.sort((a, b) => {
    if (a.aside === b.aside) return 0;
    const ahead = Math.min(a.ahead, b.ahead);
    return drift(a, ahead) - drift(b, ahead);
  });
  const last = contacts.length - 1;
  const aligned = contacts.filter(c => Math.abs(c.aside) < 0.5);
  const center = aligned.length === 1 ? contacts.indexOf(aligned[0]) : last / 2;
  // A pair alone takes the middle half. A busy side can use more of its length.
  const extent = contacts.some(c => c.parallel !== undefined) ? (last === 1 && center === 0.5 ? 1 : 0.78) : 0.6;
  contacts.forEach((c, i) => {
    const count = i < center ? center : last - center;
    const step = extent / Math.max(1, count);
    c.slide = step * (i - center);
    if (c.parallel !== undefined) {
      const length = horizontalPort(c.port) ? c.node.height : c.node.width;
      c.crowded = step * length / 2 < LABEL_GAP;
    }
  });
}

/** Free intervals between the boxes of one column. */
function openings(boxes: { v0: number; v1: number }[], low: number, high: number) {
  const gaps: Column['gaps'] = [];
  let edge = -Infinity;
  for (const { v0, v1 } of [...boxes, { v0: Infinity, v1: Infinity }].sort((a, b) => a.v0 - b.v0)) {
    if (v0 - edge >= 12) {
      const pad = Math.min(LANE, (v0 - edge) / 2);
      const from = Math.max(low, edge + pad), to = Math.min(high, v0 - pad);
      if (from <= to) gaps.push({ from, to, middle: (from + to) / 2 });
    }
    edge = Math.max(edge, v1);
  }
  return gaps;
}

interface Column {
  from: number;
  to: number;
  held?: 'start' | 'end';
  gaps: { from: number; to: number; middle: number }[];
  options: number[];
}

/** One lane per column with the least sideways travel, or nothing when a column is closed. */
function cheapest(columns: Column[], start: number, end: number) {
  let states = [{ at: start, cost: 0 }];
  const steps: { at: number; cost: number; from: number }[][] = [];
  for (const { options } of columns) {
    if (!options.length) return undefined;
    const next = options.map(at => {
      let best = { at, cost: Infinity, from: 0 };
      states.forEach((s, from) => {
        const cost = s.cost + step(s.at, at);
        if (cost < best.cost) best = { at, cost, from };
      });
      return best;
    });
    steps.push(next);
    states = next;
  }
  let pick = 0;
  states.forEach((s, i) => { if (s.cost + step(s.at, end) < states[pick].cost + step(states[pick].at, end)) pick = i; });
  const chosen: number[] = [];
  for (let i = steps.length - 1; i >= 0; i--) {
    chosen.unshift(steps[i][pick].at);
    pick = steps[i][pick].from;
  }
  return columns.map((c, i) => ({ ...c, at: chosen[i], gap: c.gaps.find(g => chosen[i] >= g.from && chosen[i] <= g.to)! }));
}

const step = (from: number, to: number) => Math.abs(from - to) + (from === to ? 0 : 24);

function portDirection(port: PortName): Point {
  if (port === 'e') return { x: 1, y: 0 };
  if (port === 'w') return { x: -1, y: 0 };
  if (port === 's') return { x: 0, y: 1 };
  return { x: 0, y: -1 };
}

function loopBox(node: Box, port: PortName, label?: string): Box {
  const frame = flowFrame(port), { u1, v0, v1 } = frame.span(node);
  const center = (v0 + v1) / 2, half = label ? 66 : 20;
  return frame.area(u1, u1 + (label ? 64 : 34), center - half, center + half);
}

/** Loops and label pills can extend beyond the outermost nodes. */
export function edgeBoxes(paths: ReadonlyMap<string, EdgePath>): Box[] {
  const boxes: Box[] = [];
  for (const { start, end, edge, label } of memories.get(paths)?.routes.values() ?? []) {
    if (start === end) boxes.push(loopBox(start.node, start.port, edge.label));
    if (label) boxes.push(label);
  }
  return boxes;
}

/** Straight legs with one rounded corner, leaving the arrowhead on a straight segment. */
function elbow(p1: Point, p2: Point, sp: PortName): Point[][] {
  const frame = flowFrame(sp);
  const a = frame.enter(p1), b = frame.enter(p2);
  const radius = Math.max(0, Math.min(36, (b.u - a.u) / 2, Math.abs(b.v - a.v) / 2));
  const side = Math.sign(b.v - a.v) * radius;
  const from = frame.leave(b.u - radius, a.v), to = frame.leave(b.u, a.v + side);
  return [[p1, from], [from, frame.leave(b.u - radius * 0.45, a.v), frame.leave(b.u, a.v + side * 0.45), to], [to, p2]];
}

/** The lines (two points) and cubic curves (four points) that make up an arrow. */
function pieces({ start, end, lanes, facing, edge }: Route): Point[][] {
  const sp = start.port, tp = end.port;
  if (start === end) {
    const half = (horizontalPort(sp) ? start.node.height : start.node.width) / 2;
    const reach = Math.min(edge.label ? 0.6 : 0.3, (edge.label ? 60 : 14) / half, 0.95 - Math.abs(start.slide));
    const depth = edge.label ? 84 : 42, out = portDirection(sp);
    const p1 = getPortPoint(start.node, sp, start.slide - reach), p2 = getPortPoint(start.node, sp, start.slide + reach);
    const bend = (p: Point, away: number): Point => horizontalPort(sp)
      ? { x: p.x + out.x * depth, y: p.y + away } : { x: p.x + away, y: p.y + out.y * depth };
    return [[p1, bend(p1, -14), bend(p2, 14), p2]];
  }
  const p1 = getPortPoint(start.node, sp, start.slide), p2 = getPortPoint(end.node, tp, end.slide);
  if (!facing && !lanes.length) {
    if (!edge.sourcePort && !edge.targetPort) return elbow(p1, p2, sp);
    const d1 = portDirection(sp), d2 = portDirection(tp);
    const c = Math.max(36, Math.min(130, Math.hypot(p2.x - p1.x, p2.y - p1.y) * 0.42));
    return [[p1, { x: p1.x + d1.x * c, y: p1.y + d1.y * c }, { x: p2.x + d2.x * c, y: p2.y + d2.y * c }, p2]];
  }
  const frame = flowFrame(sp);
  const a = frame.enter(p1), b = frame.enter(p2);
  // Separate direct curves across the bend as well as at the ports. Moving
  // both handles sideways and staggering the turns keeps steep spans apart.
  if (!lanes.length && start.parallel !== undefined && b.u > a.u) {
    const span = b.u - a.u, drift = b.v - a.v;
    const spread = start.crowded || end.crowded ? 32 : Math.min(42, Math.abs(drift) * 0.4);
    if (spread > 0) {
      const bow = start.parallel * Math.min(spread, span / 2);
      const c = Math.min(130, span / 3);
      const shift = -Math.sign(drift) * Math.max(-c * 0.8, Math.min(c * 0.8, bow));
      return [[p1, frame.leave(a.u + c + shift, a.v + bow), frame.leave(b.u - c + shift, b.v + bow), p2]];
    }
  }
  const parts: Point[][] = [];
  let at = a;
  const go = (u: number, v: number) => {
    const span = u - at.u, drift = Math.abs(v - at.v);
    if (Math.abs(span) < 0.01 && drift < 0.01) return;
    const from = frame.leave(at.u, at.v), to = frame.leave(u, v);
    if (drift < 0.5 && span > 0) {
      // A true line keeps short dashed arrows from folding back on themselves.
      const line = parts.at(-1);
      if (line?.length === 2 && drift === 0) line[1] = to;
      else parts.push([from, to]);
    } else {
      // Handles stay shorter than the channel, so a steep arrow never swings outside it.
      const dist = Math.hypot(span, drift);
      const c = span > 0 ? Math.min(130, Math.max(Math.min(8, span), dist * 0.4), span * 0.8) : Math.max(36, Math.min(130, dist * 0.42));
      parts.push([from, frame.leave(at.u + c, at.v), frame.leave(u - c, v), to]);
    }
    at = { u, v };
  };
  for (const lane of facing ? lanes : lanes.slice(0, -1)) {
    const v = lane.held === 'start' ? a.v : lane.held === 'end' ? b.v : lane.at;
    go(Math.max(at.u, lane.from), v);
    go(Math.max(at.u, lane.to), v);
  }
  if (facing) go(b.u, b.v);
  else {
    // The last lane runs beside the target and turns into its side.
    const { from, at: v } = lanes.at(-1)!;
    go(Math.max(at.u, from), v);
    parts.push(...elbow(frame.leave(at.u, v), p2, sp));
  }
  return parts;
}

/** Points close enough together to stand in for the drawn shape. */
function trace(parts: Point[][]): Point[] {
  const points = [parts[0]?.[0] ?? { x: 0, y: 0 }];
  for (const part of parts) {
    if (part.length === 2) {
      const [a, b] = part, count = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 240) || 1;
      for (let i = 1; i <= count; i++) points.push({ x: a.x + (b.x - a.x) * i / count, y: a.y + (b.y - a.y) * i / count });
      continue;
    }
    const [a, b, c, d] = part;
    const count = Math.min(24, Math.max(8, Math.ceil(Math.hypot(d.x - a.x, d.y - a.y) / 40)));
    for (let i = 1; i <= count; i++) {
      const t = i / count, r = 1 - t;
      const mix = (k: 'x' | 'y') => r * r * r * a[k] + 3 * r * r * t * b[k] + 3 * r * t * t * c[k] + t * t * t * d[k];
      points.push({ x: mix('x'), y: mix('y') });
    }
  }
  return points;
}

function pointsAlong(points: Point[]) {
  const reached = [0];
  for (let i = 1; i < points.length; i++) reached.push(reached[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  return (t: number): Point => {
    const want = reached.at(-1)! * t;
    const i = Math.max(1, reached.findIndex(r => r >= want));
    if (points.length < 2) return points[0];
    const part = (want - reached[i - 1]) / (reached[i] - reached[i - 1] || 1);
    return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * part, y: points[i - 1].y + (points[i].y - points[i - 1].y) * part };
  };
}

/** Size of a label's pill, wrapped to two lines when its gap is narrow. */
function labelSize(text: string, tightSpan?: number) {
  const width = (s: string) => Math.max(36, Math.round(s.length * 6.8 + 14));
  if (tightSpan === undefined || width(text) <= tightSpan - 8 || !text.includes(' ')) return { width: width(text), height: 20 };
  const words = text.split(/\s+/), half = Math.ceil(words.length / 2);
  return { width: Math.max(width(words.slice(0, half).join(' ')), width(words.slice(half).join(' '))), height: 34 };
}
