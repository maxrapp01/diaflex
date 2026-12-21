import { COLOR_SPECS, EDGE_MAP, SHAPE_MAP, legacySubgraphRole, normalizeColor } from '../grammar/visualGrammar';
import type {
  ColorName,
  DiagramData,
  DiagramEdge,
  DiagramNode,
  DiagramSubgraph,
  EdgeKind,
  FlowDirection,
  NodeShape,
} from '../types/model';
import { readOverlay, replaceOverlay } from '../utils/diagramOverlays';
import { layoutSequence, sequenceSource } from './sequence';
import { autoLayoutDiagram } from './layout';
import type { DiagramLayoutMeta } from './serializer';

/** Stroke hex → colour, so plain Mermaid `style sg stroke:#…` lines keep their colour on import. */
const STROKE_HEX_TO_COLOR: Record<string, ColorName> = {
  ...Object.fromEntries(COLOR_SPECS.map((c) => [c.mermaidStroke, c.id])),
  // Hexes exported before the palette used plain colour names
  '#94a3b8': 'gray',
  '#6366f1': 'blue',
  '#4f46e5': 'blue',
  '#0891b2': 'teal',
  '#059669': 'green',
  '#d97706': 'yellow',
  '#e11d48': 'red',
};

function unescapeLabel(raw: string): string {
  let s = raw.trim();
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    s = s.slice(1, -1);
  }
  return s.replace(/&quot;/g, '"').replace(/<br\s*\/?>/gi, '\n');
}

interface ParsedNodeToken {
  id: string;
  label?: string;
  shape?: NodeShape;
  color?: ColorName;
}

/**
 * Parses a single Mermaid node token such as:
 *   A["Process"]:::primary
 *   DB[("Postgres")]
 *   D{"Valid?"}
 *   S(["Start"])
 *   PlainId
 */
function parseNodeToken(rawToken: string): ParsedNodeToken | null {
  let token = rawToken.trim();
  if (!token) return null;

  let color: ColorName | undefined;
  const classMatch = token.match(/:::([a-zA-Z0-9_-]+)$/);
  if (classMatch) {
    color = normalizeColor(classMatch[1]);
    token = token.slice(0, classMatch.index).trim();
  }

  // Match id + shape delimiters (ordered most-specific first!)
  const shapePatterns: Array<{ shape: NodeShape; re: RegExp }> = [
    { shape: 'double-circle', re: /^([a-zA-Z0-9_]+)\(\(\((.+)\)\)\)$/ },
    { shape: 'circle', re: /^([a-zA-Z0-9_]+)\(\((.+)\)\)$/ },
    { shape: 'stadium', re: /^([a-zA-Z0-9_]+)\(\[(.+)\]\)$/ },
    { shape: 'subroutine', re: /^([a-zA-Z0-9_]+)\[\[(.+)\]\]$/ },
    { shape: 'cylinder', re: /^([a-zA-Z0-9_]+)\[\((.+)\)\]$/ },
    { shape: 'hexagon', re: /^([a-zA-Z0-9_]+)\{\{(.+)\}\}$/ },
    { shape: 'parallelogram', re: /^([a-zA-Z0-9_]+)\[\/(.+)\/\]$/ },
    { shape: 'parallelogram-alt', re: /^([a-zA-Z0-9_]+)\[\\(.+)\\\]$/ },
    { shape: 'trapezoid', re: /^([a-zA-Z0-9_]+)\[\/(.+)\\\]$/ },
    { shape: 'trapezoid-alt', re: /^([a-zA-Z0-9_]+)\[\\(.+)\/\]$/ },
    { shape: 'asymmetric', re: /^([a-zA-Z0-9_]+)>(.+)\]$/ },
    { shape: 'diamond', re: /^([a-zA-Z0-9_]+)\{(.+)\}$/ },
    { shape: 'rounded', re: /^([a-zA-Z0-9_]+)\((.+)\)$/ },
    { shape: 'rect', re: /^([a-zA-Z0-9_]+)\[(.+)\]$/ },
  ];

  for (const { shape, re } of shapePatterns) {
    const m = token.match(re);
    if (m) {
      return {
        id: m[1],
        label: unescapeLabel(m[2]),
        shape,
        color,
      };
    }
  }

  // Plain identifier
  if (/^[a-zA-Z0-9_]+$/.test(token)) {
    return { id: token, color };
  }

  return null;
}

const EDGE_REGEX =
  /^(.+?)\s*(<-->|-\.->|==>|-->|--o|--x|-\.-|---)\s*(?:\|([^|]*)\|)?\s*(.+)$/;

