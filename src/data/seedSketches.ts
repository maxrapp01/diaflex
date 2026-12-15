import type { SketchData } from '../types/model';

/**
 * Deterministic builder for clean, valid Excalidraw seed sketches (no runtime dependency on
 * @excalidraw/excalidraw so the main entry bundle stays lean and Excalidraw stays lazy-loaded).
 */

let seq = 1;
const nextIndex = () => `a${(seq++).toString(36).padStart(3, '0')}`;
const hashSeed = (id: string) => {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) || 1;
};

interface BoxOpts {
  id: string;
  type?: 'rectangle' | 'ellipse' | 'diamond';
  x: number;
  y: number;
  width: number;
  height: number;
  label?: string;
  strokeColor?: string;
  backgroundColor?: string;
  fillStyle?: 'solid' | 'hachure' | 'cross-hatch';
  strokeStyle?: 'solid' | 'dashed' | 'dotted';
  strokeWidth?: number;
  fontSize?: number;
  roundness?: { type: number } | null;
  link?: string | null;
}

interface TextOpts {
  id: string;
  x: number;
  y: number;
  text: string;
  fontSize?: number;
  strokeColor?: string;
  textAlign?: 'left' | 'center' | 'right';
}

interface ArrowOpts {
  id: string;
  from: string;
  to: string;
  label?: string;
  strokeColor?: string;
  strokeStyle?: 'solid' | 'dashed' | 'dotted';
  strokeWidth?: number;
  startArrowhead?: string | null;
  endArrowhead?: string | null;
}

