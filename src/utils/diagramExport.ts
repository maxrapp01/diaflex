import { sequenceGeometry } from '../mermaid/sequence';
import { actorLayout, actorPath } from '../grammar/actor';
import { drillPath } from './drillPath';
import { overlayImages, placeImages, type OverlayImage } from './overlayImages';
import { COLOR_MAP, EDGE_MAP, effectiveLegend } from '../grammar/visualGrammar';
import { getShapePortOffset, type PortName } from '../components/ShapeSvg';
import type { ColorKey, ColorName, DiagramData, DiagramNode, NodeShape, PageItem } from '../types/model';

function escXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Extracts the concrete color from a `light-dark(a, b)` CSS string for the target theme. */
function pickThemeColor(val: string, theme: 'light' | 'dark'): string {
  const m = val.match(/^light-dark\(\s*([^,]+?)\s*,\s*([^)]+?)\s*\)$/);
  if (!m) return val;
  return theme === 'dark' ? m[2] : m[1];
}

function chooseBestPorts(src: DiagramNode, tgt: DiagramNode): { sp: PortName; tp: PortName } {
  const dx = tgt.x + tgt.width / 2 - (src.x + src.width / 2);
  const dy = tgt.y + tgt.height / 2 - (src.y + src.height / 2);
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? { sp: 'e', tp: 'w' } : { sp: 'w', tp: 'e' };
  }
  return dy >= 0 ? { sp: 's', tp: 'n' } : { sp: 'n', tp: 's' };
}

function portDir(port: PortName): { x: number; y: number } {
  if (port === 'e') return { x: 1, y: 0 };
  if (port === 'w') return { x: -1, y: 0 };
  if (port === 's') return { x: 0, y: 1 };
  return { x: 0, y: -1 };
}

function buildEdgePath(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  sp: PortName,
  tp: PortName
): { d: string; midX: number; midY: number } {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dist = Math.hypot(dx, dy);
  const d1 = portDir(sp);
  const d2 = portDir(tp);

  const isStraightH =
    ((sp === 'e' && tp === 'w' && dx > 0) || (sp === 'w' && tp === 'e' && dx < 0)) && Math.abs(dy) < 0.5;
  const isStraightV =
    ((sp === 's' && tp === 'n' && dy > 0) || (sp === 'n' && tp === 's' && dy < 0)) && Math.abs(dx) < 0.5;

  if (isStraightH || isStraightV) {
    return {
      d: `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`,
      midX: (p1.x + p2.x) / 2,
      midY: (p1.y + p2.y) / 2,
    };
  }

  const forward = d1.x * dx + d1.y * dy > 0 && -(d2.x * dx + d2.y * dy) > 0;
  const c = forward ? Math.min(130, Math.max(8, dist * 0.4)) : Math.max(36, Math.min(130, dist * 0.42));
  const c1 = { x: p1.x + d1.x * c, y: p1.y + d1.y * c };
  const c2 = { x: p2.x + d2.x * c, y: p2.y + d2.y * c };
  return {
    d: `M ${p1.x} ${p1.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`,
    midX: 0.125 * p1.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * p2.x,
    midY: 0.125 * p1.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * p2.y,
  };
}

