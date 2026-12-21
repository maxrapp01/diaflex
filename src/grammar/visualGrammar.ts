import { mapDiagrams } from '../utils/sketchTabs';
import type { ColorKey, ColorName, DiagramData, EdgeKind, NodeShape, PageItem } from '../types/model';
import { mapLeafBlocks } from '../utils/pageBlocks';

export interface ShapeSpec {
  id: NodeShape;
  /** Semantic role name (e.g. "Process", "Batch / Job") */
  name: string;
  /** Plain geometric shape name so it's easy to refer to visually (e.g. "Inverted trapezoid") */
  geometry: string;
  category: 'Core' | 'Data & I/O' | 'Control & Events' | 'Operations';
  meaning: string;
  convention: string;
  mermaidOpen: string;
  mermaidClose: string;
  defaultWidth: number;
  defaultHeight: number;
}

export const SHAPE_SPECS: ShapeSpec[] = [
  {
    id: 'rect',
    name: 'Process',
    geometry: 'Rectangle',
    category: 'Core',
    meaning: 'Compute step, service, handler, or transformation',
    convention: 'ISO 5807 Process / C4 Component',
    mermaidOpen: '["',
    mermaidClose: '"]',
    defaultWidth: 164,
    defaultHeight: 54,
  },
  {
    id: 'rounded',
    name: 'Activity',
    geometry: 'Rounded rectangle',
    category: 'Core',
    meaning: 'Lifecycle state, UI view, or soft action',
    convention: 'UML Activity / State node',
    mermaidOpen: '("',
    mermaidClose: '")',
    defaultWidth: 164,
    defaultHeight: 54,
  },
  {
    id: 'actor',
    name: 'Actor',
    geometry: 'Person card',
    category: 'Core',
    meaning: 'Person or role interacting with the system',
    convention: 'Diaflex actor',
    mermaidOpen: '["',
    mermaidClose: '"]',
    defaultWidth: 164,
    defaultHeight: 58,
  },
  {
    id: 'stadium',
    name: 'Terminal',
    geometry: 'Stadium (pill)',
    category: 'Core',
    meaning: 'Entry point, trigger, or terminal end state',
    convention: 'ISO 5807 Terminator',
    mermaidOpen: '(["',
    mermaidClose: '"])',
    defaultWidth: 156,
    defaultHeight: 48,
  },
  {
    id: 'subroutine',
    name: 'Subprocess',
    geometry: 'Double-bordered rectangle',
    category: 'Core',
    meaning: 'Encapsulated subsystem, natural drill-down target',
    convention: 'ISO 5807 Predefined Process',
    mermaidOpen: '[["',
    mermaidClose: '"]]',
    defaultWidth: 176,
    defaultHeight: 56,
  },
  {
    id: 'cylinder',
    name: 'Data Store',
    geometry: 'Cylinder',
    category: 'Data & I/O',
    meaning: 'Database, object store, cache, queue, or ledger',
    convention: 'ISO 5807 Magnetic Disk / C4 Database',
    mermaidOpen: '[("',
    mermaidClose: '")]',
    defaultWidth: 150,
    defaultHeight: 68,
  },
  {
    id: 'parallelogram',
    name: 'Input',
    geometry: 'Parallelogram (right-leaning)',
    category: 'Data & I/O',
    meaning: 'Incoming payload, API request, stream ingestion, user input',
    convention: 'ISO 5807 Input/Output (lean right)',
    mermaidOpen: '[/"',
    mermaidClose: '"/]',
    defaultWidth: 170,
    defaultHeight: 54,
  },
  {
    id: 'parallelogram-alt',
    name: 'Output',
    geometry: 'Parallelogram (left-leaning)',
    category: 'Data & I/O',
    meaning: 'Emitted artifact, webhook response, report, export',
    convention: 'Diaflex I/O distinction (lean left)',
    mermaidOpen: '[\\"',
    mermaidClose: '"\\]',
    defaultWidth: 170,
    defaultHeight: 54,
  },
  {
    id: 'diamond',
    name: 'Decision',
    geometry: 'Diamond',
    category: 'Control & Events',
    meaning: 'Boolean branch, router, condition, or feature gate',
    convention: 'ISO 5807 Decision',
    mermaidOpen: '{"',
    mermaidClose: '"}',
    defaultWidth: 148,
    defaultHeight: 82,
  },
  {
    id: 'hexagon',
    name: 'Policy / Prep',
    geometry: 'Hexagon',
    category: 'Control & Events',
    meaning: 'Configuration, auth policy, rate limit, or initialization',
    convention: 'ISO 5807 Preparation',
    mermaidOpen: '{{"',
    mermaidClose: '"}}',
    defaultWidth: 168,
    defaultHeight: 58,
  },
  {
    id: 'circle',
    name: 'Event',
    geometry: 'Circle',
    category: 'Control & Events',
    meaning: 'Domain event, webhook signal, or on-page connector',
    convention: 'BPMN Event / ISO Connector',
    mermaidOpen: '(("',
    mermaidClose: '"))',
    defaultWidth: 92,
    defaultHeight: 92,
  },
  {
    id: 'double-circle',
    name: 'Barrier / Stop',
    geometry: 'Double circle',
    category: 'Control & Events',
    meaning: 'Hard stop, SLA breach, terminal event, or sync barrier',
    convention: 'BPMN End Event / State Final',
    mermaidOpen: '((("',
    mermaidClose: '")))',
    defaultWidth: 96,
    defaultHeight: 96,
  },
  {
    id: 'trapezoid',
    name: 'Manual Op',
    geometry: 'Trapezoid',
    category: 'Operations',
    meaning: 'Human review, approval gate, or manual ops intervention',
    convention: 'ISO 5807 Manual Operation',
    mermaidOpen: '[/"',
    mermaidClose: '"\\]',
    defaultWidth: 172,
    defaultHeight: 54,
  },
  {
    id: 'trapezoid-alt',
    name: 'Batch / Job',
    geometry: 'Inverted trapezoid',
    category: 'Operations',
    meaning: 'Scheduled worker, ETL transform, or build compilation',
    convention: 'Diaflex Automated Batch',
    mermaidOpen: '[\\"',
    mermaidClose: '"/]',
    defaultWidth: 172,
    defaultHeight: 54,
  },
  {
    id: 'asymmetric',
    name: 'Signal / Flag',
    geometry: 'Flag (notched)',
    category: 'Operations',
    meaning: 'Broadcast notification, feature flag, or outgoing alert',
    convention: 'UML Send Signal',
    mermaidOpen: '>"',
    mermaidClose: '"]',
    defaultWidth: 166,
    defaultHeight: 52,
  },
];

