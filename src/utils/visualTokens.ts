import { actorPath } from '../grammar/actor';
import { COLOR_MAP, EDGE_MAP, SHAPE_MAP, legacySubgraphRole, normalizeColor, subgraphStyle } from '../grammar/visualGrammar';
import type { ColorName, EdgeKind, NodeShape } from '../types/model';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function buildShapeSvgNode(shape: NodeShape): SVGSVGElement {
  const w = 34;
  const h = 22;
  const svg = svgEl('svg', {
    width: w + 4,
    height: h + 4,
    viewBox: `-2 -2 ${w + 4} ${h + 4}`,
    class: 'vtok-svg',
    'aria-hidden': 'true',
  });

  // Deliberately colourless: a shape preview must not suggest that the shape has a colour
  const fill = 'var(--bg-subtle)';
  const stroke = 'var(--text-secondary)';
  const sw = 1.6;

  switch (shape) {
    case 'actor':
      svg.appendChild(svgEl('path', { d: actorPath, transform: 'translate(5 -1)', fill: 'none', stroke, 'stroke-width': sw }));
      break;
    case 'rect':
      svg.appendChild(svgEl('rect', { x: 0, y: 1, width: w, height: h - 2, rx: 2.5, fill, stroke, 'stroke-width': sw }));
      break;
    case 'rounded':
      svg.appendChild(svgEl('rect', { x: 0, y: 1, width: w, height: h - 2, rx: 7, fill, stroke, 'stroke-width': sw }));
      break;
    case 'stadium':
      svg.appendChild(svgEl('rect', { x: 0, y: 2, width: w, height: h - 4, rx: (h - 4) / 2, fill, stroke, 'stroke-width': sw }));
      break;
    case 'subroutine':
      svg.appendChild(svgEl('rect', { x: 0, y: 1, width: w, height: h - 2, rx: 2, fill, stroke, 'stroke-width': sw }));
      svg.appendChild(svgEl('line', { x1: 5, y1: 1, x2: 5, y2: h - 1, stroke, 'stroke-width': sw }));
      svg.appendChild(svgEl('line', { x1: w - 5, y1: 1, x2: w - 5, y2: h - 1, stroke, 'stroke-width': sw }));
      break;
    case 'cylinder': {
      const ry = 4;
      const body = `M 3 ${ry + 1} L 3 ${h - ry - 1} A ${(w - 6) / 2} ${ry} 0 0 0 ${w - 3} ${h - ry - 1} L ${w - 3} ${ry + 1} Z`;
      svg.appendChild(svgEl('path', { d: body, fill, stroke, 'stroke-width': sw }));
      svg.appendChild(svgEl('ellipse', { cx: w / 2, cy: ry + 1, rx: (w - 6) / 2, ry, fill, stroke, 'stroke-width': sw }));
      break;
    }
    case 'diamond':
      svg.appendChild(
        svgEl('polygon', {
          points: `${w / 2},0 ${w - 2},${h / 2} ${w / 2},${h} 2,${h / 2}`,
          fill,
          stroke,
          'stroke-width': sw,
          'stroke-linejoin': 'round',
        })
      );
      break;
    case 'hexagon':
      svg.appendChild(
        svgEl('polygon', {
          points: `7,1 ${w - 7},1 ${w},${h / 2} ${w - 7},${h - 1} 7,${h - 1} 0,${h / 2}`,
          fill,
          stroke,
          'stroke-width': sw,
          'stroke-linejoin': 'round',
        })
      );
      break;
    case 'circle':
      svg.appendChild(svgEl('circle', { cx: w / 2, cy: h / 2, r: 9.5, fill, stroke, 'stroke-width': sw }));
      break;
    case 'double-circle':
      svg.appendChild(svgEl('circle', { cx: w / 2, cy: h / 2, r: 10, fill, stroke, 'stroke-width': sw }));
      svg.appendChild(svgEl('circle', { cx: w / 2, cy: h / 2, r: 6.8, fill: 'none', stroke, 'stroke-width': sw }));
      break;
    case 'parallelogram':
      svg.appendChild(
        svgEl('polygon', {
          points: `7,2 ${w},2 ${w - 7},${h - 2} 0,${h - 2}`,
          fill,
          stroke,
          'stroke-width': sw,
          'stroke-linejoin': 'round',
        })
      );
      break;
    case 'parallelogram-alt':
      svg.appendChild(
        svgEl('polygon', {
          points: `0,2 ${w - 7},2 ${w},${h - 2} 7,${h - 2}`,
          fill,
          stroke,
          'stroke-width': sw,
          'stroke-linejoin': 'round',
        })
      );
      break;
    case 'trapezoid':
      svg.appendChild(
        svgEl('polygon', {
          points: `6,2 ${w - 6},2 ${w},${h - 2} 0,${h - 2}`,
          fill,
          stroke,
          'stroke-width': sw,
          'stroke-linejoin': 'round',
        })
      );
      break;
    case 'trapezoid-alt':
      svg.appendChild(
        svgEl('polygon', {
          points: `0,2 ${w},2 ${w - 6},${h - 2} 6,${h - 2}`,
          fill,
          stroke,
          'stroke-width': sw,
          'stroke-linejoin': 'round',
        })
      );
      break;
    case 'asymmetric':
      svg.appendChild(
        svgEl('polygon', {
          points: `1,2 ${w},2 ${w},${h - 2} 1,${h - 2} 7,${h / 2}`,
          fill,
          stroke,
          'stroke-width': sw,
          'stroke-linejoin': 'round',
        })
      );
      break;
  }

  return svg;
}

