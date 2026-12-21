import { buildArrowSvgNode } from '../utils/visualTokens';
import { sequenceTokens } from '../mermaid/sequence';
import { NestMenu, type NestKind } from './NestMenu';
import React from 'react';
import {
  ArrowDownRight,
  ArrowLeftRight,
  Copy,
  Group,
  Maximize2,
  Shrink,
  Trash2,
} from 'lucide-react';
import { COLOR_SPECS, EDGE_SPECS, SHAPE_MAP, SHAPE_SPECS } from '../grammar/visualGrammar';
import type { ColorName, DiagramData, EdgeKind, NodeShape, PageItem } from '../types/model';
import type { SelectionState } from './DiagramCanvas';
import { ShapeMiniIcon } from './ShapeSvg';

interface DiagramInspectorProps {
  diagram: DiagramData;
  /** The colour key in effect: this diagram's entries over the workspace default */
  legend: DiagramData['legend'];
  selection: SelectionState;
  pages: PageItem[];
  currentPageId: string;
  onChange: (updater: (prev: DiagramData) => DiagramData) => void;
  onSelect: (next: SelectionState) => void;
  onDrillDown: (pageId: string, newPane: boolean) => void;
  onCreateAndLinkDrillDown: (
    target: { kind: 'node'; id: string } | { kind: 'subgraph'; id: string },
    opts?: { newPane?: boolean; collapse?: boolean; destination?: NestKind }
  ) => void;
  onDuplicateSelected: () => void;
}

/** Colour picker: plain colour names; the hint is this diagram's key, else a common use. */
const ColorSwatches: React.FC<{
  value?: ColorName;
  legend?: DiagramData['legend'];
  onPick: (color: ColorName) => void;
}> = ({ value, legend, onPick }) => (
  <div className="swatch-row">
    {COLOR_SPECS.map((c) => (
      <button
        key={c.id}
        type="button"
        className={`swatch-btn${value === c.id ? ' active' : ''}`}
        title={legend?.[c.id] ? `${c.id} (in this diagram: ${legend[c.id]})` : `${c.id}: ${c.suggestion}`}
        onClick={() => onPick(c.id)}
      >
        <span className="swatch-dot" style={{ background: c.fill, borderColor: c.stroke }} />
        <span className="swatch-btn-name">{c.id}</span>
      </button>
    ))}
  </div>
);

const colorMeaning = (legend: DiagramData['legend'], color: ColorName) =>
  legend?.[color] ? (
    <span className="inspector-meaning" title={`In this diagram ${color} means: ${legend[color]}`}>
      = {legend[color]}
    </span>
  ) : null;