export const SHAPE_MAP: Record<NodeShape, ShapeSpec> = Object.fromEntries(
  SHAPE_SPECS.map((s) => [s.id, s])
) as Record<NodeShape, ShapeSpec>;

export interface EdgeSpec {
  id: EdgeKind;
  name: string;
  mermaidToken: string;
  meaning: string;
  strokeDasharray?: string;
  strokeWidth: number;
  startMarker?: 'arrow';
  endMarker?: 'arrow' | 'dependency' | 'circle' | 'cross';
}

export const EDGE_SPECS: EdgeSpec[] = [
  {
    id: 'solid',
    name: 'Sync Flow',
    mermaidToken: '-->',
    meaning: 'Direct synchronous call or primary control flow',
    strokeWidth: 1.75,
    endMarker: 'arrow',
  },
  {
    id: 'dashed',
    name: 'Async / Event',
    mermaidToken: '-.->',
    meaning: 'Asynchronous message, event, or optional path',
    strokeDasharray: '5 4.5',
    strokeWidth: 1.75,
    endMarker: 'arrow',
  },
  {
    id: 'dependency',
    name: 'Dependency',
    mermaidToken: '-.->',
    meaning: 'Points from a component to the provider it needs',
    strokeDasharray: '6 4',
    strokeWidth: 1.75,
    endMarker: 'dependency',
  },
  {
    id: 'thick',
    name: 'Hot Path / Data',
    mermaidToken: '==>',
    meaning: 'High-throughput stream, critical path, or main payload',
    strokeWidth: 3.2,
    endMarker: 'arrow',
  },
  {
    id: 'bidirectional',
    name: 'Duplex Sync',
    mermaidToken: '<-->',
    meaning: 'Two-way protocol, request-response, or state sync',
    strokeWidth: 1.75,
    startMarker: 'arrow',
    endMarker: 'arrow',
  },
  {
    id: 'circle',
    name: 'Observe / Ref',
    mermaidToken: '--o',
    meaning: 'Subscription, aggregation, or non-owning dependency',
    strokeWidth: 1.75,
    endMarker: 'circle',
  },
  {
    id: 'cross',
    name: 'Reject / Abort',
    mermaidToken: '--x',
    meaning: 'Error path, blocked request, circuit breaker, or drop',
    strokeWidth: 1.75,
    endMarker: 'cross',
  },
  {
    id: 'open-solid',
    name: 'Association',
    mermaidToken: '---',
    meaning: 'Structural relation or undirected link',
    strokeWidth: 1.75,
  },
  {
    id: 'open-dashed',
    name: 'Trace / Note',
    mermaidToken: '-.-',
    meaning: 'Annotation link, telemetry trace, or soft reference',
    strokeDasharray: '3 4',
    strokeWidth: 1.5,
  },
];