function shapeSvgMarkup(
  shape: NodeShape,
  w: number,
  h: number,
  fill: string,
  stroke: string,
  sw = 1.6
): string {
  const attrs = `fill="${fill}" stroke="${stroke}" stroke-width="${sw}"`;
  switch (shape) {
    case 'actor':
      return `<rect width="${w}" height="${h}" rx="8" ${attrs} /><path d="${actorPath}" transform="${actorLayout(w, h).transform}" fill="none" stroke="${stroke}" stroke-width="1.9" stroke-linecap="round" />`;
    case 'rect':
      return `<rect x="0" y="0" width="${w}" height="${h}" rx="3" ${attrs} />`;
    case 'rounded':
      return `<rect x="0" y="0" width="${w}" height="${h}" rx="12" ${attrs} />`;
    case 'stadium': {
      const r = Math.min(h / 2, w / 2);
      return `<rect x="0" y="0" width="${w}" height="${h}" rx="${r}" ry="${r}" ${attrs} />`;
    }
    case 'subroutine': {
      const inset = Math.min(11, w * 0.12);
      return (
        `<rect x="0" y="0" width="${w}" height="${h}" rx="3" ${attrs} />` +
        `<line x1="${inset}" y1="0" x2="${inset}" y2="${h}" stroke="${stroke}" stroke-width="${sw}" />` +
        `<line x1="${w - inset}" y1="0" x2="${w - inset}" y2="${h}" stroke="${stroke}" stroke-width="${sw}" />`
      );
    }
    case 'cylinder': {
      const ry = Math.min(10, h * 0.18);
      const body = `M 0 ${ry} L 0 ${h - ry} A ${w / 2} ${ry} 0 0 0 ${w} ${h - ry} L ${w} ${ry} Z`;
      return (
        `<path d="${body}" ${attrs} />` +
        `<ellipse cx="${w / 2}" cy="${ry}" rx="${w / 2}" ry="${ry}" ${attrs} />`
      );
    }
    case 'diamond':
      return `<polygon points="${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}" stroke-linejoin="round" ${attrs} />`;
    case 'hexagon': {
      const dx = Math.min(16, w * 0.18);
      return `<polygon points="${dx},0 ${w - dx},0 ${w},${h / 2} ${w - dx},${h} ${dx},${h} 0,${h / 2}" stroke-linejoin="round" ${attrs} />`;
    }
    case 'circle':
      return `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}" ${attrs} />`;
    case 'double-circle': {
      const rx = w / 2;
      const ry = h / 2;
      const gap = Math.max(4.5, Math.min(rx, ry) * 0.13);
      return (
        `<ellipse cx="${rx}" cy="${ry}" rx="${rx}" ry="${ry}" ${attrs} />` +
        `<ellipse cx="${rx}" cy="${ry}" rx="${Math.max(2, rx - gap)}" ry="${Math.max(2, ry - gap)}" fill="none" stroke="${stroke}" stroke-width="${sw}" />`
      );
    }
    case 'parallelogram': {
      const slant = Math.min(18, w * 0.16);
      return `<polygon points="${slant},0 ${w},0 ${w - slant},${h} 0,${h}" stroke-linejoin="round" ${attrs} />`;
    }
    case 'parallelogram-alt': {
      const slant = Math.min(18, w * 0.16);
      return `<polygon points="0,0 ${w - slant},0 ${w},${h} ${slant},${h}" stroke-linejoin="round" ${attrs} />`;
    }
    case 'trapezoid': {
      const inset = Math.min(16, w * 0.15);
      return `<polygon points="${inset},0 ${w - inset},0 ${w},${h} 0,${h}" stroke-linejoin="round" ${attrs} />`;
    }
    case 'trapezoid-alt': {
      const inset = Math.min(16, w * 0.15);
      return `<polygon points="0,0 ${w},0 ${w - inset},${h} ${inset},${h}" stroke-linejoin="round" ${attrs} />`;
    }
    case 'asymmetric': {
      const notch = Math.min(14, w * 0.14);
      return `<polygon points="0,0 ${w},0 ${w},${h} 0,${h} ${notch},${h / 2}" stroke-linejoin="round" ${attrs} />`;
    }
  }
}

/**
 * Renders any Diaflex Mermaid DiagramData to a self-contained pure SVG string
 * (zero foreignObject, concrete light/dark colors) suitable for lossless PNG rasterization.
 */
