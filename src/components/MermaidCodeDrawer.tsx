import React, { useEffect, useState } from 'react';
import { Check, Copy, Play } from 'lucide-react';
import { parseMermaidToDiagram } from '../mermaid/parser';
import { serializeDiagramToMermaid } from '../mermaid/serializer';
import type { ColorKey, DiagramData } from '../types/model';

interface MermaidCodeDrawerProps {
  diagram: DiagramData;
  /** Workspace default colour key, written into the code for the colours this diagram uses */
  colorKey?: ColorKey;
  /** Applies the parsed diagram; returns any extra warnings to show */
  onApply: (next: DiagramData) => string[] | void;
}

export const MermaidCodeDrawer: React.FC<MermaidCodeDrawerProps> = ({ diagram, colorKey, onApply }) => {
  const [showPositions, setShowPositions] = useState(true);
  const generated = serializeDiagramToMermaid(diagram, {
    includeStyles: true,
    includePositions: showPositions,
    colorKey,
  });
  const [draft, setDraft] = useState(generated);
  const [dirty, setDirty] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  // Sync generated code into textarea whenever canvas changes and user isn't mid-edit
  useEffect(() => {
    if (!dirty) setDraft(generated);
  }, [generated, dirty]);

  const applyDraft = () => {
    const res = parseMermaidToDiagram(draft, diagram);
    if (res.diagram.sequence && res.warnings.length) {
      setWarnings(res.warnings);
      return;
    }
    const extra = onApply(res.diagram) ?? [];
    setWarnings([...res.warnings, ...extra]);
    setDirty(false);
  };

  const copyCode = async (fenced: boolean) => {
    const payload = fenced ? '```mermaid\n' + generated + '\n```' : generated;
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="mermaid-drawer">
      <div className="mermaid-drawer-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <strong style={{ fontSize: 11.5 }}>Mermaid Source</strong>
          <label
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, cursor: 'pointer', color: 'var(--text-muted)' }}
            title="Include exact positions as %% @pos / %% @sg comments (valid Mermaid, editable)"
          >
            <input
              type="checkbox"
              checked={showPositions}
              onChange={(e) => {
                setShowPositions(e.target.checked);
                setDirty(false);
              }}
            />
            <code>@pos</code>
          </label>
          {dirty && (
            <span style={{ fontSize: 11, color: 'var(--accent)' }}>unsynced edits</span>
          )}
          {warnings.length > 0 && (
            <span style={{ fontSize: 11, color: 'var(--danger)' }} title={warnings.join('\n')}>
              {warnings.length} warning{warnings.length > 1 ? 's' : ''}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {dirty && (
            <button type="button" className="btn btn-sm btn-primary" onClick={applyDraft}>
              <Play size={11} /> Sync to Canvas
            </button>
          )}
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => copyCode(false)}>
            {copied ? <Check size={12} /> : <Copy size={12} />}
            {copied ? 'Copied' : 'Copy .mmd'}
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => copyCode(true)}>
            Copy MD fence
          </button>
        </div>
      </div>

      <textarea
        className="mermaid-code-area scroller"
        spellCheck={false}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setDirty(true);
          setWarnings([]);
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && dirty) {
            e.preventDefault();
            applyDraft();
          }
        }}
      />
    </div>
  );
};