export function buildArrowSvgNode(kind: EdgeKind): SVGSVGElement {
  const spec = EDGE_MAP[kind] ?? EDGE_MAP.solid;
  const w = 54;
  const h = 16;
  const y = h / 2;
  const svg = svgEl('svg', {
    width: w,
    height: h,
    viewBox: `0 0 ${w} ${h}`,
    class: 'vtok-svg',
    'aria-hidden': 'true',
  });

  const color = kind === 'cross' ? 'var(--danger)' : 'var(--text-primary)';
  const x1 = spec.startMarker ? 9 : 2;
  const x2 = spec.endMarker && spec.endMarker !== 'dependency' ? w - 9 : w - 2;

  const lineAttrs: Record<string, string | number> = {
    x1,
    y1: y,
    x2,
    y2: y,
    stroke: color,
    'stroke-width': spec.strokeWidth,
    'stroke-linecap': spec.strokeDasharray ? 'butt' : 'round',
  };
  if (spec.strokeDasharray) {
    lineAttrs['stroke-dasharray'] = spec.strokeDasharray;
  }
  svg.appendChild(svgEl('line', lineAttrs));

  if (spec.startMarker === 'arrow') {
    svg.appendChild(svgEl('path', { d: `M 10 ${y - 4} L 2 ${y} L 10 ${y + 4} Z`, fill: color }));
  }

  if (spec.endMarker === 'arrow') {
    svg.appendChild(
      svgEl('path', { d: `M ${w - 10} ${y - 4} L ${w - 2} ${y} L ${w - 10} ${y + 4} Z`, fill: color })
    );
  } else if (spec.endMarker === 'dependency') {
    svg.appendChild(svgEl('path', {
      d: `M ${w - 10} ${y - 4} L ${w - 2} ${y} L ${w - 10} ${y + 4}`,
      fill: 'none', stroke: color, 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    }));
  } else if (spec.endMarker === 'circle') {
    svg.appendChild(
      svgEl('circle', {
        cx: w - 6,
        cy: y,
        r: 3.8,
        fill: 'var(--bg-pane)',
        stroke: color,
        'stroke-width': 1.7,
      })
    );
  } else if (spec.endMarker === 'cross') {
    svg.appendChild(
      svgEl('path', {
        d: `M ${w - 9} ${y - 4} L ${w - 2} ${y + 4} M ${w - 2} ${y - 4} L ${w - 9} ${y + 4}`,
        stroke: color,
        'stroke-width': 2,
        'stroke-linecap': 'round',
      })
    );
  }

  return svg;
}

