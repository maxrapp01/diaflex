import { flattenLeafBlocks } from '../utils/pageBlocks';
import { isCanvas, listCanvasTabs } from '../utils/sketchTabs';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TriangleAlert, X } from 'lucide-react';
import { COLOR_SPECS, statusColorHint } from '../grammar/visualGrammar';
import { useWorkspace } from '../store/workspaceStore';
import type { ColorName } from '../types/model';

interface ColorKeyModalProps {
  open: boolean;
  onClose: () => void;
}

/** One colour's workspace meaning. Saves on blur / Enter, like the on-canvas key. */
const KeyRow: React.FC<{
  color: (typeof COLOR_SPECS)[number];
  meaning: string;
  overrides: number;
  onCommit: (meaning: string) => void;
}> = ({ color, meaning, overrides, onCommit }) => {
  const [draft, setDraft] = useState(meaning);
  useEffect(() => setDraft(meaning), [meaning]);
  const hint = statusColorHint(color.id, draft);
  return (
    <div className="colorkey-row">
      <span className="canvas-legend-dot" style={{ background: color.fill, borderColor: color.stroke }} />
      <span className="colorkey-name">{color.id}</span>
      <input
        className="inspector-input colorkey-input"
        value={draft}
        placeholder={color.suggestion}
        aria-label={`Workspace meaning of ${color.id}`}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft.trim() !== meaning) onCommit(draft.trim());
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
      <span className="colorkey-meta">
        {hint && (
          <span className="canvas-legend-hint" title={hint} aria-label={hint}>
            <TriangleAlert size={12} />
          </span>
        )}
        {overrides > 0 && (
          <span
            className="canvas-legend-tag"
            title={`${overrides} diagram${overrides > 1 ? 's give' : ' gives'} ${color.id} its own meaning`}
          >
            {overrides} override{overrides > 1 ? 's' : ''}
          </span>
        )}
      </span>
    </div>
  );
};

/**
 * The workspace default colour key. Every diagram inherits it, so a colour means the same
 * thing from page to page; a diagram can still override single colours in its own key.
 */
export const ColorKeyModal: React.FC<ColorKeyModalProps> = ({ open, onClose }) => {
  const { state, setColorKeyEntry } = useWorkspace();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  }, [open]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    const onNativeClose = () => onClose();
    const onClick = (e: MouseEvent) => {
      // Click on the backdrop (the dialog element itself, outside its content) closes it
      if (e.target === dlg) dlg.close();
    };
    dlg.addEventListener('close', onNativeClose);
    dlg.addEventListener('click', onClick);
    return () => {
      dlg.removeEventListener('close', onNativeClose);
      dlg.removeEventListener('click', onClick);
    };
  }, [onClose]);

  // How many diagrams give each colour their own meaning
  const overrideCounts = useMemo(() => {
    const counts: Partial<Record<ColorName, number>> = {};
    for (const page of Object.values(state.pages)) {
      for (const b of flattenLeafBlocks(page.blocks)) {
        if (!isCanvas(b)) continue;
        for (const t of listCanvasTabs(b)) {
          if (!('diagram' in t) || !t.diagram.legend) continue;
          for (const c of Object.keys(t.diagram.legend) as ColorName[]) counts[c] = (counts[c] ?? 0) + 1;
        }
      }
    }
    return counts;
  }, [state.pages]);

  return (
    <dialog ref={dialogRef} aria-labelledby="colorkey-dialog-title" style={{ width: 520 }}>
      <div className="modal-head">
        <h1 id="colorkey-dialog-title">Workspace color key</h1>
        <button type="button" className="icon-btn" aria-label="Close color key" onClick={() => dialogRef.current?.close()}>
          <X size={16} />
        </button>
      </div>
      <div className="modal-body scroller">
        <p className="colorkey-intro">
          Every diagram inherits these meanings, so a color reads the same on every page. A diagram can still
          override a single color in its own key (palette icon on its toolbar) when it needs a different question.
          Leave a color empty to give it no default meaning.
        </p>
        <div className="colorkey-list">
          {COLOR_SPECS.map((c) => (
            <KeyRow
              key={c.id}
              color={c}
              meaning={state.colorKey?.[c.id] ?? ''}
              overrides={overrideCounts[c.id] ?? 0}
              onCommit={(meaning) => setColorKeyEntry(c.id, meaning)}
            />
          ))}
        </div>
      </div>
    </dialog>
  );
};
