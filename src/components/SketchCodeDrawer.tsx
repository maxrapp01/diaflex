import React, { useEffect, useState } from 'react';
import { Check, Copy, Play } from 'lucide-react';
import type { SketchData } from '../types/model';
import { hydrateSketchInput, serializeSketchCompactJson } from '../utils/sketchCodec';
import { serializeSketchToExcalidrawJson } from '../utils/sketchExport';

interface SketchCodeDrawerProps {
  sketch: SketchData;
  onApply: (next: SketchData) => void;
}

export const SketchCodeDrawer: React.FC<SketchCodeDrawerProps> = ({ sketch, onApply }) => {
  const [rawMode, setRawMode] = useState(false);
  const generated = rawMode
    ? serializeSketchToExcalidrawJson(sketch)
    : serializeSketchCompactJson(sketch);

  const [draft, setDraft] = useState(generated);
  const [dirty, setDirty] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Sync generated JSON into textarea whenever canvas changes and user isn't mid-edit
  useEffect(() => {
    if (!dirty) setDraft(generated);
  }, [generated, dirty]);

  const applyDraft = async () => {
    setApplying(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await hydrateSketchInput(draft, sketch);
      onApply(res.sketch);
      setDirty(false);
      if (res.warnings.length > 0) {
        setStatusMsg(`${res.warnings.length} warning${res.warnings.length > 1 ? 's' : ''}: ${res.warnings[0]}`);
      } else if (res.mode === 'patch') {
        setStatusMsg('Patch applied in place');
        window.setTimeout(() => setStatusMsg(null), 1800);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid JSON');
    } finally {
      setApplying(false);
    }
  };

  const copyCode = async (fenced: boolean) => {
    const payload = fenced ? '```excalidraw\n' + generated + '\n```' : generated;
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <strong style={{ fontSize: 11.5 }}>Excalidraw Source</strong>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 11,
              cursor: 'pointer',
              color: 'var(--text-muted)',
            }}
            title="Compact (AI) strips Excalidraw boilerplate and collapses labels/bindings. Raw shows full Excalidraw JSON. Both full JSON and { add, update, remove } patches are accepted."
          >
            <input
              type="checkbox"
              checked={rawMode}
              onChange={(e) => {
                setRawMode(e.target.checked);
                setDirty(false);
                setError(null);
              }}
            />
            <span>Raw JSON</span>
          </label>
          {dirty && <span style={{ fontSize: 11, color: 'var(--accent)' }}>unsynced edits</span>}
          {error && (
            <span
              style={{
                fontSize: 11,
                color: 'var(--danger)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={error}
            >
              {error}
            </span>
          )}
          {!error && statusMsg && (
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }} title={statusMsg}>
              {statusMsg}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {dirty && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={applying}
              onClick={applyDraft}
            >
              <Play size={11} /> {applying ? 'Syncing…' : 'Sync to Canvas'}
            </button>
          )}
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => copyCode(false)}>
            {copied ? <Check size={12} /> : <Copy size={12} />}
            {copied ? 'Copied' : 'Copy JSON'}
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => copyCode(true)}>
            Copy MD fence
          </button>
        </div>
      </div>

      <textarea
        className="mermaid-code-area scroller"
        spellCheck={false}
        placeholder='Paste compact Excalidraw JSON ({ "elements": [...] }) or an in-place patch ({ "add": [...], "update": [...], "remove": [...] }) and press Cmd+Enter'
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setDirty(true);
          setError(null);
          setStatusMsg(null);
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && dirty && !applying) {
            e.preventDefault();
            void applyDraft();
          }
        }}
      />
    </div>
  );
};