function buildScene(spec: {
  boxes?: BoxOpts[];
  texts?: TextOpts[];
  arrows?: ArrowOpts[];
}): SketchData {
  seq = 1;
  const elements: Record<string, unknown>[] = [];
  const boxMap = new Map<string, Record<string, unknown>>();
  const NOW = 1764060000000;

  const baseProps = (id: string) => ({
    id,
    angle: 0,
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    index: nextIndex(),
    seed: hashSeed(id),
    version: 1,
    versionNonce: hashSeed(`${id}_v1`),
    isDeleted: false,
    updated: NOW,
    locked: false,
  });

  // 1. Shapes (+ bound labels)
  for (const b of spec.boxes ?? []) {
    const type = b.type ?? 'rectangle';
    const boundElements: Array<{ id: string; type: string }> = [];
    const textId = b.label ? `${b.id}_lbl` : null;
    if (textId) boundElements.push({ id: textId, type: 'text' });

    const shape: Record<string, unknown> = {
      ...baseProps(b.id),
      type,
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      strokeColor: b.strokeColor ?? '#1e1e1e',
      backgroundColor: b.backgroundColor ?? 'transparent',
      fillStyle: b.fillStyle ?? 'solid',
      strokeWidth: b.strokeWidth ?? 2,
      strokeStyle: b.strokeStyle ?? 'solid',
      roundness: b.roundness !== undefined ? b.roundness : type === 'rectangle' ? { type: 3 } : { type: 2 },
      boundElements,
      link: b.link ?? null,
    };
    elements.push(shape);
    boxMap.set(b.id, shape);

    if (b.label && textId) {
      const fontSize = b.fontSize ?? 16;
      const lines = b.label.split('\n');
      const lineH = fontSize * 1.25;
      const th = Math.round(lines.length * lineH);
      const maxChars = Math.max(...lines.map((l) => l.length));
      const tw = Math.min(b.width - 16, Math.max(24, Math.round(maxChars * fontSize * 0.56)));
      elements.push({
        ...baseProps(textId),
        type: 'text',
        x: Math.round(b.x + (b.width - tw) / 2),
        y: Math.round(b.y + (b.height - th) / 2),
        width: tw,
        height: th,
        strokeColor: b.strokeColor ?? '#1e1e1e',
        backgroundColor: 'transparent',
        fillStyle: 'solid',
        strokeWidth: 2,
        strokeStyle: 'solid',
        roundness: null,
        boundElements: null,
        link: null,
        text: b.label,
        originalText: b.label,
        fontSize,
        fontFamily: 5,
        textAlign: 'center',
        verticalAlign: 'middle',
        containerId: b.id,
        lineHeight: 1.25,
        autoResize: true,
      });
    }
  }

  // 2. Standalone texts
  for (const t of spec.texts ?? []) {
    const fontSize = t.fontSize ?? 16;
    const lines = t.text.split('\n');
    const th = Math.round(lines.length * fontSize * 1.25);
    const maxChars = Math.max(...lines.map((l) => l.length));
    const tw = Math.max(32, Math.round(maxChars * fontSize * 0.56));
    const textEl: Record<string, unknown> = {
      ...baseProps(t.id),
      type: 'text',
      x: t.x,
      y: t.y,
      width: tw,
      height: th,
      strokeColor: t.strokeColor ?? '#1e1e1e',
      backgroundColor: 'transparent',
      fillStyle: 'solid',
      strokeWidth: 2,
      strokeStyle: 'solid',
      roundness: null,
      boundElements: [],
      link: null,
      text: t.text,
      originalText: t.text,
      fontSize,
      fontFamily: 5,
      textAlign: t.textAlign ?? 'left',
      verticalAlign: 'top',
      containerId: null,
      lineHeight: 1.25,
      autoResize: true,
    };
    elements.push(textEl);
    boxMap.set(t.id, textEl);
  }

  // 3. Arrows bound cleanly between shapes/texts
  for (const a of spec.arrows ?? []) {
    const src = boxMap.get(a.from);
    const dst = boxMap.get(a.to);
    if (!src || !dst) continue;

    const sx = (src.x as number) + (src.width as number) / 2;
    const sy = (src.y as number) + (src.height as number) / 2;
    const dxCenter = (dst.x as number) + (dst.width as number) / 2;
    const dyCenter = (dst.y as number) + (dst.height as number) / 2;

    // Pick closest edges for clean non-overlapping anchor points
    const gap = 8;
    let x1 = sx;
    let y1 = sy;
    let x2 = dxCenter;
    let y2 = dyCenter;

    if (Math.abs(dxCenter - sx) >= Math.abs(dyCenter - sy)) {
      if (dxCenter >= sx) {
        x1 = (src.x as number) + (src.width as number) + gap;
        x2 = (dst.x as number) - gap;
      } else {
        x1 = (src.x as number) - gap;
        x2 = (dst.x as number) + (dst.width as number) + gap;
      }
    } else {
      if (dyCenter >= sy) {
        y1 = (src.y as number) + (src.height as number) + gap;
        y2 = (dst.y as number) - gap;
      } else {
        y1 = (src.y as number) - gap;
        y2 = (dst.y as number) + (dst.height as number) + gap;
      }
    }

    const dx = Math.round(x2 - x1);
    const dy = Math.round(y2 - y1);
    const arrowBound: Array<{ id: string; type: string }> = [];
    const lblId = a.label ? `${a.id}_lbl` : null;
    if (lblId) arrowBound.push({ id: lblId, type: 'text' });

    const arrowEl: Record<string, unknown> = {
      ...baseProps(a.id),
      type: 'arrow',
      x: Math.round(x1),
      y: Math.round(y1),
      width: Math.abs(dx),
      height: Math.abs(dy),
      strokeColor: a.strokeColor ?? '#1e1e1e',
      backgroundColor: 'transparent',
      fillStyle: 'solid',
      strokeWidth: a.strokeWidth ?? 2,
      strokeStyle: a.strokeStyle ?? 'solid',
      roundness: { type: 2 },
      boundElements: arrowBound.length > 0 ? arrowBound : null,
      link: null,
      points: [
        [0, 0],
        [dx, dy],
      ],
      lastCommittedPoint: null,
      startBinding: { elementId: a.from, focus: 0, gap },
      endBinding: { elementId: a.to, focus: 0, gap },
      startArrowhead: a.startArrowhead ?? null,
      endArrowhead: a.endArrowhead !== undefined ? a.endArrowhead : 'arrow',
      elbowed: false,
    };
    elements.push(arrowEl);

    (src.boundElements as Array<{ id: string; type: string }>).push({ id: a.id, type: 'arrow' });
    (dst.boundElements as Array<{ id: string; type: string }>).push({ id: a.id, type: 'arrow' });

    if (a.label && lblId) {
      const fontSize = 14;
      const lines = a.label.split('\n');
      const th = Math.round(lines.length * fontSize * 1.25);
      const maxChars = Math.max(...lines.map((l) => l.length));
      const tw = Math.max(24, Math.round(maxChars * fontSize * 0.58));
      elements.push({
        ...baseProps(lblId),
        type: 'text',
        x: Math.round(x1 + dx / 2 - tw / 2),
        y: Math.round(y1 + dy / 2 - th / 2),
        width: tw,
        height: th,
        strokeColor: a.strokeColor ?? '#1e1e1e',
        backgroundColor: 'transparent',
        fillStyle: 'solid',
        strokeWidth: 2,
        strokeStyle: 'solid',
        roundness: null,
        boundElements: null,
        link: null,
        text: a.label,
        originalText: a.label,
        fontSize,
        fontFamily: 5,
        textAlign: 'center',
        verticalAlign: 'middle',
        containerId: a.id,
        lineHeight: 1.25,
        autoResize: true,
      });
    }
  }

  return {
    elements,
    appState: { viewBackgroundColor: '#ffffff' },
  };
}