export const EDGE_MAP: Record<EdgeKind, EdgeSpec> = Object.fromEntries(
  EDGE_SPECS.map((e) => [e.id, e])
) as Record<EdgeKind, EdgeSpec>;

/** Keep the author's key order, omitting styles absent from the drawing. */
export function visibleEdgeLegend(diagram: DiagramData) {
  if (!diagram.edgeLegend) return [];
  const used = new Set(diagram.edges.map(edge => edge.kind));
  const result: { spec: EdgeSpec; meaning: string }[] = [];
  for (const [name, meaning] of Object.entries(diagram.edgeLegend)) {
    const kind = name as EdgeKind;
    if (meaning && used.has(kind) && EDGE_MAP[kind]) result.push({ spec: EDGE_MAP[kind], meaning });
  }
  return result;
}

export interface ColorSpec {
  id: ColorName;
  /** Display name (the id capitalised; colours are deliberately just colours) */
  name: string;
  /** Example of what people commonly use it for. A suggestion, never a rule. */
  suggestion: string;
  swatch: string;
  /** CSS values used on the live canvas via light-dark() */
  fill: string;
  stroke: string;
  text: string;
  /** Clean portable hex values emitted into Mermaid classDef */
  mermaidFill: string;
  mermaidStroke: string;
  mermaidColor: string;
}

/**
 * Colour is a free second axis next to shape. Shape answers "what kind of thing is this?"
 * (process, store, decision…). Colour answers one *other* question that you pick per
 * diagram (who owns it, which layer it is in, how healthy it is) and write down in the
 * diagram's colour key. Nothing here ties a colour to a shape.
 */
export const COLOR_SPECS: ColorSpec[] = [
  {
    id: 'gray',
    name: 'Gray',
    suggestion: 'Default: no special meaning, context, or out of scope',
    swatch: '#64748b',
    fill: 'light-dark(#f8fafc, #1c1e24)',
    stroke: 'light-dark(#64748b, #7b8496)',
    text: 'light-dark(#0f172a, #e5e7eb)',
    mermaidFill: '#f8fafc',
    mermaidStroke: '#64748b',
    mermaidColor: '#0f172a',
  },
  {
    id: 'blue',
    name: 'Blue',
    suggestion: 'e.g. ours / the main subject',
    swatch: '#3b82f6',
    fill: 'light-dark(#eff6ff, #14213d)',
    stroke: 'light-dark(#2563eb, #60a5fa)',
    text: 'light-dark(#1e3a8a, #dbeafe)',
    mermaidFill: '#eff6ff',
    mermaidStroke: '#2563eb',
    mermaidColor: '#1e3a8a',
  },
  {
    id: 'teal',
    name: 'Teal',
    suggestion: 'e.g. a second team, layer, or category',
    swatch: '#14b8a6',
    fill: 'light-dark(#f0fdfa, #0f2a2a)',
    stroke: 'light-dark(#0d9488, #2dd4bf)',
    text: 'light-dark(#134e4a, #ccfbf1)',
    mermaidFill: '#f0fdfa',
    mermaidStroke: '#0d9488',
    mermaidColor: '#134e4a',
  },
  {
    id: 'green',
    name: 'Green',
    suggestion: 'e.g. done / healthy / goal',
    swatch: '#22c55e',
    fill: 'light-dark(#f0fdf4, #12291b)',
    stroke: 'light-dark(#16a34a, #4ade80)',
    text: 'light-dark(#14532d, #dcfce7)',
    mermaidFill: '#f0fdf4',
    mermaidStroke: '#16a34a',
    mermaidColor: '#14532d',
  },
  {
    id: 'yellow',
    name: 'Yellow',
    suggestion: 'e.g. in progress / needs attention',
    swatch: '#eab308',
    fill: 'light-dark(#fefce8, #2c2610)',
    stroke: 'light-dark(#ca8a04, #facc15)',
    text: 'light-dark(#713f12, #fef9c3)',
    mermaidFill: '#fefce8',
    mermaidStroke: '#ca8a04',
    mermaidColor: '#713f12',
  },
  {
    id: 'orange',
    name: 'Orange',
    suggestion: 'e.g. a third team, layer, or category',
    swatch: '#f97316',
    fill: 'light-dark(#fff7ed, #2e1c10)',
    stroke: 'light-dark(#ea580c, #fb923c)',
    text: 'light-dark(#7c2d12, #ffedd5)',
    mermaidFill: '#fff7ed',
    mermaidStroke: '#ea580c',
    mermaidColor: '#7c2d12',
  },
  {
    id: 'red',
    name: 'Red',
    suggestion: 'e.g. broken / risky / sensitive',
    swatch: '#ef4444',
    fill: 'light-dark(#fef2f2, #311717)',
    stroke: 'light-dark(#dc2626, #f87171)',
    text: 'light-dark(#7f1d1d, #fee2e2)',
    mermaidFill: '#fef2f2',
    mermaidStroke: '#dc2626',
    mermaidColor: '#7f1d1d',
  },
  {
    id: 'purple',
    name: 'Purple',
    suggestion: 'e.g. third-party / external',
    swatch: '#a855f7',
    fill: 'light-dark(#faf5ff, #271a36)',
    stroke: 'light-dark(#9333ea, #c084fc)',
    text: 'light-dark(#581c87, #f3e8ff)',
    mermaidFill: '#faf5ff',
    mermaidStroke: '#9333ea',
    mermaidColor: '#581c87',
  },
];

