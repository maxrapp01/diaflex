import { getShapePortOffset, type PortName } from '../components/ShapeSvg';
import type { DiagramEdge, DiagramNode } from '../types/model';

type Point = { x: number; y: number };

export interface EdgePath {
  d: string;
  midX: number;
  midY: number;
  tightSpan?: number;
}

interface Contact {
  node: DiagramNode;
  port: PortName;
  delta: number;
  slide: number;
}

export function getPortPoint(node: DiagramNode, port: PortName, slide = 0): Point {
  const offset = getShapePortOffset(node.shape, node.width, node.height, port, slide);
  return { x: node.x + offset.x, y: node.y + offset.y };
}

/** Place both ends together, regardless of which way each arrow points. */
export function routeEdges(nodes: DiagramNode[], edges: DiagramEdge[]) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const sides = new Map<string, Contact[]>();
  const pairs = new Map<string, { start: Contact; end: Contact }>();

  function contact(node: DiagramNode, port: PortName, dx: number, dy: number) {
    const key = node.id + ':' + port;
    const contacts = sides.get(key) ?? [];
    const delta = port === 'n' || port === 's' ? dx : dy;
    const item = { node, port, delta, slide: 0 };
    contacts.push(item);
    sides.set(key, contacts);
    return item;
  }

  for (const edge of edges) {
    const src = byId.get(edge.source);
    const tgt = byId.get(edge.target);
    if (!src || !tgt) continue;
    const dx = tgt.x + tgt.width / 2 - (src.x + src.width / 2);
    const dy = tgt.y + tgt.height / 2 - (src.y + src.height / 2);
    // Let box proportions decide diagonals, but keep a clear left/right
    // or top/bottom fan on its facing side even for very elongated nodes.
    const aspect = (src.width + tgt.width) / (src.height + tgt.height);
    const across = Math.abs(dx) >= Math.abs(dy) * Math.max(0.5, Math.min(2, aspect));
    const sp = edge.sourcePort ?? (across ? (dx >= 0 ? 'e' : 'w') : (dy >= 0 ? 's' : 'n'));
    const tp = edge.targetPort ?? (across ? (dx >= 0 ? 'w' : 'e') : (dy >= 0 ? 'n' : 's'));
    pairs.set(edge.id, { start: contact(src, sp, dx, dy), end: contact(tgt, tp, -dx, -dy) });
  }

  for (const contacts of sides.values()) {
    if (contacts.length < 2) continue;
    // Stable sort keeps parallel arrows in the same order at both ends.
    contacts.sort((a, b) => a.delta - b.delta);
    const aligned = contacts.filter(c => Math.abs(c.delta) < 0.5);
    const last = contacts.length - 1;
    const center = aligned.length === 1 ? contacts.indexOf(aligned[0]) : last / 2;
    contacts.forEach((c, i) => {
      const count = i < center ? center : last - center;
      c.slide = 0.6 * (i - center) / Math.max(1, count);
    });
  }

  const paths = new Map<string, EdgePath & { p1: Point; p2: Point; sp: PortName; tp: PortName }>();
  for (const [id, { start, end }] of pairs) {
    const sp = start.port;
    const tp = end.port;
    const p1 = getPortPoint(start.node, sp, start.slide);
    const p2 = getPortPoint(end.node, tp, end.slide);
    paths.set(id, { p1, p2, sp, tp, ...buildEdgePath(p1, p2, sp, tp) });
  }
  return paths;
}

function portDirection(port: PortName): Point {
  if (port === 'e') return { x: 1, y: 0 };
  if (port === 'w') return { x: -1, y: 0 };
  if (port === 's') return { x: 0, y: 1 };
  return { x: 0, y: -1 };
}

function buildEdgePath(
  p1: Point,
  p2: Point,
  sp: PortName,
  tp: PortName
): EdgePath {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dist = Math.hypot(dx, dy);

  const tightSpan = Math.abs(dx) > Math.abs(dy) && dist < 116 ? dist : undefined;
  const d1 = portDirection(sp);
  const d2 = portDirection(tp);

  // Straight aligned connection in the forward direction: draw a true line segment so
  // short dashed edges never fold back on themselves or distort dash spacing.
  const isStraightHorizontal =
    ((sp === 'e' && tp === 'w' && dx > 0) || (sp === 'w' && tp === 'e' && dx < 0)) &&
    Math.abs(dy) < 0.5;
  const isStraightVertical =
    ((sp === 's' && tp === 'n' && dy > 0) || (sp === 'n' && tp === 's' && dy < 0)) &&
    Math.abs(dx) < 0.5;

  if (isStraightHorizontal || isStraightVertical) {
    return {
      d: `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`,
      tightSpan,
      midX: (p1.x + p2.x) / 2,
      midY: (p1.y + p2.y) / 2,
    };
  }

  // Forward connections cap control handle length proportionally so short Beziers
  // stay monotonic and never self-overlap; looping/backward edges keep a 36px bend.
  const forward = d1.x * dx + d1.y * dy > 0 && -(d2.x * dx + d2.y * dy) > 0;
  const c = forward
    ? Math.min(130, Math.max(8, dist * 0.4))
    : Math.max(36, Math.min(130, dist * 0.42));

  const c1 = { x: p1.x + d1.x * c, y: p1.y + d1.y * c };
  const c2 = { x: p2.x + d2.x * c, y: p2.y + d2.y * c };
  const d = `M ${p1.x} ${p1.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`;

  // Cubic Bezier midpoint at t = 0.5
  const midX = 0.125 * p1.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * p2.x;
  const midY = 0.125 * p1.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * p2.y;
  return { d, midX, midY, tightSpan };
}