/** Root page demo: how Markdown, Diagrams, and Sketches complement each other. */
export function makeBlocksOverviewSketch(): SketchData {
  return buildScene({
    texts: [
      { id: 'ov_title', x: 300, y: 10, text: 'Three ways to capture an idea in Diaflex', fontSize: 20 },
    ],
    boxes: [
      {
        id: 'ov_md',
        x: 24,
        y: 76,
        width: 212,
        height: 114,
        backgroundColor: '#e9ecef',
        strokeColor: '#495057',
        label: 'Markdown\nProse, code, tables\n& [[wiki links]]',
      },
      {
        id: 'ov_diag',
        link: 'diaflex://pg-grammar',
        x: 396,
        y: 76,
        width: 212,
        height: 114,
        backgroundColor: '#a5d8ff',
        strokeColor: '#1971c2',
        label: 'Mermaid Diagram\nStructured flows\n& drill-down pages',
      },
      {
        id: 'ov_sketch',
        x: 788,
        y: 76,
        width: 224,
        height: 114,
        backgroundColor: '#b2f2bb',
        strokeColor: '#2f9e44',
        label: 'Excalidraw Sketch\nFreeform intuition,\nmath & pasted images',
      },
      {
        id: 'ov_tip',
        type: 'ellipse',
        x: 768,
        y: 262,
        width: 264,
        height: 76,
        backgroundColor: '#ffec99',
        strokeColor: '#e67700',
        strokeStyle: 'dashed',
        fontSize: 14,
        label: 'Double-click or press\nCmd+E to edit live!',
      },
    ],
    arrows: [
      { id: 'ov_a1', from: 'ov_md', to: 'ov_diag', label: 'structure', strokeColor: '#495057' },
      { id: 'ov_a2', from: 'ov_diag', to: 'ov_sketch', label: 'sketch freely', strokeColor: '#1971c2' },
      { id: 'ov_a3', from: 'ov_tip', to: 'ov_sketch', strokeStyle: 'dashed', strokeColor: '#e67700' },
    ],
  });
}

/** Subpage 1 demo: Stack vs Heap memory layout (a classic sketch that doesn't fit a flowchart). */
export function makeMemoryLayoutSketch(): SketchData {
  return buildScene({
    texts: [
      { id: 'mem_stack_hdr', x: 76, y: 16, text: 'Call Stack (LIFO)', fontSize: 18, strokeColor: '#1971c2' },
      { id: 'mem_heap_hdr', x: 492, y: 16, text: 'Heap (Dynamic)', fontSize: 18, strokeColor: '#2f9e44' },
    ],
    boxes: [
      {
        id: 'stk_ret',
        x: 40,
        y: 62,
        width: 228,
        height: 52,
        backgroundColor: '#ffc9c9',
        strokeColor: '#c92a2a',
        label: 'Return Address',
      },
      {
        id: 'stk_rbp',
        x: 40,
        y: 114,
        width: 228,
        height: 52,
        backgroundColor: '#ffec99',
        strokeColor: '#e67700',
        label: 'Saved Frame Ptr (RBP)',
      },
      {
        id: 'stk_ptr',
        x: 40,
        y: 166,
        width: 228,
        height: 62,
        backgroundColor: '#a5d8ff',
        strokeColor: '#1971c2',
        label: 'user_ptr = 0x7f40',
      },
      {
        id: 'stk_grow',
        x: 40,
        y: 266,
        width: 228,
        height: 44,
        backgroundColor: '#f1f3f5',
        strokeColor: '#868e96',
        strokeStyle: 'dashed',
        fontSize: 14,
        label: 'grows downward ↓',
      },
      {
        id: 'heap_obj',
        x: 448,
        y: 112,
        width: 252,
        height: 98,
        backgroundColor: '#b2f2bb',
        strokeColor: '#2f9e44',
        label: '0x7f40: User Struct\nname: "Ada"\nscore: 98',
      },
      {
        id: 'heap_free',
        x: 448,
        y: 268,
        width: 252,
        height: 58,
        backgroundColor: '#eebefa',
        strokeColor: '#9c36b5',
        strokeStyle: 'dashed',
        fontSize: 14,
        label: 'Freed when no longer\nreferenced (GC / drop)',
      },
    ],
    arrows: [
      { id: 'mem_ptr_arrow', from: 'stk_ptr', to: 'heap_obj', label: 'points to', strokeColor: '#1971c2' },
      { id: 'mem_gc_arrow', from: 'heap_obj', to: 'heap_free', strokeStyle: 'dashed', strokeColor: '#9c36b5' },
    ],
  });
}

