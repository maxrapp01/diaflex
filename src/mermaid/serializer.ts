import { sequenceTokens } from './sequence';
import { COLOR_MAP, COLOR_NAMES, EDGE_MAP, SHAPE_MAP } from '../grammar/visualGrammar';
import type { ColorKey, ColorName, DiagramData, DiagramNode, DiagramSubgraph } from '../types/model';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_]/g, '_');
  if (!cleaned || /^[0-9]/.test(cleaned)) return `n_${cleaned || 'x'}`;
  return cleaned;
}

function escapeMermaidLabel(label: string): string {
  return label
    .replace(/"/g, '&quot;')
    .replace(/\r?\n/g, '<br/>')
    .trim() || 'Node';
}

function formatNodeLine(node: DiagramNode, indent: string): string {
  const spec = SHAPE_MAP[node.shape] ?? SHAPE_MAP.rect;
  const id = sanitizeId(node.id);
  const label = escapeMermaidLabel(node.label);
  const classSuffix = node.color && node.color !== 'gray' ? `:::${node.color}` : '';
  return `${indent}${id}${spec.mermaidOpen}${label}${spec.mermaidClose}${classSuffix}`;
}

export interface SerializeOptions {
  /** Include standard Mermaid classDef / style directives */
  includeStyles?: boolean;
  /**
   * Include AI- and human-readable spatial directives as standard Mermaid comments
   * (%% @pos id x,y wxh / %% @sg id x,y wxh color=... [dashed] / %% @drill id pageId /
   * %% @legend color meaning).
   * Ignored by GitHub/Obsidian/Mermaid renderers, read & writable by Diaflex and AI agents.
   */
  includePositions?: boolean;
  /**
   * Workspace default colour key. Its meanings for colours this diagram uses are written as
   * @legend lines too, so copied or exported code keeps its key outside the workspace.
   */
  colorKey?: ColorKey;
}

/**
 * Serializes a DiagramData structure into Mermaid flowchart or sequence syntax
 * compatible with GitHub, Obsidian, Notion, and Mermaid Live.
 */
export function serializeDiagramToMermaid(
  diagram: DiagramData,
  options: SerializeOptions = {}
): string {
  const includeStyles = options.includeStyles ?? true;
  const includePositions = options.includePositions ?? false;
  const lines = diagram.sequence ? sequenceLines(diagram) : flowchartLines(diagram, includeStyles);

  // Colour key: what each colour means in this diagram (comments, so any renderer ignores them)
  const usedColors = new Set<ColorName>([
    ...diagram.nodes.map((n) => n.color),
    ...diagram.subgraphs.map((s) => s.color),
  ]);
  const legendLines: string[] = [];
  for (const color of COLOR_NAMES) {
    const own = diagram.legend?.[color];
    const inherited = usedColors.has(color) ? options.colorKey?.[color] : undefined;
    const meaning = (own || inherited)?.replace(/\s+/g, ' ').trim();
    if (meaning) legendLines.push(`  %% @legend ${color} ${meaning}`);
  }
  for (const [kind, label] of Object.entries(diagram.edgeLegend ?? {})) {
    const meaning = label?.replace(/\s+/g, ' ').trim();
    if (meaning) legendLines.push(`  %% @edgeLegend ${kind} ${meaning}`);
  }
  if (legendLines.length > 0) {
    lines.push('');
    lines.push(...legendLines);
  }

  // Emit AI- & human-readable spatial directives as standard Mermaid comments
  if (includePositions && (diagram.nodes.length > 0 || diagram.subgraphs.length > 0)) {
    const posLines: string[] = [];
    for (const n of diagram.nodes) {
      const id = sanitizeId(n.id);
      posLines.push(
        `  %% @pos ${id} ${Math.round(n.x)},${Math.round(n.y)} ${Math.round(n.width)}x${Math.round(n.height)}`
      );
    }
    for (const sg of diagram.subgraphs) {
      const id = sanitizeId(sg.id);
      posLines.push(
        `  %% @sg ${id} ${Math.round(sg.x)},${Math.round(sg.y)} ${Math.round(sg.width)}x${Math.round(sg.height)} color=${sg.color}${sg.dashed ? ' dashed' : ''}`
      );
    }
    if (posLines.length > 0) {
      lines.push('');
      lines.push(...posLines);
    }
  }

  for (const sg of diagram.subgraphs) {
    if (sg.lane) lines.push(`  %% @lane ${sanitizeId(sg.id)}`);
  }

  // Drill-down links are content, not layout: always emitted. Target is a page id or a page title.
  const drillLines: string[] = [];
  for (const n of diagram.nodes) {
    if (n.drillDownPageId) drillLines.push(`  %% @drill ${sanitizeId(n.id)} ${n.drillDownPageId}`);
  }
  for (const sg of diagram.subgraphs) {
    if (sg.drillDownPageId) drillLines.push(`  %% @drill ${sanitizeId(sg.id)} ${sg.drillDownPageId}`);
  }
  if (drillLines.length > 0) {
    lines.push('');
    lines.push(...drillLines);
  }

  for (const layer of diagram.overlays ?? []) {
    if (![...diagram.nodes, ...diagram.subgraphs].some(item => item.id === layer.anchor)) continue;
    lines.push('  %% @overlay ' + JSON.stringify({ ...layer, anchor: sanitizeId(layer.anchor) }));
  }
  return lines.join('\n');
}

/** Legacy `<!-- diaflex:layout {...} -->` sidecar still accepted on import. */
export interface DiagramLayoutMeta {
  nodes: Record<string, { x: number; y: number; w: number; h: number; drill?: string; note?: string }>;
  subgraphs: Record<string, { x: number; y: number; w: number; h: number; role?: string; color?: string; dashed?: boolean; drill?: string }>;
}

function sequenceLines(diagram: DiagramData): string[] {
  const lines = ['sequenceDiagram'];
  if (diagram.sequence?.autonumber) lines.push('  autonumber');
  const escape = (s: string) => s.replace(/\r?\n/g, ' ').replaceAll(';', '#59;');
  for (const node of diagram.nodes) {
    const id = sanitizeId(node.id);
    lines.push(`  ${node.shape === 'actor' ? 'actor' : 'participant'} ${id} as ${escape(node.label)}`);
    if (node.color !== 'gray') lines.push(`  %% @participantColor ${id} ${node.color}`);
  }
  for (const edge of diagram.edges) {
    const token = sequenceTokens[edge.kind] ?? '->>';
    lines.push(`  ${sanitizeId(edge.source)}${token}${sanitizeId(edge.target)}: ${escape(edge.label ?? '')}`);
  }
  return lines;
}

function flowchartLines(diagram: DiagramData, includeStyles: boolean): string[] {
  const lines: string[] = [`flowchart ${diagram.direction || 'LR'}`];

  const subgraphsByParent = new Map<string | undefined, DiagramSubgraph[]>();
  for (const sg of diagram.subgraphs) {
    const key = sg.parentId && diagram.subgraphs.some((s) => s.id === sg.parentId) ? sg.parentId : undefined;
    const list = subgraphsByParent.get(key) ?? [];
    list.push(sg);
    subgraphsByParent.set(key, list);
  }

  const nodesBySubgraph = new Map<string | undefined, DiagramNode[]>();
  for (const node of diagram.nodes) {
    const key = node.subgraphId && diagram.subgraphs.some((s) => s.id === node.subgraphId) ? node.subgraphId : undefined;
    const list = nodesBySubgraph.get(key) ?? [];
    list.push(node);
    nodesBySubgraph.set(key, list);
  }

  // Emit top-level nodes first
  const topNodes = nodesBySubgraph.get(undefined) ?? [];
  for (const node of topNodes) {
    lines.push(formatNodeLine(node, '  '));
  }

  // Recursively emit subgraphs
  const emitSubgraph = (sg: DiagramSubgraph, depth: number) => {
    const indent = '  '.repeat(depth);
    const sgId = sanitizeId(sg.id);
    const title = escapeMermaidLabel(sg.title);
    lines.push(`${indent}subgraph ${sgId} ["${title}"]`);
    if (sg.direction) {
      lines.push(`${indent}  direction ${sg.direction}`);
    }
    const ownNodes = nodesBySubgraph.get(sg.id) ?? [];
    for (const node of ownNodes) {
      lines.push(formatNodeLine(node, `${indent}  `));
    }
    const childSubgraphs = subgraphsByParent.get(sg.id) ?? [];
    for (const child of childSubgraphs) {
      emitSubgraph(child, depth + 1);
    }
    lines.push(`${indent}end`);
  };

  for (const rootSg of subgraphsByParent.get(undefined) ?? []) {
    emitSubgraph(rootSg, 1);
  }

  // A plain Mermaid viewer sees a labelled rectangle.
  for (const node of diagram.nodes) {
    if (node.shape === 'actor') lines.push(`  %% @actor ${sanitizeId(node.id)}`);
  }

  // Emit edges
  if (diagram.edges.length > 0) {
    lines.push('');
    for (const edge of diagram.edges) {
      const src = sanitizeId(edge.source);
      const tgt = sanitizeId(edge.target);
      const spec = EDGE_MAP[edge.kind] ?? EDGE_MAP.solid;
      // Mermaid ignores the directive and draws a regular dashed arrow.
      if (edge.kind === 'dependency') lines.push('  %% @dependency');
      const trimmedLabel = edge.label?.trim();
      if (trimmedLabel) {
        const safeLabel = trimmedLabel.replace(/"/g, '&quot;').replace(/\|/g, '/').replace(/\r?\n/g, '<br/>');
        lines.push(`  ${src} ${spec.mermaidToken}|"${safeLabel}"| ${tgt}`);
      } else {
        lines.push(`  ${src} ${spec.mermaidToken} ${tgt}`);
      }
    }
  }

  // Emit one classDef per colour actually used (class name = plain colour name)
  if (includeStyles) {
    const usedColors = new Set<ColorName>();
    for (const node of diagram.nodes) {
      if (node.color && node.color !== 'gray') {
        usedColors.add(node.color);
      }
    }
    const styleLines: string[] = [];
    for (const color of COLOR_NAMES) {
      if (!usedColors.has(color)) continue;
      const c = COLOR_MAP[color];
      styleLines.push(
        `  classDef ${color} fill:${c.mermaidFill},stroke:${c.mermaidStroke},color:${c.mermaidColor},stroke-width:1.5px`
      );
    }
    for (const sg of diagram.subgraphs) {
      const c = COLOR_MAP[sg.color] ?? COLOR_MAP.gray;
      const dash = sg.dashed ? ',stroke-dasharray: 5 4' : '';
      styleLines.push(`  style ${sanitizeId(sg.id)} fill:${c.mermaidFill},stroke:${c.mermaidStroke}${dash}`);
    }
    if (styleLines.length > 0) {
      lines.push('');
      lines.push(...styleLines);
    }
  }

  return lines;
}
