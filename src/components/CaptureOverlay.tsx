import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { overlayHost } from '../notes/overlayHost';
import { ArrowUpRight, Loader2, MousePointer2, PenLine, Square, X } from 'lucide-react';
import { pickAt, type PickInput, type PickTarget } from '../notes/pickTargets';
import {
  MARK_COLORS,
  marksBounds,
  padRect,
  type CaptureMark,
  type MarkPoint,
  type MarkTool,
  type Rect,
} from '../notes/captureContext';

type Tool = 'select' | MarkTool;

/** One piece the user picked (clicked element or dragged area), in window CSS pixels */
export interface CapturePick {
  rect: Rect;
  text?: string;
  pickedId?: string;
  label: string;
}

interface CaptureOverlayProps {
  /** Busy while the parent renders the screenshot */
  busy: boolean;
  pickInput: PickInput;
  onConfirm: (picks: CapturePick[], marks: CaptureMark[]) => void;
  onCancel: () => void;
}

const TOOLS: Array<{ id: Tool; key: string; label: string; icon: React.ReactNode }> = [
  { id: 'select', key: 'V', label: 'Pick (V): click pieces or drag areas', icon: <MousePointer2 size={14} /> },
  { id: 'pen', key: 'P', label: 'Pen (P)', icon: <PenLine size={14} /> },
  { id: 'arrow', key: 'A', label: 'Arrow (A)', icon: <ArrowUpRight size={14} /> },
  { id: 'box', key: 'B', label: 'Box (B)', icon: <Square size={14} /> },
];

function normRect(a: MarkPoint, b: MarkPoint): Rect {
  return {
    x: Math.min(a[0], b[0]),
    y: Math.min(a[1], b[1]),
    width: Math.abs(b[0] - a[0]),
    height: Math.abs(b[1] - a[1]),
  };
}

function sameRect(a: Rect, b: Rect, tol = 8): boolean {
  return (
    Math.abs(a.x - b.x) <= tol &&
    Math.abs(a.y - b.y) <= tol &&
    Math.abs(a.width - b.width) <= tol * 2 &&
    Math.abs(a.height - b.height) <= tol * 2
  );
}

/** What to capture when nothing was picked: the popped-out canvas, else the active pane */
function defaultRect(): Rect | null {
  const el =
    document.querySelector<HTMLElement>('dialog.diagram-lightbox[open] .diagram-canvas-host') ??
    document.querySelector<HTMLElement>('dialog.diagram-lightbox[open]') ??
    document.querySelector<HTMLElement>('.app-shell .pane-shell.is-active') ??
    document.querySelector<HTMLElement>('.app-shell [data-pane-id]');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
}

function markPath(m: CaptureMark): React.ReactNode {
  if (m.kind === 'pen') {
    const d = m.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ');
    return <path d={m.points.length === 1 ? `${d} l0.1,0.1` : d} stroke={m.color} />;
  }
  if (m.kind === 'box') {
    const r = normRect(m.from, m.to);
    return <rect x={r.x} y={r.y} width={r.width} height={r.height} stroke={m.color} />;
  }
  const [x1, y1] = m.from;
  const [x2, y2] = m.to;
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const head = 14;
  const p1 = [x2 - head * Math.cos(ang - Math.PI / 7), y2 - head * Math.sin(ang - Math.PI / 7)];
  const p2 = [x2 - head * Math.cos(ang + Math.PI / 7), y2 - head * Math.sin(ang + Math.PI / 7)];
  return (
    <g stroke={m.color}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} />
      <polygon points={`${x2},${y2} ${p1[0]},${p1[1]} ${p2[0]},${p2[1]}`} fill={m.color} />
    </g>
  );
}