export const COLOR_MAP: Record<ColorName, ColorSpec> = Object.fromEntries(
  COLOR_SPECS.map((c) => [c.id, c])
) as Record<ColorName, ColorSpec>;

export const COLOR_NAMES: ColorName[] = COLOR_SPECS.map((c) => c.id);

/**
 * The colour key a diagram actually uses: the workspace default, with the diagram's own
 * entries on top. A diagram overrides one colour at a time; the rest still inherit.
 */
export function effectiveLegend(legend: ColorKey | undefined, workspaceKey: ColorKey | undefined): ColorKey {
  return { ...(workspaceKey ?? {}), ...(legend ?? {}) };
}

/** Drops diagram entries that only repeat the workspace default (so they keep inheriting). */
export function stripInheritedLegend(legend: ColorKey | undefined, workspaceKey: ColorKey | undefined): ColorKey | undefined {
  if (!legend) return undefined;
  const out: ColorKey = {};
  for (const [c, meaning] of Object.entries(legend) as [ColorName, string][]) {
    if (meaning && meaning.trim() !== (workspaceKey?.[c] ?? '').trim()) out[c] = meaning;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Cleans a colour key read from storage or an import: known colours, non-empty meanings. */
export function normalizeColorKey(raw: unknown): ColorKey {
  const out: ColorKey = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const c = normalizeColor(k);
    if (c && typeof v === 'string' && v.trim()) out[c] = v.trim();
  }
  return out;
}

/**
 * Red, green and yellow already read as status to almost everyone (bad / good / in progress).
 * Using them for a team or layer fights that reading, so the key editors nudge (never block).
 */
const STATUS_COLOR_READING: Partial<Record<ColorName, string>> = {
  red: 'broken / risky / rejected',
  green: 'done / healthy / allowed',
  yellow: 'in progress / needs attention',
};

const STATUS_WORDS =
  /\b(done|complete[d]?|finish(ed)?|healthy|ok(ay)?|good|bad|pass(es|ed|ing)?|succe(ss|ssful|eds?|eded)|live|up|down|broken|fail(s|ed|ing|ure)?|errors?|risk[sy]?|danger(ous)?|sensitive|block(s|ed|er)?|reject(s|ed)?|den(y|ied)|allow(s|ed)?|approv(e|ed|al)|warn(ing)?s?|attention|pending|wip|todo|progress|needs?|review|deprecated|legacy|unstable|stable|critical|incidents?|alerts?|outage|degraded|slow|goals?|target|planned|ready|accept(s|ed)?|goes through|unsafe|safe|secure|insecure|invalid|valid|missing|todo|blocked|stuck|late|overdue|on track|at risk|draft|shipped|released|unhealthy|ok|green|red|yellow|amber)\b/i;

/**
 * A soft hint when a status colour is given a meaning that does not read as a status
 * (e.g. red = "Payments team"). Returns undefined when there is nothing to say.
 */
export function statusColorHint(color: ColorName, meaning: string | undefined): string | undefined {
  const reading = STATUS_COLOR_READING[color];
  const text = meaning?.trim();
  if (!reading || !text || STATUS_WORDS.test(text)) return undefined;
  return `Most people read ${color} as a status (${reading}). For a team, layer or category, teal, orange, blue or purple read more clearly.`;
}

/** Class names used before colours were plain colour names. Still accepted on input. */
const LEGACY_COLOR: Record<string, ColorName> = {
  neutral: 'gray',
  muted: 'gray',
  primary: 'blue',
  data: 'teal',
  success: 'green',
  warning: 'yellow',
  danger: 'red',
  accent: 'purple',
  grey: 'gray',
  cyan: 'teal',
  amber: 'yellow',
  violet: 'purple',
  indigo: 'blue',
};

export function normalizeColor(raw: unknown): ColorName | undefined {
  if (typeof raw !== 'string') return undefined;
  const key = raw.trim().toLowerCase();
  if (key in COLOR_MAP) return key as ColorName;
  return LEGACY_COLOR[key];
}

/** Subgraph "roles" from before subgraphs were just a colour plus an optional dashed border. */
const LEGACY_SUBGRAPH_ROLE: Record<string, { color: ColorName; dashed: boolean }> = {
  boundary: { color: 'gray', dashed: false },
  service: { color: 'blue', dashed: false },
  pipeline: { color: 'teal', dashed: false },
  security: { color: 'red', dashed: true },
  external: { color: 'purple', dashed: true },
};

export function legacySubgraphRole(raw: unknown): { color: ColorName; dashed: boolean } | undefined {
  return typeof raw === 'string' ? LEGACY_SUBGRAPH_ROLE[raw.trim().toLowerCase()] : undefined;
}

export interface SubgraphStyle {
  fill: string;
  stroke: string;
  headerBg: string;
  text: string;
}

/** A subgraph is a tinted container in one of the same plain colours nodes use. */
export function subgraphStyle(color: ColorName): SubgraphStyle {
  const c = COLOR_MAP[color] ?? COLOR_MAP.gray;
  return {
    fill: `color-mix(in srgb, ${c.stroke} 7%, transparent)`,
    stroke: c.stroke,
    headerBg: `color-mix(in srgb, ${c.stroke} 18%, transparent)`,
    text: c.text,
  };
}

/** Upgrades diagrams saved with the old colour classes / subgraph roles. Idempotent. */
export function normalizeDiagram(diagram: DiagramData): DiagramData {
  const nodes = diagram.nodes.map((n) => {
    const color = normalizeColor(n.color) ?? 'gray';
    return color === n.color ? n : { ...n, color };
  });
  const subgraphs = diagram.subgraphs.map((s) => {
    const legacy = legacySubgraphRole((s as unknown as { role?: string }).role);
    const color = normalizeColor(s.color) ?? legacy?.color ?? 'gray';
    const dashed = s.dashed ?? legacy?.dashed ?? false;
    if (color === s.color && dashed === Boolean(s.dashed) && !('role' in s)) return s;
    const { role: _role, ...rest } = s as typeof s & { role?: string };
    return { ...rest, color, dashed: dashed || undefined };
  });
  let legend = diagram.legend;
  if (legend) {
    const next: Partial<Record<ColorName, string>> = {};
    for (const [k, v] of Object.entries(legend)) {
      const c = normalizeColor(k);
      if (c && typeof v === 'string' && v.trim()) next[c] = v;
    }
    legend = Object.keys(next).length > 0 ? next : undefined;
  }
  return { ...diagram, nodes, subgraphs, legend };
}

export function normalizePages(pages: Record<string, PageItem>): Record<string, PageItem> {
  const out: Record<string, PageItem> = {};
  for (const [id, page] of Object.entries(pages)) {
    out[id] = {
      ...page,
      blocks: mapLeafBlocks(page.blocks, (b) =>
        mapDiagrams(b, normalizeDiagram)
      ),
    };
  }
  return out;
}