export const DiagramInspector: React.FC<DiagramInspectorProps> = ({
  diagram,
  legend,
  selection,
  pages,
  currentPageId,
  onChange,
  onSelect,
  onDrillDown,
  onCreateAndLinkDrillDown,
  onDuplicateSelected,
}) => {
  if (selection.kind === 'none') {
    return null;
  }

  // Single Node Inspector
  if (selection.kind === 'nodes' && selection.ids.length === 1) {
    const node = diagram.nodes.find((n) => n.id === selection.ids[0]);
    if (!node) return null;

    const patchNode = (patch: Partial<typeof node>) => {
      onChange((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => (n.id === node.id ? { ...n, ...patch } : n)),
      }));
    };

    return (
      <aside className="diagram-inspector scroller">
        <div className="inspector-head">
          <span>Node · {node.id}</span>
          <div style={{ display: 'flex', gap: 2 }}>
            <button type="button" className="icon-btn" title="Duplicate (Cmd+D)" onClick={onDuplicateSelected}>
              <Copy size={13} />
            </button>
            <button
              type="button"
              className="icon-btn danger"
              title="Delete node"
              onClick={() => {
                onChange((prev) => ({
                  ...prev,
                  nodes: prev.nodes.filter((n) => n.id !== node.id),
                  edges: prev.edges.filter((e) => e.source !== node.id && e.target !== node.id),
                }));
                onSelect({ kind: 'none' });
              }}
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>

        <div className="inspector-field">
          <label className="inspector-label">Label</label>
          <input
            className="inspector-input"
            value={node.label}
            onChange={(e) => patchNode({ label: e.target.value })}
          />
        </div>

        <div className="inspector-field">
          <label className="inspector-label">
            <span>Shape</span>
            <span style={{ fontWeight: 400 }}>
              {SHAPE_MAP[node.shape]?.name} · {SHAPE_MAP[node.shape]?.geometry}
            </span>
          </label>
          <div className="shape-grid">
            {SHAPE_SPECS.filter(s => !diagram.sequence || s.id === 'actor' || s.id === 'rect').map((s) => (
              <button
                key={s.id}
                type="button"
                className={`shape-chip${node.shape === s.id ? ' active' : ''}`}
                title={s.id === 'actor' ? 'Actor (%% @actor id): ' + s.meaning : `${s.name} (${s.geometry}, ${s.mermaidOpen}…${s.mermaidClose}): ${s.meaning}`}
                onClick={() =>
                  patchNode({
                    shape: s.id as NodeShape,
                    width: s.id === 'circle' || s.id === 'double-circle' ? Math.max(84, Math.min(node.width, 108)) : node.width,
                    height: s.id === 'circle' || s.id === 'double-circle' ? Math.max(84, Math.min(node.width, 108)) : s.defaultHeight,
                  })
                }
              >
                <ShapeMiniIcon shape={s.id} />
                <span>{s.name}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="inspector-field">
          <label className="inspector-label">
            <span>Color</span>
            {colorMeaning(legend, node.color)}
          </label>
          <ColorSwatches value={node.color} legend={legend} onPick={(color) => patchNode({ color })} />
        </div>

        <div className="inspector-field">
          <label className="inspector-label">Drill-Down Page</label>
          <select
            className="inspector-select"
            value={node.drillDownPageId ?? ''}
            onChange={(e) => patchNode({ drillDownPageId: e.target.value || undefined })}
          >
            <option value="">None</option>
            {pages
              .filter((p) => p.id !== currentPageId)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
          </select>
          <div style={{ display: 'flex', gap: 5, marginTop: 3 }}>
            {node.drillDownPageId ? (
              <>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  style={{ flex: 1 }}
                  onClick={() => onDrillDown(node.drillDownPageId!, false)}
                >
                  <ArrowDownRight size={13} /> Drill Down
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  title="Open drill-down in new pane"
                  onClick={() => onDrillDown(node.drillDownPageId!, true)}
                >
                  Split
                </button>
              </>
            ) : (
              <NestMenu onChoose={destination => onCreateAndLinkDrillDown({ kind: 'node', id: node.id }, { destination })} />
            )}
          </div>
        </div>

        {diagram.subgraphs.length > 0 && (
          <div className="inspector-field">
            <label className="inspector-label">Subgraph</label>
            <select
              className="inspector-select"
              value={node.subgraphId ?? ''}
              onChange={(e) => patchNode({ subgraphId: e.target.value || undefined })}
            >
              <option value="">None (top-level)</option>
              {diagram.subgraphs.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="inspector-field">
          <label className="inspector-label">Position & Size</label>
          <div className="coords-grid">
            <div className="coord-box">
              <span>X</span>
              <input
                type="number"
                value={Math.round(node.x)}
                onChange={(e) => patchNode({ x: Number(e.target.value) || 0 })}
              />
            </div>
            <div className="coord-box">
              <span>Y</span>
              <input
                type="number"
                value={Math.round(node.y)}
                onChange={(e) => patchNode({ y: Number(e.target.value) || 0 })}
              />
            </div>
            <div className="coord-box">
              <span>W</span>
              <input
                type="number"
                value={Math.round(node.width)}
                onChange={(e) => patchNode({ width: Math.max(60, Number(e.target.value) || 60) })}
              />
            </div>
            <div className="coord-box">
              <span>H</span>
              <input
                type="number"
                value={Math.round(node.height)}
                onChange={(e) => patchNode({ height: Math.max(36, Number(e.target.value) || 36) })}
              />
            </div>
          </div>
        </div>
      </aside>
    );
  }

  // Multi-Node Batch Inspector
  if (selection.kind === 'nodes' && selection.ids.length > 1) {
    const idSet = new Set(selection.ids);
    const batchPatch = (patch: { shape?: NodeShape; color?: ColorName }) => {
      onChange((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => (idSet.has(n.id) ? { ...n, ...patch } : n)),
      }));
    };

    return (
      <aside className="diagram-inspector scroller">
        <div className="inspector-head">
          <span>{selection.ids.length} Nodes</span>
          <button type="button" className="icon-btn" title="Duplicate" onClick={onDuplicateSelected}>
            <Copy size={13} />
          </button>
        </div>
        <div className="inspector-field">
          <label className="inspector-label">Color (all selected)</label>
          <ColorSwatches legend={legend} onPick={(color) => batchPatch({ color })} />
        </div>
        <div className="inspector-field">
          <label className="inspector-label">Shape (all selected)</label>
          <div className="shape-grid">
            {SHAPE_SPECS.filter(s => !diagram.sequence || s.id === 'actor' || s.id === 'rect').map((s) => (
              <button
                key={s.id}
                type="button"
                className="shape-chip"
                title={`${s.name} (${s.geometry}): ${s.meaning}`}
                onClick={() => batchPatch({ shape: s.id })}
              >
                <ShapeMiniIcon shape={s.id} />
                <span>{s.name}</span>
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => {
            const selNodes = diagram.nodes.filter((n) => idSet.has(n.id));
            const minX = Math.min(...selNodes.map((n) => n.x));
            const minY = Math.min(...selNodes.map((n) => n.y));
            const maxX = Math.max(...selNodes.map((n) => n.x + n.width));
            const maxY = Math.max(...selNodes.map((n) => n.y + n.height));
            const sgId = `sg_${crypto.randomUUID().slice(0, 5)}`;
            onChange((prev) => ({
              ...prev,
              subgraphs: [
                ...prev.subgraphs,
                {
                  id: sgId,
                  title: 'Group',
                  color: 'gray',
                  x: Math.round(minX - 24),
                  y: Math.round(minY - 40),
                  width: Math.max(180, Math.round(maxX - minX + 48)),
                  height: Math.max(120, Math.round(maxY - minY + 64)),
                },
              ],
              nodes: prev.nodes.map((n) => (idSet.has(n.id) ? { ...n, subgraphId: sgId } : n)),
            }));
            onSelect({ kind: 'subgraph', id: sgId });
          }}
        >
          <Group size={13} /> Wrap in Subgraph
        </button>
      </aside>
    );
  }

  // Edge Inspector
  if (selection.kind === 'edge') {
    const edge = diagram.edges.find((e) => e.id === selection.id);
    if (!edge) return null;

    const index = diagram.edges.indexOf(edge);
    const move = (by: number) => onChange(prev => {
      const edges = [...prev.edges];
      const from = edges.findIndex(e => e.id === edge.id);
      if (from < 0 || !edges[from + by]) return prev;
      [edges[from], edges[from + by]] = [edges[from + by], edges[from]];
      return { ...prev, edges };
    });
    const patchEdge = (patch: Partial<typeof edge>) => {
      onChange((prev) => ({
        ...prev,
        edges: prev.edges.map((e) => (e.id === edge.id ? { ...e, ...patch } : e)),
      }));
    };

    return (
      <aside className="diagram-inspector scroller">
        <div className="inspector-head">
          <span>{diagram.sequence ? 'Message ' + (index + 1) : 'Edge'}</span>
          <div style={{ display: 'flex', gap: 2 }}>
            <button
              type="button"
              className="icon-btn"
              title="Reverse direction"
              onClick={() => patchEdge({ source: edge.target, target: edge.source })}
            >
              <ArrowLeftRight size={13} />
            </button>
            <button
              type="button"
              className="icon-btn danger"
              title="Delete edge"
              onClick={() => {
                onChange((prev) => ({
                  ...prev,
                  edges: prev.edges.filter((e) => e.id !== edge.id),
                }));
                onSelect({ kind: 'none' });
              }}
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>

        <div className="inspector-field">
          <label className="inspector-label">Label</label>
          <input
            className="inspector-input"
            placeholder="e.g. gRPC, async, valid"
            value={edge.label ?? ''}
            onChange={(e) => patchEdge({ label: e.target.value || undefined })}
          />
        </div>

        {diagram.sequence && (
          <div className="inspector-field">
            <label className="inspector-label">Message order</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="shape-chip" disabled={!index} onClick={() => move(-1)}>Earlier</button>
              <button type="button" className="shape-chip" disabled={index === diagram.edges.length - 1} onClick={() => move(1)}>Later</button>
            </div>
          </div>
        )}
        <div className="inspector-field">
          <label className="inspector-label">Connector Type</label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {EDGE_SPECS.filter(spec => !diagram.sequence || sequenceTokens[spec.id]).map((spec) => (
              <button
                key={spec.id}
                type="button"
                className={`shape-chip${edge.kind === spec.id ? ' active' : ''}`}
                title={spec.meaning}
                onClick={() => patchEdge({ kind: spec.id as EdgeKind })}
                style={{ justifyContent: 'space-between', padding: '5px 8px' }}
              >
                {!diagram.sequence && (
                  <span ref={el => { if (el && !el.firstChild) el.append(buildArrowSvgNode(spec.id)); }} />
                )}
                <span style={{ flex: 1 }}>{spec.name}</span>
                {spec.id !== 'dependency' && (
                  <code style={{ fontFamily: 'var(--font-mono)', fontSize: 11, opacity: 0.8 }}>
                    {diagram.sequence ? sequenceTokens[spec.id] : spec.mermaidToken}
                  </code>
                )}
              </button>
            ))}
          </div>
        </div>
      </aside>
    );
  }

  // Subgraph Inspector
  if (selection.kind === 'subgraph') {
    const sg = diagram.subgraphs.find((s) => s.id === selection.id);
    if (!sg) return null;

    const patchSg = (patch: Partial<typeof sg>) => {
      onChange((prev) => ({
        ...prev,
        subgraphs: prev.subgraphs.map((s) => (s.id === sg.id ? { ...s, ...patch } : s)),
      }));
    };

    const fitToMembers = () => {
      const members = diagram.nodes.filter((n) => n.subgraphId === sg.id);
      if (members.length === 0) return;
      const minX = Math.min(...members.map((n) => n.x));
      const minY = Math.min(...members.map((n) => n.y));
      const maxX = Math.max(...members.map((n) => n.x + n.width));
      const maxY = Math.max(...members.map((n) => n.y + n.height));
      patchSg({
        x: Math.round(minX - 24),
        y: Math.round(minY - 40),
        width: Math.max(180, Math.round(maxX - minX + 48)),
        height: Math.max(120, Math.round(maxY - minY + 64)),
      });
    };

    return (
      <aside className="diagram-inspector scroller">
        <div className="inspector-head">
          <span>Subgraph</span>
          <div style={{ display: 'flex', gap: 2 }}>
            <button type="button" className="icon-btn" title="Fit around member nodes" onClick={fitToMembers}>
              <Maximize2 size={13} />
            </button>
            <button
              type="button"
              className="icon-btn danger"
              title="Ungroup / Delete subgraph"
              onClick={() => {
                onChange((prev) => ({
                  ...prev,
                  subgraphs: prev.subgraphs.filter((s) => s.id !== sg.id),
                  nodes: prev.nodes.map((n) => (n.subgraphId === sg.id ? { ...n, subgraphId: sg.parentId } : n)),
                }));
                onSelect({ kind: 'none' });
              }}
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>

        <div className="inspector-field">
          <label className="inspector-label">Title</label>
          <input
            className="inspector-input"
            value={sg.title}
            onChange={(e) => patchSg({ title: e.target.value })}
          />
        </div>

        <div className="inspector-field">
          <label className="inspector-label">
            <span>Color</span>
            {colorMeaning(legend, sg.color)}
          </label>
          <ColorSwatches value={sg.color} legend={legend} onPick={(color) => patchSg({ color })} />
          <label className="inspector-check" title="Dashed = a looser grouping (outside your control, optional, planned)">
            <input
              type="checkbox"
              checked={Boolean(sg.dashed)}
              onChange={(e) => patchSg({ dashed: e.target.checked || undefined })}
            />
            Dashed border
          </label>
          {!sg.parentId && (
            <label className="inspector-check" title="Use Auto-layout to align lanes into rows (LR) or columns (TD)">
              <input type="checkbox" checked={Boolean(sg.lane)}
                onChange={e => patchSg({ lane: e.target.checked || undefined })} />
              Swimlane
            </label>
          )}
        </div>

        <div className="inspector-field">
          <label className="inspector-label">Drill-Down Page</label>
          <select
            className="inspector-select"
            value={sg.drillDownPageId ?? ''}
            onChange={(e) => patchSg({ drillDownPageId: e.target.value || undefined })}
          >
            <option value="">None</option>
            {pages
              .filter((p) => p.id !== currentPageId)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
          </select>
          <div style={{ display: 'flex', gap: 5, marginTop: 3 }}>
            {sg.drillDownPageId ? (
              <>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  style={{ flex: 1 }}
                  onClick={() => onDrillDown(sg.drillDownPageId!, false)}
                >
                  <ArrowDownRight size={13} /> Drill Down
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onDrillDown(sg.drillDownPageId!, true)}
                >
                  Split
                </button>
              </>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, width: '100%' }}>
                <NestMenu onChoose={destination => onCreateAndLinkDrillDown({ kind: 'subgraph', id: sg.id }, { destination })} />
                <button
                  type="button"
                  className="btn btn-sm"
                  title="Moves everything in this subgraph to a child page and leaves one linked node here"
                  onClick={() => onCreateAndLinkDrillDown({ kind: 'subgraph', id: sg.id }, { collapse: true })}
                >
                  <Shrink size={13} /> Collapse into one node
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="inspector-field">
          <label className="inspector-label">Bounds</label>
          <div className="coords-grid">
            <div className="coord-box">
              <span>X</span>
              <input type="number" value={Math.round(sg.x)} onChange={(e) => patchSg({ x: Number(e.target.value) || 0 })} />
            </div>
            <div className="coord-box">
              <span>Y</span>
              <input type="number" value={Math.round(sg.y)} onChange={(e) => patchSg({ y: Number(e.target.value) || 0 })} />
            </div>
            <div className="coord-box">
              <span>W</span>
              <input type="number" value={Math.round(sg.width)} onChange={(e) => patchSg({ width: Math.max(140, Number(e.target.value) || 140) })} />
            </div>
            <div className="coord-box">
              <span>H</span>
              <input type="number" value={Math.round(sg.height)} onChange={(e) => patchSg({ height: Math.max(100, Number(e.target.value) || 100) })} />
            </div>
          </div>
        </div>
      </aside>
    );
  }

  return null;
};