function tokenToEdgeKind(tok: string): EdgeKind {
  switch (tok) {
    case '-.->':
      return 'dashed';
    case '==>':
      return 'thick';
    case '<-->':
      return 'bidirectional';
    case '--o':
      return 'circle';
    case '--x':
      return 'cross';
    case '---':
      return 'open-solid';
    case '-.-':
      return 'open-dashed';
    case '-->':
    default:
      return 'solid';
  }
}

export interface ParseResult {
  diagram: DiagramData;
  warnings: string[];
}

/**
 * Parses Mermaid flowchart / graph code into DiagramData.
 * Preserves positions, sizes, and drill-down links from `existing` or `layoutMeta`
 * and runs auto-layout only for newly introduced nodes without saved coordinates.
 */
export function parseMermaidToDiagram(
  source: string,
  existing?: DiagramData,
  layoutMeta?: DiagramLayoutMeta
): ParseResult {
  const warnings: string[] = [];
  if (/^\s*(?:%%[^\n]*\n\s*)*sequenceDiagram\b/.test(source)) {
    const seq = sequenceSource(source, warnings);
    const prior = existing?.sequence ? existing : undefined;
    const parsed = parseMermaidToDiagram(seq.declarations, prior, layoutMeta);
    const placed = new Set(prior?.nodes.map(n => n.id));
    for (const match of source.matchAll(/^\s*%%\s*@pos\s+(\w+)/gmi)) placed.add(match[1]);
    const nodes = parsed.diagram.nodes;
    const diagram = layoutSequence({
      ...parsed.diagram, sequence: { autonumber: seq.autonumber }, edges: seq.edges,
      nodes: nodes.map(n => ({ ...n, width: Math.max(n.width, 168), height: Math.max(n.height, 56) })),
    });
    diagram.nodes = diagram.nodes.map((n, i) => placed.has(n.id) || layoutMeta?.nodes?.[n.id] ? nodes[i] : n);
    return { diagram, warnings: [...warnings, ...parsed.warnings] };
  }
  let direction: FlowDirection = existing?.direction ?? 'LR';

  const existingNodeMap = new Map((existing?.nodes ?? []).map((n) => [n.id, n]));
  const existingSgMap = new Map((existing?.subgraphs ?? []).map((s) => [s.id, s]));

  const nodesMap = new Map<string, DiagramNode>();
  const subgraphsMap = new Map<string, DiagramSubgraph>();
  const edges: DiagramEdge[] = [];
  const pendingClassAssigns: Array<{ ids: string[]; color: ColorName }> = [];
  const sgStack: string[] = [];

  // Inline AI-readable directives parsed from `%% @pos`, `%% @sg`, `%% @drill`, `%% @legend` comments
  const inlinePos = new Map<string, { x: number; y: number; w?: number; h?: number }>();
  const inlineSg = new Map<string, { x: number; y: number; w?: number; h?: number; color?: ColorName; dashed?: boolean }>();
  const drawings: string[] = [];
  const actors = new Set<string>();
  const inlineDrill = new Map<string, string>();
  const legend: Partial<Record<ColorName, string>> = {};
  let sawLegend = false;
  const edgeLegend: Partial<Record<EdgeKind, string>> = {};
  let sawEdgeLegend = false;
  // Once a source states any @drill line, the stated set is authoritative (deleting a line unlinks)
  let sawDrill = false;

  const laneIds = new Set<string>();
  const rawLines = source.split(/\r?\n/);

  // First pass: collect %% @pos / %% @sg / %% @drill directives anywhere in the Mermaid source
  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed.startsWith('%%')) continue;

    const lane = trimmed.match(/^%%\s*@lane\s+([a-zA-Z0-9_]+)$/i);
    if (lane) {
      laneIds.add(lane[1]);
      continue;
    }

    const actor = trimmed.match(/^%%\s*@actor\s+([a-zA-Z0-9_]+)$/i);
    if (actor) {
      actors.add(actor[1]);
      continue;
    }

    const drawing = trimmed.match(/^%%\s*@overlay\s+(.+)$/i);
    if (drawing) {
      drawings.push(drawing[1]);
      continue;
    }

    // %% @pos nodeId x,y [WxH]
    const posMatch = trimmed.match(
      /^%%\s*@pos\s+([a-zA-Z0-9_]+)\s+(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)(?:\s+(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?))?/i
    );
    if (posMatch) {
      inlinePos.set(posMatch[1], {
        x: Math.round(Number(posMatch[2])),
        y: Math.round(Number(posMatch[3])),
        w: posMatch[4] ? Math.round(Number(posMatch[4])) : undefined,
        h: posMatch[5] ? Math.round(Number(posMatch[5])) : undefined,
      });
      continue;
    }

    // %% @sg sgId x,y [WxH] [color=teal] [dashed]   (legacy: role=security)
    const sgMatch = trimmed.match(
      /^%%\s*@sg\s+([a-zA-Z0-9_]+)\s+(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)(?:\s+(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?))?(.*)$/i
    );
    if (sgMatch) {
      const opts = sgMatch[6] ?? '';
      const legacy = legacySubgraphRole(opts.match(/\brole=([a-zA-Z0-9_-]+)/i)?.[1]);
      const color = normalizeColor(opts.match(/\bcolor=([a-zA-Z0-9_-]+)/i)?.[1]) ?? legacy?.color;
      const dashed = /\bdashed\b/i.test(opts) ? true : /\bsolid\b/i.test(opts) ? false : legacy?.dashed;
      inlineSg.set(sgMatch[1], {
        x: Math.round(Number(sgMatch[2])),
        y: Math.round(Number(sgMatch[3])),
        w: sgMatch[4] ? Math.round(Number(sgMatch[4])) : undefined,
        h: sgMatch[5] ? Math.round(Number(sgMatch[5])) : undefined,
        color,
        dashed,
      });
      continue;
    }

    // %% @drill nodeOrSgId <page id | page title>
    const drillMatch = trimmed.match(/^%%\s*@drill\s+([a-zA-Z0-9_]+)\s+(.+)$/i);
    if (drillMatch) {
      sawDrill = true;
      inlineDrill.set(drillMatch[1], drillMatch[2].trim().replace(/^"(.*)"$/, '$1'));
      continue;
    }

    // %% @edgeLegend dashed Optional request
    const arrow = trimmed.match(/^%%\s*@edgeLegend\s+([\w-]+)(?:\s+(.*))?$/i);
    if (arrow) {
      const kind = arrow[1] as EdgeKind;
      if (!Object.hasOwn(EDGE_MAP, kind)) warnings.push('Unknown edge style: ' + kind);
      else {
        sawEdgeLegend = true;
        if (arrow[2]) edgeLegend[kind] = arrow[2].trim();
      }
      continue;
    }

    // %% @legend blue Owned by the Orders team
    const legendMatch = trimmed.match(/^%%\s*@legend\s+([a-zA-Z]+)\s*(.*)$/i);
    if (legendMatch) {
      sawLegend = true;
      const color = normalizeColor(legendMatch[1]);
      const meaning = legendMatch[2].trim();
      if (color && meaning) legend[color] = meaning;
    }
  }

  const ensureNode = (parsed: ParsedNodeToken, currentSgId?: string): DiagramNode => {
    if (actors.has(parsed.id)) parsed.shape = 'actor';
    const prev = nodesMap.get(parsed.id);
    if (prev) {
      if (parsed.label !== undefined) prev.label = parsed.label;
      if (parsed.shape !== undefined) prev.shape = parsed.shape;
      if (parsed.color !== undefined) prev.color = parsed.color;
      if (currentSgId && !prev.subgraphId) prev.subgraphId = currentSgId;
      return prev;
    }

    const old = existingNodeMap.get(parsed.id);
    const meta = layoutMeta?.nodes?.[parsed.id];
    const dirPos = inlinePos.get(parsed.id);
    const shape: NodeShape = parsed.shape ?? old?.shape ?? 'rect';
    const spec = SHAPE_MAP[shape] ?? SHAPE_MAP.rect;

    const node: DiagramNode = {
      id: parsed.id,
      label: parsed.label ?? old?.label ?? parsed.id,
      shape,
      color: parsed.color ?? old?.color ?? 'gray',
      x: dirPos?.x ?? meta?.x ?? old?.x ?? NaN,
      y: dirPos?.y ?? meta?.y ?? old?.y ?? NaN,
      width: dirPos?.w ?? meta?.w ?? old?.width ?? spec.defaultWidth,
      height: dirPos?.h ?? meta?.h ?? old?.height ?? spec.defaultHeight,
      subgraphId: currentSgId ?? old?.subgraphId,
      drillDownPageId: inlineDrill.get(parsed.id) ?? meta?.drill ?? (sawDrill ? undefined : old?.drillDownPageId),
      note: meta?.note ?? old?.note,
    };
    nodesMap.set(parsed.id, node);
    return node;
  };

  // The directive is local to one edge, even for repeated and reciprocal links.
  let dependencyLine = -1;
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i].trim();
    if (/^%%\s*@dependency$/i.test(line)) {
      if (rawLines[i + 1]?.trim().match(EDGE_REGEX)?.[2] === '-.->') dependencyLine = i + 1;
      else warnings.push('Place %% @dependency directly above a -.-> flowchart edge.');
      continue;
    }
    if (!line || line.startsWith('%%')) continue;

    // Header: flowchart LR / graph TD
    const headerMatch = line.match(/^(?:flowchart|graph)\s+(TD|TB|LR|BT|RL)\b/i);
    if (headerMatch) {
      const d = headerMatch[1].toUpperCase();
      direction = (d === 'TB' ? 'TD' : d) as FlowDirection;
      continue;
    }

    // Subgraph direction override
    const dirMatch = line.match(/^direction\s+(TD|TB|LR|BT|RL)\b/i);
    if (dirMatch && sgStack.length > 0) {
      const topSg = subgraphsMap.get(sgStack[sgStack.length - 1]);
      if (topSg) {
        const d = dirMatch[1].toUpperCase();
        topSg.direction = (d === 'TB' ? 'TD' : d) as FlowDirection;
      }
      continue;
    }

    // Subgraph open
    if (/^subgraph\b/i.test(line)) {
      const rest = line.replace(/^subgraph\s+/i, '').trim();
      let sgId = `sg_${subgraphsMap.size + 1}`;
      let title = rest || 'Group';

      const idTitleBracket = rest.match(/^([a-zA-Z0-9_]+)\s*\[(.+)\]$/);
      if (idTitleBracket) {
        sgId = idTitleBracket[1];
        title = unescapeLabel(idTitleBracket[2]);
      } else if (/^".*"$/.test(rest)) {
        title = unescapeLabel(rest);
        sgId = title.toLowerCase().replace(/[^a-z0-9]+/g, '_') || sgId;
      } else if (/^[a-zA-Z0-9_]+$/.test(rest)) {
        sgId = rest;
        title = rest;
      } else {
        title = unescapeLabel(rest);
        sgId = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || sgId;
      }

      const old = existingSgMap.get(sgId);
      const meta = layoutMeta?.subgraphs?.[sgId];
      const metaLegacy = legacySubgraphRole(meta?.role);
      const dirSg = inlineSg.get(sgId);
      const parentId = sgStack.length > 0 ? sgStack[sgStack.length - 1] : undefined;

      subgraphsMap.set(sgId, {
        id: sgId,
        title,
        lane: !parentId && laneIds.has(sgId) || undefined,
        color: dirSg?.color ?? normalizeColor(meta?.color) ?? metaLegacy?.color ?? old?.color ?? 'gray',
        dashed: (dirSg?.dashed ?? meta?.dashed ?? metaLegacy?.dashed ?? old?.dashed) || undefined,
        x: dirSg?.x ?? meta?.x ?? old?.x ?? NaN,
        y: dirSg?.y ?? meta?.y ?? old?.y ?? NaN,
        width: dirSg?.w ?? meta?.w ?? old?.width ?? 280,
        height: dirSg?.h ?? meta?.h ?? old?.height ?? 180,
        parentId,
        drillDownPageId: inlineDrill.get(sgId) ?? meta?.drill ?? (sawDrill ? undefined : old?.drillDownPageId),
      });
      sgStack.push(sgId);
      continue;
    }

    // Subgraph close
    if (line === 'end') {
      sgStack.pop();
      continue;
    }

    // classDef / style / click lines
    if (/^classDef\b/i.test(line) || /^linkStyle\b/i.test(line) || /^click\b/i.test(line)) {
      continue;
    }
    if (/^style\s+/i.test(line)) {
      // Plain Mermaid (no %% @sg directive): infer the subgraph colour from its stroke hex
      const styleMatch = line.match(/^style\s+([a-zA-Z0-9_]+)\s+(.+)$/i);
      if (styleMatch) {
        const sg = subgraphsMap.get(styleMatch[1]);
        if (sg && !inlineSg.get(sg.id)?.color && !layoutMeta?.subgraphs?.[sg.id] && !existingSgMap.has(sg.id)) {
          const css = styleMatch[2].toLowerCase();
          const hex = css.match(/stroke\s*:\s*(#[0-9a-f]{6})/)?.[1];
          if (hex && STROKE_HEX_TO_COLOR[hex]) sg.color = STROKE_HEX_TO_COLOR[hex];
          if (css.includes('stroke-dasharray')) sg.dashed = true;
        }
      }
      continue;
    }

    // class A,B blue
    const classLine = line.match(/^class\s+([a-zA-Z0-9_,\s]+)\s+([a-zA-Z0-9_-]+)$/);
    if (classLine) {
      const ids = classLine[1].split(',').map((s) => s.trim()).filter(Boolean);
      const color = normalizeColor(classLine[2]);
      if (color) {
        pendingClassAssigns.push({ ids, color });
      }
      continue;
    }

    const currentSg = sgStack.length > 0 ? sgStack[sgStack.length - 1] : undefined;

    // Edge line (also handles inline label syntax like A -- label --> B by normalizing first)
    const normalizedLine = line.replace(
      /\s+(--|-\.|==)\s+([^-\n]+?)\s+(-->|-\.->|==>|---)\s+/,
      (_m, _p, lbl, arrow) => ` ${arrow}|"${lbl.trim()}"| `
    );

    const edgeMatch = normalizedLine.match(EDGE_REGEX);
    if (edgeMatch) {
      const leftParsed = parseNodeToken(edgeMatch[1]);
      const rightParsed = parseNodeToken(edgeMatch[4]);
      if (leftParsed && rightParsed) {
        const srcNode = ensureNode(leftParsed, currentSg);
        const tgtNode = ensureNode(rightParsed, currentSg);
        const kind = i === dependencyLine ? 'dependency' : tokenToEdgeKind(edgeMatch[2]);
        const label = edgeMatch[3] ? unescapeLabel(edgeMatch[3]) : undefined;
        edges.push({
          id: `e_${srcNode.id}_${tgtNode.id}_${edges.length + 1}`,
          source: srcNode.id,
          target: tgtNode.id,
          kind,
          label,
        });
        continue;
      }
    }

    // Standalone node declaration
    const nodeParsed = parseNodeToken(line);
    if (nodeParsed) {
      ensureNode(nodeParsed, currentSg);
      continue;
    }

    warnings.push(`Line ${i + 1}: skipped unrecognized syntax "${line.slice(0, 48)}"`);
  }

  for (const assign of pendingClassAssigns) {
    for (const id of assign.ids) {
      const n = nodesMap.get(id);
      if (n) n.color = assign.color;
    }
  }

  const nodes = Array.from(nodesMap.values());
  const subgraphs = Array.from(subgraphsMap.values());

  for (const id of laneIds) {
    const sg = subgraphsMap.get(id);
    if (!sg || sg.parentId) warnings.push(`@lane ${id} requires a top-level subgraph`);
  }
  const needsFullLayout = nodes.every((n) => Number.isNaN(n.x) || Number.isNaN(n.y));
  let result: DiagramData = {
    direction,
    nodes,
    edges,
    subgraphs,
    edgeLegend: sawEdgeLegend ? (Object.keys(edgeLegend).length ? edgeLegend : undefined) : existing?.edgeLegend,
    // Keep the existing colour key unless the source states one
    legend: sawLegend ? (Object.keys(legend).length > 0 ? legend : undefined) : existing?.legend,
  };

  if (needsFullLayout && nodes.length > 0) {
    result = autoLayoutDiagram(result);
  } else {
    // Position only brand-new nodes cleanly near the bottom/right of existing nodes
    const laidOut = autoLayoutDiagram(result);
    const laidMap = new Map(laidOut.nodes.map((n) => [n.id, n]));
    const laidSgMap = new Map(laidOut.subgraphs.map((s) => [s.id, s]));

    for (const n of result.nodes) {
      if (Number.isNaN(n.x) || Number.isNaN(n.y)) {
        const ref = laidMap.get(n.id);
        n.x = ref?.x ?? 80;
        n.y = ref?.y ?? 80;
      }
    }
    for (const s of result.subgraphs) {
      if (Number.isNaN(s.x) || Number.isNaN(s.y)) {
        const ref = laidSgMap.get(s.id);
        s.x = ref?.x ?? 40;
        s.y = ref?.y ?? 40;
        s.width = ref?.width ?? 280;
        s.height = ref?.height ?? 180;
      }
    }
  }

  // Plain Mermaid updates keep drawings on surviving nodes. Explicit [] clears all.
  for (const layer of existing?.overlays ?? []) {
    if ([...nodes, ...subgraphs].some(item => item.id === layer.anchor)) result = replaceOverlay(result, layer);
  }
  for (const raw of drawings) {
    try {
      const value = JSON.parse(raw);
      if (Array.isArray(value) && !value.length) result = { ...result, overlays: undefined };
      else result = replaceOverlay(result, readOverlay(value));
    } catch (error) {
      warnings.push('@overlay: ' + String(error));
    }
  }
  return { diagram: result, warnings };
}