/** Subpage 2 demo: Visual guide to pasting & annotating screenshots/figures. */
export function makeImageAnnotationSketch(): SketchData {
  return buildScene({
    texts: [
      {
        id: 'fig_caption',
        x: 68,
        y: 68,
        text: 'Paste any screenshot, slide,\nor textbook figure here\n(Cmd+V or tool 9)',
        fontSize: 15,
        strokeColor: '#495057',
      },
    ],
    boxes: [
      {
        id: 'fig_canvas',
        x: 36,
        y: 36,
        width: 356,
        height: 244,
        backgroundColor: '#f8f9fa',
        strokeColor: '#868e96',
        strokeStyle: 'dashed',
      },
      {
        id: 'fig_hl',
        type: 'ellipse',
        x: 218,
        y: 194,
        width: 144,
        height: 58,
        backgroundColor: '#ffc9c9',
        strokeColor: '#e03131',
        strokeWidth: 3,
        fontSize: 14,
        label: 'Key detail',
      },
      {
        id: 'ann_1',
        x: 504,
        y: 44,
        width: 256,
        height: 76,
        backgroundColor: '#ffec99',
        strokeColor: '#e67700',
        label: '1. Stored in IndexedDB\n(no 5 MB localStorage cap)',
        fontSize: 14,
      },
      {
        id: 'ann_2',
        x: 504,
        y: 184,
        width: 256,
        height: 84,
        backgroundColor: '#b2f2bb',
        strokeColor: '#2f9e44',
        label: '2. Export .excalidraw.svg\n(renders in GitHub +\nstays editable!)',
        fontSize: 14,
      },
    ],
    arrows: [
      { id: 'ann_a1', from: 'ann_1', to: 'fig_canvas', strokeColor: '#e67700' },
      { id: 'ann_a2', from: 'ann_2', to: 'fig_hl', strokeColor: '#e03131' },
    ],
  });
}

/** Subpage 3 demo: Live AI co-drawing loop (Compact JSON + in-place patches). */
export function makeAiCodrawSketch(): SketchData {
  return buildScene({
    boxes: [
      {
        id: 'ai_you',
        x: 24,
        y: 112,
        width: 188,
        height: 92,
        backgroundColor: '#a5d8ff',
        strokeColor: '#1971c2',
        label: 'Your Sketch\n(shapes, ink,\npasted images)',
      },
      {
        id: 'ai_codec',
        x: 356,
        y: 20,
        width: 236,
        height: 84,
        backgroundColor: '#e9ecef',
        strokeColor: '#495057',
        label: 'Compact AI JSON\n(no boilerplate,\nshort IDs & labels)',
        fontSize: 14,
      },
      {
        id: 'ai_agent',
        type: 'ellipse',
        x: 736,
        y: 112,
        width: 196,
        height: 92,
        backgroundColor: '#eebefa',
        strokeColor: '#9c36b5',
        label: 'AI Agent\n(skill + live\ndev bridge)',
      },
      {
        id: 'ai_patch',
        x: 356,
        y: 210,
        width: 236,
        height: 88,
        backgroundColor: '#b2f2bb',
        strokeColor: '#2f9e44',
        label: 'In-Place Patch\n{ add, update, remove }\npreserves your strokes',
        fontSize: 14,
      },
    ],
    arrows: [
      { id: 'ai_e1', from: 'ai_you', to: 'ai_codec', label: 'read', strokeColor: '#495057' },
      { id: 'ai_e2', from: 'ai_codec', to: 'ai_agent', label: 'inspect PNG', strokeColor: '#495057' },
      { id: 'ai_e3', from: 'ai_agent', to: 'ai_patch', label: 'patch', strokeColor: '#9c36b5' },
      { id: 'ai_e4', from: 'ai_patch', to: 'ai_you', label: 'live sync', strokeColor: '#2f9e44' },
    ],
  });
}
