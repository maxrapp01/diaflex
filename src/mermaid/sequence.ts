import type { DiagramData, DiagramEdge, DiagramNode, EdgeKind } from '../types/model';

export const sequenceTokens: Partial<Record<EdgeKind, string>> = {
  solid: '->>', dashed: '-->>', 'open-solid': '->', 'open-dashed': '-->',
};

// Participants are native nodes. Edge order is time, including repeated calls and self messages.
export function layoutSequence(diagram: DiagramData): DiagramData {
  let x = 30;
  return { ...diagram, nodes: diagram.nodes.map(n => {
    const node = { ...n, x, y: 28 };
    x += n.width + 134;
    return node;
  }) };
}

export function sequenceSource(source: string, warnings: string[]) {
  const people = new Map<string, { name: string; actor: boolean }>();
  const edges: DiagramEdge[] = [];
  const colors = new Map<string, string>();
  const comments: string[] = [];
  let autonumber = false;
  for (const [index, line] of source.split(/\r?\n/).entries()) {
    const s = line.trim().replace(/(?<!#59);$/, '');
    if (!s || s === 'sequenceDiagram') continue;
    const color = s.match(/^%%\s*@participantColor\s+(\w+)\s+(\w+)$/);
    if (color) { colors.set(color[1], color[2]); continue; }
    if (s.startsWith('%%')) { comments.push(line); continue; }
    if (s === 'autonumber') { autonumber = true; continue; }
    const participant = s.match(/^(actor|participant)\s+([A-Za-z_]\w*)(?:\s+as\s+(.+))?$/);
    if (participant) {
      const [, role, id, name] = participant;
      people.set(id, { name: name || id, actor: role === 'actor' });
      continue;
    }
    const message = s.match(/^([A-Za-z_]\w*)\s*(--?>>?)\s*([A-Za-z_]\w*)\s*:\s*(.*)$/);
    if (!message) { warnings.push('Unsupported sequence syntax on line ' + (index + 1)); continue; }
    const [, from, arrow, to, label] = message;
    for (const id of [from, to]) if (!people.has(id)) people.set(id, { name: id, actor: false });
    const kind = arrow === '-->>' ? 'dashed' : arrow === '->>' ? 'solid' : arrow === '-->' ? 'open-dashed' : 'open-solid';
    edges.push({ id: 'message_' + edges.length, source: from, target: to, kind, label: label.replaceAll('#59;', ';') });
  }
  // Reuse flowchart parsing for placement, colors, drill links and anchored drawings.
  const declarations = Array.from(people, ([id, p]) =>
    id + '["' + p.name.replaceAll('"', '&quot;').replaceAll('#59;', ';') + '"]' + (colors.has(id) ? ':::' + colors.get(id) : ''));
  for (const [id, person] of people) if (person.actor) comments.push('%% @actor ' + id);
  return { declarations: ['flowchart LR', ...declarations, ...comments].join('\n'), edges, autonumber };
}

export function sequenceGeometry(diagram: DiagramData) {
  if (!diagram.sequence || !diagram.nodes.length) return undefined;
  const cx = (n: DiagramNode) => n.x + n.width / 2;
  const bottom = Math.max(...diagram.nodes.map(n => n.y + n.height));
  let y = bottom;
  const people = new Map(diagram.nodes.map(n => [n.id, n]));
  const messages = new Map<string, { d: string; midX: number; midY: number; label: string }>();
  let right = Math.max(...diagram.nodes.map(n => n.x + n.width));
  let left = Math.min(...diagram.nodes.map(n => n.x));
  diagram.edges.forEach((edge, i) => {
    const src = people.get(edge.source), tgt = people.get(edge.target);
    if (!src || !tgt) return;
    const a = cx(src), b = cx(tgt);
    const self = src === tgt;
    y += 64;
    const label = (diagram.sequence?.autonumber ? (i + 1) + '. ' : '') + (edge.label ?? '');
    const midX = self ? a + 46 : (a + b) / 2;
    right = Math.max(right, midX + Math.max(48, label.length * 4 + 12));
    left = Math.min(left, midX - label.length * 4 - 12);
    const d = self ? `M ${a} ${y} h 92 v 28 h -92` : `M ${a} ${y} H ${b}`;
    messages.set(edge.id, { d, midX, midY: y - 19, label });
    if (self) y += 28;
  });
  const end = y + 30;
  const lifelines = diagram.nodes.map(n => `M ${cx(n)} ${n.y + n.height} V ${end}`).join(' ');
  return { lifelines, messages, bounds: { x: left, y: bottom, width: right - left, height: end - bottom } };
}
