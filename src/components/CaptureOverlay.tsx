import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { overlayHost } from '../notes/overlayHost';
import { ArrowUpRight, Loader2, MousePointer2, PenLine, Square, X } from 'lucide-react';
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

interface CaptureOverlayProps {
  /** Busy while the parent renders the screenshot */
  busy: boolean;
  onConfirm: (region: Rect, marks: CaptureMark[]) => void;
  onCancel: () => void;
}

const TOOLS: Array<{ id: Tool; key: string; label: string; icon: React.ReactNode }> = [
  { id: 'select', key: 'V', label: 'Select area (V)', icon: <MousePointer2 size={14} /> },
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

/** Leaf block (or pane) under a point, ignoring the overlay itself */
function blockRectAt(x: number, y: number): Rect | null {
  const els = document.elementsFromPoint(x, y);
  for (const el of els) {
    if (el.closest('.capture-overlay')) continue;
    if (!el.closest('.app-shell')) continue;
    const target =
      el.closest<HTMLElement>('[data-pdf-page]') ??
      el.closest<HTMLElement>('[data-block-id]:not([data-block-type="columns"])') ??
      el.closest<HTMLElement>('[data-pane-id]');
    if (!target) continue;
    let r = target.getBoundingClientRect();
    // Clip to the pane's visible area so a tall block does not grab offscreen space
    const pane = target.closest<HTMLElement>('[data-pane-id]');
    const pr = pane?.getBoundingClientRect();
    if (pr && pane !== target) {
      const left = Math.max(r.left, pr.left);
      const top = Math.max(r.top, pr.top);
      const right = Math.min(r.right, pr.right);
      const bottom = Math.min(r.bottom, pr.bottom);
      r = new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
    }
    if (r.width < 4 || r.height < 4) continue;
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  }
  return null;
}

function activePaneRect(): Rect | null {
  const el =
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

export const CaptureOverlay: React.FC<CaptureOverlayProps> = ({ busy, onConfirm, onCancel }) => {
  const [tool, setTool] = useState<Tool>('select');
  const [color, setColor] = useState<string>(MARK_COLORS[0]);
  const [region, setRegion] = useState<Rect | null>(null);
  const [marks, setMarks] = useState<CaptureMark[]>([]);
  const [draft, setDraft] = useState<CaptureMark | { kind: 'select'; from: MarkPoint; to: MarkPoint } | null>(null);
  const [hoverRect, setHoverRect] = useState<Rect | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const confirm = useCallback(() => {
    if (busy) return;
    const fromMarks = marksBounds(marks);
    const r =
      region ??
      (fromMarks ? padRect(fromMarks, 40) : null) ??
      activePaneRect() ?? { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
    onConfirm(r, marks);
  }, [busy, marks, onConfirm, region]);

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
        if (marks.length > 0) setMarks((m) => m.slice(0, -1));
        else setRegion(null);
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
  }, [busy, confirm, marks.length, onCancel]);

  const pointFrom = (e: React.PointerEvent): MarkPoint => [e.clientX, e.clientY];

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (busy || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('.capture-toolbar')) return;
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
      if (tool === 'select' && !region) setHoverRect(blockRectAt(p[0], p[1]));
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

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = draftRef.current;
    if (!d) return;
    setDraft(null);
    const p = pointFrom(e);
    if (d.kind === 'select') {
      const r = normRect(d.from, p);
      if (r.width < 6 && r.height < 6) {
        // A click grabs the block (or PDF page / pane) under the pointer
        const hit = blockRectAt(p[0], p[1]);
        setRegion(hit);
        setHoverRect(null);
      } else {
        setRegion(r);
        setHoverRect(null);
      }
      return;
    }
    if (d.kind === 'pen') {
      setMarks((m) => [...m, d]);
      return;
    }
    const to = p;
    if (Math.hypot(to[0] - d.from[0], to[1] - d.from[1]) < 4) return;
    setMarks((m) => [...m, { ...d, to }]);
  };

  const selDraft = draft && draft.kind === 'select' ? normRect(draft.from, draft.to) : null;
  const shownRegion = selDraft ?? region;
  const preview = !shownRegion && tool === 'select' ? hoverRect : null;
  const markDraft = draft && draft.kind !== 'select' ? draft : null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  return createPortal(
    <div
      className={`capture-overlay tool-${tool}${busy ? ' is-busy' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={() => setHoverRect(null)}
    >
      <svg className="capture-svg" width={vw} height={vh} viewBox={`0 0 ${vw} ${vh}`}>
        <defs>
          <mask id="capture-cutout">
            <rect x={0} y={0} width={vw} height={vh} fill="white" />
            {shownRegion && (
              <rect
                x={shownRegion.x}
                y={shownRegion.y}
                width={shownRegion.width}
                height={shownRegion.height}
                rx={4}
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          x={0}
          y={0}
          width={vw}
          height={vh}
          className={shownRegion ? 'capture-dim' : 'capture-dim is-light'}
          mask="url(#capture-cutout)"
        />
        {preview && (
          <rect
            className="capture-hover"
            x={preview.x}
            y={preview.y}
            width={preview.width}
            height={preview.height}
            rx={4}
          />
        )}
        {shownRegion && (
          <rect
            className="capture-region"
            x={shownRegion.x}
            y={shownRegion.y}
            width={shownRegion.width}
            height={shownRegion.height}
            rx={4}
          />
        )}
        <g className="capture-marks">
          {marks.map((m, i) => (
            <React.Fragment key={i}>{markPath(m)}</React.Fragment>
          ))}
          {markDraft && markPath(markDraft)}
        </g>
      </svg>

      <div className="capture-toolbar" onPointerDown={(e) => e.stopPropagation()}>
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
                ? 'Drag an area, or click a block. Then mark it up with P / A / B.'
                : 'Draw on anything. V goes back to selecting.'}
              <kbd>Enter</kbd> next <kbd>Esc</kbd> cancel
            </span>
            <button type="button" className="btn btn-sm btn-primary" onClick={confirm}>
              Next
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