export const CaptureOverlay: React.FC<CaptureOverlayProps> = ({ busy, pickInput, onConfirm, onCancel }) => {
  const [tool, setTool] = useState<Tool>('select');
  const [color, setColor] = useState<string>(MARK_COLORS[0]);
  const [picks, setPicks] = useState<CapturePick[]>([]);
  const [marks, setMarks] = useState<CaptureMark[]>([]);
  /** Order of additions, so Cmd+Z undoes the latest pick or mark */
  const [history, setHistory] = useState<Array<'pick' | 'mark'>>([]);
  const [draft, setDraft] = useState<CaptureMark | { kind: 'select'; from: MarkPoint; to: MarkPoint } | null>(null);
  const [hover, setHover] = useState<PickTarget | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const pickInputRef = useRef(pickInput);
  pickInputRef.current = pickInput;

  const confirm = useCallback(() => {
    if (busy) return;
    if (picks.length > 0) {
      onConfirm(picks, marks);
      return;
    }
    const fromMarks = marksBounds(marks);
    const r = (fromMarks ? padRect(fromMarks, 40) : null) ??
      defaultRect() ?? { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
    onConfirm([{ rect: r, label: fromMarks ? 'marked area' : 'view' }], marks);
  }, [busy, marks, onConfirm, picks]);

  const undo = useCallback(() => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    if (last === 'pick') setPicks((p) => p.slice(0, -1));
    else setMarks((m) => m.slice(0, -1));
  }, [history]);

  const removePick = (i: number) => {
    setPicks((p) => p.filter((_, j) => j !== i));
    setHistory((h) => {
      // Drop the matching 'pick' entry (the i-th one) from the history
      let seen = -1;
      const idx = h.findIndex((x) => x === 'pick' && ++seen === i);
      return idx < 0 ? h : [...h.slice(0, idx), ...h.slice(idx + 1)];
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (busy) return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        confirm();
        return;
      }
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undo();
        return;
      }
      if (mod || e.altKey) return;
      const k = e.key.toUpperCase();
      const t = TOOLS.find((x) => x.key === k);
      if (t) {
        e.preventDefault();
        setTool(t.id);
        return;
      }
      if (['1', '2', '3'].includes(e.key)) {
        e.preventDefault();
        setColor(MARK_COLORS[Number(e.key) - 1]);
      }
      if (e.code === 'Space') e.preventDefault();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [busy, confirm, onCancel, undo]);

  const pointFrom = (e: React.PointerEvent): MarkPoint => [e.clientX, e.clientY];

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (busy || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('.capture-toolbar, .capture-badge')) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const p = pointFrom(e);
    if (tool === 'select') setDraft({ kind: 'select', from: p, to: p });
    else if (tool === 'pen') setDraft({ kind: 'pen', color, points: [p] });
    else setDraft({ kind: tool, color, from: p, to: p });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = draftRef.current;
    const p = pointFrom(e);
    if (!d) {
      if (tool === 'select') setHover(pickAt(pickInputRef.current, p[0], p[1]));
      return;
    }
    if (d.kind === 'pen') {
      const last = d.points[d.points.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 2) return;
      setDraft({ ...d, points: [...d.points, p] });
    } else {
      setDraft({ ...d, to: p });
    }
  };

  const addPick = (pick: CapturePick) => {
    setPicks((all) => [...all, pick]);
    setHistory((h) => [...h, 'pick']);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = draftRef.current;
    if (!d) return;
    setDraft(null);
    const p = pointFrom(e);
    if (d.kind === 'select') {
      const r = normRect(d.from, p);
      if (r.width < 6 && r.height < 6) {
        const hit = pickAt(pickInputRef.current, p[0], p[1]);
        if (!hit) return;
        const rect = padRect(hit.rect, 6);
        // Clicking something already picked removes it
        const existing = picks.findIndex(
          (x) => (hit.pickedId && x.pickedId === hit.pickedId) || sameRect(x.rect, rect)
        );
        if (existing >= 0) removePick(existing);
        else addPick({ rect, text: hit.text, pickedId: hit.pickedId, label: hit.label });
      } else {
        addPick({ rect: r, label: 'area' });
      }
      return;
    }
    if (d.kind === 'pen') {
      setMarks((m) => [...m, d]);
      setHistory((h) => [...h, 'mark']);
      return;
    }
    if (Math.hypot(p[0] - d.from[0], p[1] - d.from[1]) < 4) return;
    setMarks((m) => [...m, { ...d, to: p }]);
    setHistory((h) => [...h, 'mark']);
  };

  const selDraft = draft && draft.kind === 'select' ? normRect(draft.from, draft.to) : null;
  const dragging = Boolean(selDraft && (selDraft.width >= 6 || selDraft.height >= 6));
  const hoverPicked =
    hover && picks.some((x) => (hover.pickedId && x.pickedId === hover.pickedId) || sameRect(x.rect, padRect(hover.rect, 6)));
  const preview = tool === 'select' && !draft && hover ? padRect(hover.rect, 6) : null;
  const cutouts = [...picks.map((x) => x.rect), ...(dragging && selDraft ? [selDraft] : [])];
  const markDraft = draft && draft.kind !== 'select' ? draft : null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  return createPortal(
    <div
      className={`capture-overlay tool-${tool}${busy ? ' is-busy' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={() => setHover(null)}
    >
      <svg className="capture-svg" width={vw} height={vh} viewBox={`0 0 ${vw} ${vh}`}>
        <defs>
          <mask id="capture-cutout">
            <rect x={0} y={0} width={vw} height={vh} fill="white" />
            {cutouts.map((r, i) => (
              <rect key={i} x={r.x} y={r.y} width={r.width} height={r.height} rx={4} fill="black" />
            ))}
          </mask>
        </defs>
        <rect
          x={0}
          y={0}
          width={vw}
          height={vh}
          className={cutouts.length > 0 ? 'capture-dim' : 'capture-dim is-light'}
          mask="url(#capture-cutout)"
        />
        {preview && (
          <rect
            className={`capture-hover${hoverPicked ? ' is-picked' : ''}`}
            x={preview.x}
            y={preview.y}
            width={preview.width}
            height={preview.height}
            rx={4}
          />
        )}
        {picks.map((x, i) => (
          <rect key={i} className="capture-region" x={x.rect.x} y={x.rect.y} width={x.rect.width} height={x.rect.height} rx={4} />
        ))}
        {dragging && selDraft && (
          <rect className="capture-region is-draft" x={selDraft.x} y={selDraft.y} width={selDraft.width} height={selDraft.height} rx={4} />
        )}
        <g className="capture-marks">
          {marks.map((m, i) => (
            <React.Fragment key={i}>{markPath(m)}</React.Fragment>
          ))}
          {markDraft && markPath(markDraft)}
        </g>
      </svg>

      {preview && hover && (
        <span
          className="capture-tag"
          style={{ left: preview.x, top: Math.max(4, preview.y - 22) }}
        >
          {hoverPicked ? 'Click to remove' : hover.label}
        </span>
      )}
      {picks.map((x, i) => (
        <button
          key={i}
          type="button"
          className="capture-badge"
          style={{ left: x.rect.x - 9, top: x.rect.y - 9 }}
          title="Remove this pick"
          aria-label={`Remove pick ${i + 1}`}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={() => removePick(i)}
        >
          {i + 1}
        </button>
      ))}

      <div className="capture-toolbar" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
        {busy ? (
          <span className="capture-busy">
            <Loader2 size={14} className="spin" /> Capturing...
          </span>
        ) : (
          <>
            <div className="capture-tools" role="group" aria-label="Capture tools">
              {TOOLS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`capture-tool${tool === t.id ? ' active' : ''}`}
                  title={t.label}
                  aria-label={t.label}
                  aria-pressed={tool === t.id}
                  onClick={() => setTool(t.id)}
                >
                  {t.icon}
                </button>
              ))}
            </div>
            <div className="capture-colors" role="group" aria-label="Mark color">
              {MARK_COLORS.map((c, i) => (
                <button
                  key={c}
                  type="button"
                  className={`capture-color${color === c ? ' active' : ''}`}
                  style={{ background: c }}
                  title={`Color ${i + 1}`}
                  aria-label={`Mark color ${i + 1}`}
                  onClick={() => {
                    setColor(c);
                    if (tool === 'select') setTool('pen');
                  }}
                />
              ))}
            </div>
            <span className="capture-hint">
              {tool === 'select'
                ? 'Click pieces or drag areas, as many as you like.'
                : 'Draw on anything. V goes back to picking.'}
              <kbd>↵</kbd> next <kbd>Esc</kbd> cancel
            </span>
            <button type="button" className="btn btn-sm btn-primary" onClick={confirm}>
              {picks.length > 1 ? `Next (${picks.length})` : 'Next'}
            </button>
            <button type="button" className="icon-btn" title="Cancel (Esc)" aria-label="Cancel capture" onClick={onCancel}>
              <X size={14} />
            </button>
          </>
        )}
      </div>
    </div>,
    overlayHost()
  );
};