function buildColorChipNode(color: ColorName): HTMLSpanElement {
  const c = COLOR_MAP[color] ?? COLOR_MAP.gray;
  const chip = document.createElement('span');
  chip.className = 'vtok-color-chip';
  chip.style.background = c.fill;
  chip.style.borderColor = c.stroke;
  chip.style.color = c.text;

  const dot = document.createElement('span');
  dot.className = 'vtok-color-dot';
  dot.style.background = c.swatch;

  const txt = document.createElement('span');
  txt.textContent = c.id;

  chip.appendChild(dot);
  chip.appendChild(txt);
  return chip;
}

/** `[[subgraph:blue]]` / `[[subgraph:red-dashed]]` (old role names such as `security` still work). */
function parseSubgraphToken(id: string): { color: ColorName; dashed: boolean } | undefined {
  const legacy = legacySubgraphRole(id);
  if (legacy) return legacy;
  const dashed = id.endsWith('-dashed');
  const color = normalizeColor(dashed ? id.slice(0, -'-dashed'.length) : id);
  return color ? { color, dashed } : undefined;
}

function buildSubgraphPreviewNode(color: ColorName, dashed: boolean): HTMLSpanElement {
  const sg = subgraphStyle(color);
  const box = document.createElement('span');
  box.className = 'vtok-sg-box';
  box.style.background = sg.fill;
  box.style.borderColor = sg.stroke;
  box.style.borderStyle = dashed ? 'dashed' : 'solid';

  const header = document.createElement('span');
  header.className = 'vtok-sg-head';
  header.style.background = sg.headerBg;
  header.style.color = sg.text;
  header.textContent = dashed ? `${color} dashed` : color;

  box.appendChild(header);
  return box;
}

/**
 * Hydrates sanitized `<span class="vtok-slot vtok-{kind}-{id}">` placeholders
 * into crisp live DOM/SVG visual lookup previews matching the active theme.
 */
export function hydrateVisualTokens(root: HTMLElement): void {
  const slots = root.querySelectorAll<HTMLElement>('.vtok-slot');
  for (const slot of slots) {
    let matched = false;
    for (const cls of slot.classList) {
      if (cls.startsWith('vtok-shape-')) {
        const id = cls.slice('vtok-shape-'.length) as NodeShape;
        if (SHAPE_MAP[id]) {
          slot.replaceChildren(buildShapeSvgNode(id));
          slot.title = `${SHAPE_MAP[id].geometry}: ${SHAPE_MAP[id].name} (${SHAPE_MAP[id].mermaidOpen}…${SHAPE_MAP[id].mermaidClose})`;
          matched = true;
          break;
        }
      } else if (cls.startsWith('vtok-arrow-')) {
        const id = cls.slice('vtok-arrow-'.length) as EdgeKind;
        if (EDGE_MAP[id]) {
          slot.replaceChildren(buildArrowSvgNode(id));
          slot.title = id === 'dependency' ? EDGE_MAP[id].meaning : `${EDGE_MAP[id].name} (${EDGE_MAP[id].mermaidToken})`;
          matched = true;
          break;
        }
      } else if (cls.startsWith('vtok-color-')) {
        const color = normalizeColor(cls.slice('vtok-color-'.length));
        if (color) {
          slot.replaceChildren(buildColorChipNode(color));
          slot.title = `${color} (${COLOR_MAP[color].mermaidStroke}): ${COLOR_MAP[color].suggestion}`;
          matched = true;
          break;
        }
      } else if (cls.startsWith('vtok-subgraph-')) {
        const parsed = parseSubgraphToken(cls.slice('vtok-subgraph-'.length));
        if (parsed) {
          slot.replaceChildren(buildSubgraphPreviewNode(parsed.color, parsed.dashed));
          slot.title = `${parsed.color}${parsed.dashed ? ', dashed border' : ''} subgraph`;
          matched = true;
          break;
        }
      }
    }
    if (!matched) {
      slot.textContent = '';
    }
  }
}