export function renderDiagramToSvgString(
  diagram: DiagramData,
  theme: 'light' | 'dark' = 'light',
  workspaceColorKey?: ColorKey,
  drawings: OverlayImage[] = [],
  pages?: Record<string, PageItem>
): { svg: string; width: number; height: number } | null {
  if (diagram.nodes.length === 0 && diagram.subgraphs.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const sequence = sequenceGeometry(diagram);

  for (const n of diagram.nodes) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.width);
    maxY = Math.max(maxY, n.y + n.height);
  }
  for (const s of [...diagram.subgraphs, ...drawings, ...(sequence ? [sequence.bounds] : [])]) {
    minX = Math.min(minX, s.x);
    minY = Math.min(minY, s.y);
    maxX = Math.max(maxX, s.x + s.width);
    maxY = Math.max(maxY, s.y + s.height);
  }

  // Collect legend entries actually used in this diagram
  const legend = effectiveLegend(diagram.legend, workspaceColorKey);
  const usedColors = new Set<ColorName>();
  for (const n of diagram.nodes) usedColors.add(n.color);
  for (const s of diagram.subgraphs) usedColors.add(s.color);
  const legendEntries = Array.from(usedColors)
    .filter((c) => legend[c])
    .map((c) => ({ color: c, meaning: legend[c]! }));

  const pad = 28;
  const legendH = legendEntries.length > 0 ? 34 : 0;
  const width = Math.max(240, Math.ceil(maxX - minX + pad * 2));
  const height = Math.max(160, Math.ceil(maxY - minY + pad * 2 + legendH));

  const bg = theme === 'dark' ? '#14161b' : '#fbfcfd';
  const dot = theme === 'dark' ? '#262a34' : '#e2e8f0';
  const edgeStroke = theme === 'dark' ? '#94a3b8' : '#64748b';
  const dangerStroke = theme === 'dark' ? '#f87171' : '#dc2626';
  const pillBg = theme === 'dark' ? '#1c1f26' : '#ffffff';
  const pillBorder = theme === 'dark' ? '#333a47' : '#cbd5e1';
  const pillText = theme === 'dark' ? '#e2e8f0' : '#334155';
  const font = '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif';

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
  );
  parts.push(`<defs>
    <pattern id="dg-dots" width="16" height="16" patternUnits="userSpaceOnUse">
      <circle cx="1" cy="1" r="1" fill="${dot}" />
    </pattern>
    <marker id="dg-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="${edgeStroke}" />
    </marker>
    <marker id="dg-circle" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto">
      <circle cx="5" cy="5" r="3.4" fill="${bg}" stroke="${edgeStroke}" stroke-width="1.6" />
    </marker>
    <marker id="dg-cross" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M 2 2 L 8 8 M 8 2 L 2 8" stroke="${dangerStroke}" stroke-width="1.9" stroke-linecap="round" />
    </marker>
  </defs>`);

  parts.push(`<rect width="${width}" height="${height}" fill="${bg}" />`);
  parts.push(`<rect width="${width}" height="${height}" fill="url(#dg-dots)" />`);

  // Optional legend strip along the top
  if (legendEntries.length > 0) {
    let lx = 14;
    const ly = 12;
    for (const entry of legendEntries) {
      const c = COLOR_MAP[entry.color] ?? COLOR_MAP.gray;
      const fill = pickThemeColor(c.fill, theme);
      const stroke = pickThemeColor(c.stroke, theme);
      const label = entry.meaning;
      const pillW = Math.max(64, Math.round(label.length * 6.5 + 30));
      parts.push(
        `<g transform="translate(${lx}, ${ly})">` +
          `<rect x="0" y="0" width="${pillW}" height="22" rx="6" fill="${pillBg}" stroke="${pillBorder}" stroke-width="1" />` +
          `<rect x="7" y="6" width="10" height="10" rx="2.5" fill="${fill}" stroke="${stroke}" stroke-width="1.4" />` +
          `<text x="22" y="14.5" font-family="${escXml(font)}" font-size="11" fill="${pillText}">${escXml(label)}</text>` +
          `</g>`
      );
      lx += pillW + 8;
    }
  }

  const tx = Math.round(pad - minX);
  const ty = Math.round(pad + legendH - minY);
  parts.push(`<g transform="translate(${tx}, ${ty})">`);

  // 1. Subgraphs (parent-first)
  const depthOf = (id: string): number => {
    let d = 0;
    let cur = diagram.subgraphs.find((s) => s.id === id)?.parentId;
    const seen = new Set([id]);
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      d++;
      cur = diagram.subgraphs.find((s) => s.id === cur)?.parentId;
    }
    return d;
  };
  const badges: string[] = [];
  function badge(id: string, x: number, y: number, stroke: string) {
    const kind = pages?.[id]?.blocks[0]?.type;
    const icon = drillPath(kind);
    badges.push(`<g transform="translate(${x},${y})" stroke="${stroke}" stroke-width="1.3" stroke-linejoin="round">
      <rect width="16" height="16" rx="4" fill="${pillBg}"/><path d="${icon}" fill="none"/></g>`);
  }

  const sortedSgs = [...diagram.subgraphs].sort((a, b) => depthOf(a.id) - depthOf(b.id));
  for (const sg of sortedSgs) {
    const c = COLOR_MAP[sg.color] ?? COLOR_MAP.gray;
    const stroke = pickThemeColor(c.stroke, theme);
    const textCol = pickThemeColor(c.text, theme);
    if (sg.drillDownPageId) badge(sg.drillDownPageId, sg.x + sg.width - 23, sg.y + 7, stroke);
    const dash = sg.dashed ? 'stroke-dasharray="6 4"' : '';
    const titleW = Math.min(sg.width - 20, Math.max(64, Math.round(sg.title.length * 7 + 18)));
    parts.push(
      `<g transform="translate(${sg.x}, ${sg.y})">` +
        `<rect x="0" y="0" width="${sg.width}" height="${sg.height}" rx="10" fill="${stroke}" fill-opacity="${theme === 'dark' ? '0.09' : '0.06'}" stroke="${stroke}" stroke-width="1.4" ${dash} />` +
        (sg.lane ? `<path d="M0 34 H${sg.width}" stroke="${stroke}" stroke-opacity="0.6" />` : '') +
        `<rect x="10" y="8" width="${titleW}" height="22" rx="5" fill="${stroke}" fill-opacity="${theme === 'dark' ? '0.22' : '0.14'}" />` +
        `<text x="18" y="22.5" font-family="${escXml(font)}" font-size="11.5" font-weight="600" fill="${textCol}">${escXml(sg.title)}</text>` +
        `</g>`
    );
  }

  if (sequence) parts.push(`<path d="${sequence.lifelines}" stroke="${edgeStroke}" fill="none" stroke-dasharray="5 5"/>`);
  // 2. Edges (defer label pills until after nodes so no crossing arrow or node clips a label)
  const nodeMap = new Map(diagram.nodes.map((n) => [n.id, n]));
  const edgeLabelParts: string[] = [];
  for (const edge of diagram.edges) {
    const src = nodeMap.get(edge.source);
    const tgt = nodeMap.get(edge.target);
    if (!src || !tgt) continue;
    const spec = EDGE_MAP[edge.kind] ?? EDGE_MAP.solid;
    const auto = chooseBestPorts(src, tgt);
    const sp = edge.sourcePort ?? auto.sp;
    const tp = edge.targetPort ?? auto.tp;
    const off1 = getShapePortOffset(src.shape, src.width, src.height, sp);
    const off2 = getShapePortOffset(tgt.shape, tgt.width, tgt.height, tp);
    const p1 = { x: src.x + off1.x, y: src.y + off1.y };
    const p2 = { x: tgt.x + off2.x, y: tgt.y + off2.y };
    const { d, midX, midY } = sequence?.messages.get(edge.id) ?? buildEdgePath(p1, p2, sp, tp);

    const dash = spec.strokeDasharray ? `stroke-dasharray="${spec.strokeDasharray}"` : '';
    const mStart = spec.startMarker === 'arrow' ? 'marker-start="url(#dg-arrow)"' : '';
    const mEnd =
      spec.endMarker === 'arrow'
        ? 'marker-end="url(#dg-arrow)"'
        : spec.endMarker === 'circle'
        ? 'marker-end="url(#dg-circle)"'
        : spec.endMarker === 'cross'
        ? 'marker-end="url(#dg-cross)"'
        : '';

    const strokeCol = edge.kind === 'cross' ? dangerStroke : edgeStroke;
    parts.push(
      `<path d="${d}" fill="none" stroke="${strokeCol}" stroke-width="${spec.strokeWidth}" ${dash} ${mStart} ${mEnd} />`
    );

    if (edge.label?.trim()) {
      const lbl = sequence?.messages.get(edge.id)?.label ?? edge.label.trim();
      const dx = Math.abs(p2.x - p1.x);
      const dy = Math.abs(p2.y - p1.y);
      const span = Math.hypot(dx, dy);
      const singleW = Math.max(36, Math.round(lbl.length * 6.8 + 14));
      let lines = [lbl];
      if (!sequence && dx > dy && span < 116 && singleW > span - 8 && lbl.includes(' ')) {
        const words = lbl.split(/\s+/);
        const half = Math.ceil(words.length / 2);
        lines = [words.slice(0, half).join(' '), words.slice(half).join(' ')];
      }
      const lw = Math.max(36, ...lines.map((l) => Math.round(l.length * 6.8 + 14)));
      const lh = lines.length > 1 ? lines.length * 13 + 8 : 20;
      const rx = lines.length > 1 ? 8 : 10;
      const startY = lines.length > 1 ? 13 : 13.5;
      const tspans = lines
        .map((l, idx) => `<tspan x="${lw / 2}" y="${startY + idx * 13}">${escXml(l)}</tspan>`)
        .join('');
      edgeLabelParts.push(
        `<g transform="translate(${Math.round(midX - lw / 2)}, ${Math.round(midY - lh / 2)})">` +
          `<rect x="0" y="0" width="${lw}" height="${lh}" rx="${rx}" fill="${pillBg}" stroke="${pillBorder}" stroke-width="1" />` +
          `<text text-anchor="middle" font-family="${escXml(font)}" font-size="11" fill="${pillText}">${tspans}</text>` +
          `</g>`
      );
    }
  }


  // 3. Nodes
  for (const node of diagram.nodes) {
    const c = COLOR_MAP[node.color] ?? COLOR_MAP.gray;
    const fill = pickThemeColor(c.fill, theme);
    const stroke = pickThemeColor(c.stroke, theme);
    const textCol = pickThemeColor(c.text, theme);
    const actorInset = node.shape === 'actor' ? actorLayout(node.width, node.height).offset : 0;
    const lines = node.label.split('\n');
    const lineH = 15.5;
    const startY = node.height / 2 - ((lines.length - 1) * lineH) / 2 + 4.5;
    const tspans = lines
      .map(
        (line, i) =>
          `<tspan x="${(node.width + actorInset) / 2}" y="${Math.round((startY + i * lineH) * 10) / 10}">${escXml(line)}</tspan>`
      )
      .join('');

    if (node.drillDownPageId) badge(node.drillDownPageId, node.x + node.width - 18, node.y - 7, stroke);

    parts.push(
      `<g transform="translate(${node.x}, ${node.y})">` +
        shapeSvgMarkup(node.shape, node.width, node.height, fill, stroke, 1.6) +
        `<text text-anchor="middle" font-family="${escXml(font)}" font-size="12.5" font-weight="550" fill="${textCol}">${tspans}</text>` +
        `</g>`
    );
  }

  // 4. Edge label pills on top of edges and nodes
  parts.push(...edgeLabelParts);

  for (const image of drawings) {
    parts.push(`<image x="${image.x}" y="${image.y}" width="${image.width}" height="${image.height}" href="${escXml(image.href)}" />`);
  }
  parts.push(...badges, '</g></svg>');
  return { svg: parts.join('\n'), width, height };
}

/**
 * Renders any Diaflex Mermaid DiagramData to a crisp 2x HiDPI PNG data URL for visual inspection.
 */
export async function renderDiagramToPngDataUrl(
  diagram: DiagramData,
  theme: 'light' | 'dark' = 'light',
  workspaceColorKey?: ColorKey,
  pages?: Record<string, PageItem>
): Promise<{ dataURL: string; width: number; height: number } | null> {
  const drawings = placeImages(diagram, await overlayImages(diagram.overlays ?? [], theme));
  const rendered = renderDiagramToSvgString(diagram, theme, workspaceColorKey, drawings, pages);
  if (!rendered) return null;

  const scale = 2;
  const blob = new Blob([rendered.svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load generated diagram SVG image.'));
      el.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(rendered.width * scale);
    canvas.height = Math.round(rendered.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, rendered.width, rendered.height);

    return {
      dataURL: canvas.toDataURL('image/png'),
      width: rendered.width,
      height: rendered.height,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
