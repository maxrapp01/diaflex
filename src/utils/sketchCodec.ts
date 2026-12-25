import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { ExcalidrawElementSkeleton } from '@excalidraw/excalidraw/data/transform';
import { saveSketchFiles, type StoredSketchFile } from '../store/sketchFilesDb';
import type { SketchData } from '../types/model';
import { loadLabelFont } from '../store/library';
import { extractReferencedFileIds } from './sketchExport';

export interface CompactSketchElement {
  id?: string;
  type: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  text?: string;
  label?: string | { text: string; fontSize?: number; fontFamily?: number; strokeColor?: string; textAlign?: string };
  start?: string | { id: string; type?: string };
  end?: string | { id: string; type?: string };
  points?: number[][];
  strokeColor?: string;
  backgroundColor?: string;
  fillStyle?: string;
  strokeWidth?: number;
  strokeStyle?: string;
  roughness?: number;
  opacity?: number;
  angle?: number;
  fontSize?: number;
  fontFamily?: number;
  textAlign?: string;
  roundness?: unknown;
  startArrowhead?: string | null;
  endArrowhead?: string | null;
  arrowhead?: string | null;
  fileId?: string;
  name?: string;
  children?: string[];
  link?: string | null;
  groupIds?: string[];
  [key: string]: unknown;
}

export interface CompactSketchDocument {
  type?: 'excalidraw';
  elements: CompactSketchElement[];
  appState?: {
    viewBackgroundColor?: string;
    gridSize?: number | null;
    gridStep?: number;
  };
}

export interface SketchPatchInput {
  add?: CompactSketchElement[];
  update?: Array<Partial<CompactSketchElement> & { id: string }>;
  remove?: string[];
  appState?: {
    viewBackgroundColor?: string;
    gridSize?: number | null;
    gridStep?: number;
  };
}

export interface HydrateSketchResult {
  sketch: SketchData;
  warnings: string[];
  mode: 'replace' | 'patch';
}

const r = (n: unknown): number | undefined =>
  typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 10) / 10 : undefined;

/**
 * Converts a full Excalidraw SketchData into a compact, token-efficient, AI-friendly JSON
 * structure using Excalidraw's skeleton conventions:
 * - Bound text elements are collapsed into `label` on their parent shape/arrow
 * - Arrow start/end bindings become `start: { id }` / `end: { id }`
 * - Frame children are listed in `children: [...]`
 * - Default boilerplate properties (seed, versionNonce, index, etc.) are omitted
 */
export function sketchToCompactDocument(sketch: SketchData): CompactSketchDocument {
  const raw = (sketch.elements ?? []).filter((el) => el && !el.isDeleted);
  const byId = new Map<string, Record<string, unknown>>();
  for (const el of raw) {
    if (typeof el.id === 'string') byId.set(el.id, el);
  }

  // Index bound text elements by their containerId so we inline them as `label`
  const boundTextByContainer = new Map<string, Record<string, unknown>>();
  const frameChildren = new Map<string, string[]>();

  for (const el of raw) {
    if (el.type === 'text' && typeof el.containerId === 'string' && el.containerId) {
      boundTextByContainer.set(el.containerId, el);
    }
    if (typeof el.frameId === 'string' && el.frameId && typeof el.id === 'string') {
      // Skip bound texts in frame.children (Excalidraw auto-includes bound texts with their container)
      if (!(el.type === 'text' && el.containerId)) {
        const list = frameChildren.get(el.frameId) ?? [];
        list.push(el.id);
        frameChildren.set(el.frameId, list);
      }
    }
  }

  const compact: CompactSketchElement[] = [];

  for (const el of raw) {
    const type = String(el.type ?? '');
    const id = typeof el.id === 'string' ? el.id : undefined;

    // Bound text is emitted on its container as `label`
    if (type === 'text' && typeof el.containerId === 'string' && el.containerId && byId.has(el.containerId)) {
      continue;
    }

    const out: CompactSketchElement = {
      ...(id ? { id } : {}),
      type,
    };

    const x = r(el.x);
    const y = r(el.y);
    const width = r(el.width);
    const height = r(el.height);

    if (type !== 'arrow' || (!el.startBinding && !el.endBinding)) {
      if (x !== undefined) out.x = x;
      if (y !== undefined) out.y = y;
    } else {
      if (x !== undefined) out.x = x;
      if (y !== undefined) out.y = y;
    }

    if (type !== 'text' && type !== 'arrow' && type !== 'line') {
      if (width !== undefined) out.width = width;
      if (height !== undefined) out.height = height;
    }

    if (type === 'text') {
      out.text = String(el.originalText ?? el.text ?? '');
      if (typeof el.fontSize === 'number' && el.fontSize !== 20) out.fontSize = el.fontSize;
      if (typeof el.fontFamily === 'number' && el.fontFamily !== 5) out.fontFamily = el.fontFamily;
      if (typeof el.textAlign === 'string' && el.textAlign !== 'left') out.textAlign = el.textAlign;
    }

    if (type === 'arrow' || type === 'line') {
      const startBinding = el.startBinding as { elementId?: string } | null | undefined;
      const endBinding = el.endBinding as { elementId?: string } | null | undefined;
      if (startBinding?.elementId && byId.has(startBinding.elementId)) {
        out.start = { id: startBinding.elementId };
      }
      if (endBinding?.elementId && byId.has(endBinding.elementId)) {
        out.end = { id: endBinding.elementId };
      }
      // A free endpoint cannot be reconstructed from the other binding.
      const pts = Array.isArray(el.points) ? (el.points as number[][]) : [];
      if (!out.start || !out.end || pts.length > 2) {
        out.points = pts.map((p) => [r(p[0]) ?? 0, r(p[1]) ?? 0]);
      }
      if (type === 'arrow') {
        if (el.startArrowhead) out.startArrowhead = String(el.startArrowhead);
        if (el.endArrowhead !== undefined && el.endArrowhead !== 'arrow') {
          out.endArrowhead = el.endArrowhead as string | null;
        }
      }
    }

    if (type === 'freedraw') {
      const pts = Array.isArray(el.points) ? (el.points as number[][]) : [];
      out.points = pts.map((p) =>
        p.length >= 3 ? [r(p[0]) ?? 0, r(p[1]) ?? 0, Math.round(p[2] * 100) / 100] : [r(p[0]) ?? 0, r(p[1]) ?? 0]
      );
    }

    if (type === 'image' && typeof el.fileId === 'string') {
      out.fileId = el.fileId;
    }

    if (type === 'frame' || type === 'magicframe') {
      if (typeof el.name === 'string' && el.name) out.name = el.name;
      if (id && frameChildren.has(id)) out.children = frameChildren.get(id);
    }

    // Inline bound text as `label`
    if (id && boundTextByContainer.has(id)) {
      const textEl = boundTextByContainer.get(id)!;
      const text = String(textEl.originalText ?? textEl.text ?? '');
      const hasCustomLabelStyle =
        (typeof textEl.fontSize === 'number' && textEl.fontSize !== 20) ||
        (typeof textEl.strokeColor === 'string' && textEl.strokeColor !== '#1e1e1e');
      if (hasCustomLabelStyle) {
        out.label = {
          text,
          ...(typeof textEl.fontSize === 'number' && textEl.fontSize !== 20 ? { fontSize: textEl.fontSize } : {}),
          ...(typeof textEl.strokeColor === 'string' && textEl.strokeColor !== '#1e1e1e'
            ? { strokeColor: textEl.strokeColor }
            : {}),
        };
      } else {
        out.label = text;
      }
    }

    // Non-default visual styles only
    if (typeof el.strokeColor === 'string' && el.strokeColor !== '#1e1e1e') out.strokeColor = el.strokeColor;
    if (typeof el.backgroundColor === 'string' && el.backgroundColor !== 'transparent') {
      out.backgroundColor = el.backgroundColor;
    }
    if (typeof el.fillStyle === 'string' && el.fillStyle !== 'solid' && out.backgroundColor) {
      out.fillStyle = el.fillStyle;
    }
    if (typeof el.strokeWidth === 'number' && el.strokeWidth !== 2) out.strokeWidth = el.strokeWidth;
    if (typeof el.strokeStyle === 'string' && el.strokeStyle !== 'solid') out.strokeStyle = el.strokeStyle;
    if (typeof el.roughness === 'number' && el.roughness !== 1) out.roughness = el.roughness;
    if (typeof el.opacity === 'number' && el.opacity !== 100) out.opacity = el.opacity;
    if (typeof el.angle === 'number' && Math.abs(el.angle) > 0.001) out.angle = Math.round(el.angle * 1000) / 1000;
    if (typeof el.link === 'string' && el.link) out.link = el.link;
    if (Array.isArray(el.groupIds) && el.groupIds.length > 0) out.groupIds = el.groupIds as string[];

    compact.push(out);
  }

  const doc: CompactSketchDocument = { elements: compact };
  if (sketch.appState?.viewBackgroundColor && sketch.appState.viewBackgroundColor !== '#ffffff') {
    doc.appState = { viewBackgroundColor: sketch.appState.viewBackgroundColor };
  }
  return doc;
}

export function serializeSketchCompactJson(sketch: SketchData): string {
  return JSON.stringify(sketchToCompactDocument(sketch), null, 2);
}

/** Strips optional ```excalidraw / ```sketch / ```json markdown fences around pasted text. */
function unwrapJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:excalidraw|sketch|json)?[^\S\n]*\r?\n([\s\S]*?)\r?\n```$/i);
  return match ? match[1].trim() : trimmed;
}

/** Heuristic: returns true when elements look like full Excalidraw runtime objects rather than skeletons. */
function isRawExcalidrawElementArray(elements: Record<string, unknown>[]): boolean {
  if (elements.length === 0) return false;
  return elements.every(
    (el) =>
      typeof el.id === 'string' &&
      typeof el.versionNonce === 'number' &&
      typeof el.seed === 'number' &&
      !('label' in el) &&
      !('start' in el) &&
      !('end' in el)
  );
}

/** Builds a valid raw Excalidraw freedraw element from a compact freedraw object. */
function completeFreedrawElement(el: Record<string, unknown>): Record<string, unknown> {
  const points = Array.isArray(el.points) && el.points.length > 0 ? (el.points as number[][]) : [[0, 0], [10, 10]];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p[0] < minX) minX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] > maxY) maxY = p[1];
  }
  const now = Date.now();
  return {
    id: typeof el.id === 'string' && el.id ? el.id : `fd_${crypto.randomUUID().slice(0, 8)}`,
    type: 'freedraw',
    x: typeof el.x === 'number' ? el.x : 0,
    y: typeof el.y === 'number' ? el.y : 0,
    width: typeof el.width === 'number' ? el.width : Math.max(1, maxX - minX),
    height: typeof el.height === 'number' ? el.height : Math.max(1, maxY - minY),
    angle: typeof el.angle === 'number' ? el.angle : 0,
    strokeColor: typeof el.strokeColor === 'string' ? el.strokeColor : '#1e1e1e',
    backgroundColor: typeof el.backgroundColor === 'string' ? el.backgroundColor : 'transparent',
    fillStyle: typeof el.fillStyle === 'string' ? el.fillStyle : 'solid',
    strokeWidth: typeof el.strokeWidth === 'number' ? el.strokeWidth : 2,
    strokeStyle: typeof el.strokeStyle === 'string' ? el.strokeStyle : 'solid',
    roughness: typeof el.roughness === 'number' ? el.roughness : 1,
    opacity: typeof el.opacity === 'number' ? el.opacity : 100,
    groupIds: Array.isArray(el.groupIds) ? el.groupIds : [],
    frameId: typeof el.frameId === 'string' ? el.frameId : null,
    roundness: el.roundness ?? null,
    seed: typeof el.seed === 'number' ? el.seed : Math.floor(Math.random() * 2 ** 31),
    version: typeof el.version === 'number' ? el.version : 1,
    versionNonce: typeof el.versionNonce === 'number' ? el.versionNonce : Math.floor(Math.random() * 2 ** 31),
    isDeleted: false,
    boundElements: null,
    updated: now,
    link: typeof el.link === 'string' ? el.link : null,
    locked: Boolean(el.locked),
    points,
    pressures: Array.isArray(el.pressures) ? el.pressures : [],
    simulatePressure: el.simulatePressure !== undefined ? Boolean(el.simulatePressure) : true,
    lastCommittedPoint: null,
  };
}

/**
 * Computes the exact point on the boundary of a shape (rectangle, ellipse, or diamond)
 * along the ray from its center toward `(tx, ty)`, pushed outward by `gap` pixels.
 */
function edgePointToward(
  box: { type: string; x: number; y: number; width: number; height: number },
  tx: number,
  ty: number,
  gap = 8
): { x: number; y: number } {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-3) return { x: cx, y: cy };

  const hw = Math.max(1, box.width / 2);
  const hh = Math.max(1, box.height / 2);
  let t = 1;

  if (box.type === 'ellipse') {
    t = 1 / Math.hypot(dx / hw, dy / hh);
  } else if (box.type === 'diamond') {
    t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  } else {
    const txBound = Math.abs(dx) > 1e-6 ? hw / Math.abs(dx) : Infinity;
    const tyBound = Math.abs(dy) > 1e-6 ? hh / Math.abs(dy) : Infinity;
    t = Math.min(txBound, tyBound);
  }

  const ux = dx / dist;
  const uy = dy / dist;
  return {
    x: Math.round((cx + dx * t + ux * gap) * 10) / 10,
    y: Math.round((cy + dy * t + uy * gap) * 10) / 10,
  };
}

/**
 * Normalizes AI-friendly shorthand skeleton elements into valid ExcalidrawElementSkeleton objects:
 * - `label: "Hello"` -> `label: { text: "Hello" }`
 * - `start: "box1"` -> `start: { id: "box1" }`, `end: "box2"` -> `end: { id: "box2" }`
 * - Computes exact edge-to-edge arrow endpoints for bound arrows when omitted
 * - Ensures `frame.children` is always an array & `freedraw` elements have full required fields
 */
function normalizeSkeletons(
  input: CompactSketchElement[],
  referenceElements: Record<string, unknown>[] = []
): { skeletons: ExcalidrawElementSkeleton[]; warnings: string[] } {
  const warnings: string[] = [];
  const lookup = new Map<string, { type: string; x: number; y: number; width: number; height: number }>();

  const registerRect = (el: Record<string, unknown>) => {
    if (typeof el.id !== 'string') return;
    lookup.set(el.id, {
      type: typeof el.type === 'string' ? el.type : 'rectangle',
      x: typeof el.x === 'number' ? el.x : 0,
      y: typeof el.y === 'number' ? el.y : 0,
      width: typeof el.width === 'number' ? el.width : 140,
      height: typeof el.height === 'number' ? el.height : 60,
    });
  };

  for (const el of referenceElements) registerRect(el);
  for (const el of input) registerRect(el);

  const skeletons: ExcalidrawElementSkeleton[] = [];

  for (const rawEl of input) {
    if (!rawEl || typeof rawEl !== 'object' || typeof rawEl.type !== 'string') {
      warnings.push('Skipped malformed element without a valid "type".');
      continue;
    }

    const el: Record<string, unknown> = { ...rawEl };

    // Normalize shorthand `label: "Text"` -> `label: { text: "Text" }` (inheriting container strokeColor if set)
    if (typeof el.label === 'string') {
      el.label = {
        text: el.label,
        ...(typeof el.strokeColor === 'string' ? { strokeColor: el.strokeColor } : {}),
      };
    } else if (el.label && typeof el.label === 'object' && typeof el.strokeColor === 'string') {
      const lbl = el.label as Record<string, unknown>;
      if (!lbl.strokeColor) {
        el.label = { ...lbl, strokeColor: el.strokeColor };
      }
    }

    // Fill defaults for freedraw elements (convertToExcalidrawElements passes them through raw)
    if (el.type === 'freedraw') {
      skeletons.push(completeFreedrawElement(el) as unknown as ExcalidrawElementSkeleton);
      continue;
    }

    // Normalize frame children
    if (el.type === 'frame' || el.type === 'magicframe') {
      if (!Array.isArray(el.children)) {
        el.children = [];
      }
    }

    // Normalize arrow / line shorthand bindings & compute true edge-to-edge geometry
    if (el.type === 'arrow' || el.type === 'line') {
      if (typeof el.start === 'string') el.start = { id: el.start };
      if (typeof el.end === 'string') el.end = { id: el.end };

      const startId = (el.start as { id?: string } | undefined)?.id;
      const endId = (el.end as { id?: string } | undefined)?.id;
      const startBox = startId ? lookup.get(startId) : undefined;
      const endBox = endId ? lookup.get(endId) : undefined;

      if (!Array.isArray(el.points) && startBox && endBox && el.width === undefined && el.height === undefined) {
        const scx = startBox.x + startBox.width / 2;
        const scy = startBox.y + startBox.height / 2;
        const ecx = endBox.x + endBox.width / 2;
        const ecy = endBox.y + endBox.height / 2;
        const p1 = edgePointToward(startBox, ecx, ecy, 8);
        const p2 = edgePointToward(endBox, scx, scy, 8);
        const dx = Math.round((p2.x - p1.x) * 10) / 10;
        const dy = Math.round((p2.y - p1.y) * 10) / 10;
        el.x = p1.x;
        el.y = p1.y;
        el.points = [
          [0, 0],
          [dx, dy],
        ];
        el.width = Math.abs(dx);
        el.height = Math.abs(dy);
      } else {
        if (typeof el.x !== 'number') {
          el.x = startBox ? startBox.x + startBox.width / 2 : 0;
        }
        if (typeof el.y !== 'number') {
          el.y = startBox ? startBox.y + startBox.height / 2 : 0;
        }
      }
    }

    // Default x/y for shapes and text if omitted
    if (typeof el.x !== 'number') el.x = 0;
    if (typeof el.y !== 'number') el.y = 0;

    if (!el.id) {
      el.id = `el_${crypto.randomUUID().slice(0, 8)}`;
    }

    skeletons.push(el as unknown as ExcalidrawElementSkeleton);
  }

  return { skeletons, warnings };
}

/**
 * Hydrates an array of compact skeleton elements into full Excalidraw elements using
 * `@excalidraw/excalidraw`'s `convertToExcalidrawElements` (preserving caller IDs).
 */
async function convertSkeletonsToElements(
  items: CompactSketchElement[],
  referenceElements: Record<string, unknown>[] = []
): Promise<{ elements: Record<string, unknown>[]; warnings: string[] }> {
  const { skeletons, warnings } = normalizeSkeletons(items, referenceElements);
  if (skeletons.length === 0) return { elements: [], warnings };
  // Excalidraw keeps only one element per ID.
  const ids = items.map(item => item?.id).filter(Boolean);
  const repeated = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  if (repeated.length) warnings.push(`Repeated element IDs, only one of each was kept: ${repeated.join(', ')}. Give each element its own ID.`);

  const excalidrawMod = await import('@excalidraw/excalidraw');
  const labels = items.flatMap(({ text, label }) => [text, typeof label === 'string' ? label : label?.text].filter(t => typeof t === 'string'));
  // Without the font the text still appears, only its measured width can be off.
  await loadLabelFont(excalidrawMod, labels).catch(() => {});
  const converted = excalidrawMod.convertToExcalidrawElements(skeletons, {
    regenerateIds: false,
  });
  const restored = excalidrawMod.restoreElements(converted, null);
  return {
    elements: restored.filter((el) => !el.isDeleted) as unknown as Record<string, unknown>[],
    warnings,
  };
}

/**
 * Applies a surgical in-place patch (`{ add?, update?, remove?, appState? }`) onto an existing
 * SketchData without disturbing untouched strokes, images, frames, or bindings.
 */
export async function applySketchPatch(
  existing: SketchData,
  patch: SketchPatchInput
): Promise<HydrateSketchResult> {
  const warnings: string[] = [];
  const excalidrawMod = await import('@excalidraw/excalidraw');

  // Deep-clone existing active elements so we never mutate React state in place
  let elements: Record<string, unknown>[] = structuredClone(
    (existing.elements ?? []).filter((el) => el && !el.isDeleted)
  );

  // 1. REMOVE elements (and any bound text belonging to them, plus clean up dangling bindings)
  if (Array.isArray(patch.remove) && patch.remove.length > 0) {
    const removeSet = new Set(patch.remove);
    // Also remove bound text elements whose container is being removed
    for (const el of elements) {
      if (el.type === 'text' && typeof el.containerId === 'string' && removeSet.has(el.containerId)) {
        if (typeof el.id === 'string') removeSet.add(el.id);
      }
    }
    elements = elements
      .filter((el) => typeof el.id !== 'string' || !removeSet.has(el.id))
      .map((el) => {
        const next = { ...el };
        let touched = false;
        if (Array.isArray(next.boundElements)) {
          const filtered = (next.boundElements as Array<{ id: string }>).filter((b) => !removeSet.has(b.id));
          if (filtered.length !== (next.boundElements as unknown[]).length) {
            next.boundElements = filtered.length > 0 ? filtered : null;
            touched = true;
          }
        }
        const sb = next.startBinding as { elementId?: string } | null | undefined;
        if (sb?.elementId && removeSet.has(sb.elementId)) {
          next.startBinding = null;
          touched = true;
        }
        const eb = next.endBinding as { elementId?: string } | null | undefined;
        if (eb?.elementId && removeSet.has(eb.elementId)) {
          next.endBinding = null;
          touched = true;
        }
        if (touched) {
          next.version = (typeof next.version === 'number' ? next.version : 1) + 1;
          next.versionNonce = Math.floor(Math.random() * 2 ** 31);
        }
        return next;
      });
  }

  // 2. UPDATE existing elements in place by ID
  if (Array.isArray(patch.update) && patch.update.length > 0) {
    for (const upd of patch.update) {
      if (!upd || typeof upd.id !== 'string') continue;
      const idx = elements.findIndex((el) => el.id === upd.id);
      if (idx < 0) {
        warnings.push(`update: no element found with id "${upd.id}".`);
        continue;
      }

      const target = { ...elements[idx] };
      const prevStrokeColor = target.strokeColor;
      const { id: _id, label, ...restProps } = upd;

      // Apply direct property updates
      for (const [k, v] of Object.entries(restProps)) {
        if (v !== undefined) target[k] = v;
      }
      if (target.type === 'text' && typeof restProps.text === 'string') {
        target.originalText = restProps.text;
      }
      target.version = (typeof target.version === 'number' ? target.version : 1) + 1;
      target.versionNonce = Math.floor(Math.random() * 2 ** 31);
      target.updated = Date.now();
      elements[idx] = target;

      // Handle `label` update (or sync bound text color when container strokeColor changed)
      const boundIdx = elements.findIndex((el) => el.type === 'text' && el.containerId === upd.id);
      if (label !== undefined) {
        const labelObj = typeof label === 'string' ? { text: label } : label;
        const inheritedStroke =
          labelObj.strokeColor ??
          (typeof restProps.strokeColor === 'string' ? restProps.strokeColor : undefined);
        if (boundIdx >= 0) {
          const boundText = {
            ...elements[boundIdx],
            text: labelObj.text,
            originalText: labelObj.text,
            ...(labelObj.fontSize !== undefined ? { fontSize: labelObj.fontSize } : {}),
            ...(inheritedStroke !== undefined ? { strokeColor: inheritedStroke } : {}),
            version: (typeof elements[boundIdx].version === 'number' ? (elements[boundIdx].version as number) : 1) + 1,
            versionNonce: Math.floor(Math.random() * 2 ** 31),
            updated: Date.now(),
          };
          elements[boundIdx] = boundText;
        } else if (labelObj.text) {
          // Create a new bound text element via convertToExcalidrawElements on a temporary copy
          const temp = await convertSkeletonsToElements([
            {
              id: upd.id,
              type: String(target.type),
              x: typeof target.x === 'number' ? target.x : 0,
              y: typeof target.y === 'number' ? target.y : 0,
              width: typeof target.width === 'number' ? target.width : 140,
              height: typeof target.height === 'number' ? target.height : 60,
              label: {
                ...labelObj,
                ...(inheritedStroke !== undefined ? { strokeColor: inheritedStroke } : {}),
              },
            },
          ]);
          const createdText = temp.elements.find((e) => e.type === 'text' && e.containerId === upd.id);
          if (createdText && typeof createdText.id === 'string') {
            elements.push(createdText);
            const curBound = Array.isArray(target.boundElements)
              ? [...(target.boundElements as Array<{ id: string; type: string }>)]
              : [];
            curBound.push({ id: createdText.id, type: 'text' });
            target.boundElements = curBound;
            elements[idx] = target;
          }
        }
      } else if (
        boundIdx >= 0 &&
        typeof restProps.strokeColor === 'string' &&
        elements[boundIdx].strokeColor === prevStrokeColor
      ) {
        elements[boundIdx] = {
          ...elements[boundIdx],
          strokeColor: restProps.strokeColor,
          version: (typeof elements[boundIdx].version === 'number' ? (elements[boundIdx].version as number) : 1) + 1,
          versionNonce: Math.floor(Math.random() * 2 ** 31),
          updated: Date.now(),
        };
      }
    }
  }

  // 3. ADD new elements (including arrows whose start/end reference EXISTING elements!)
  if (Array.isArray(patch.add) && patch.add.length > 0) {
    // Identify any existing elements referenced by new arrows or frames so convertToExcalidrawElements can bind them!
    const newIds = new Set(patch.add.map((e) => e.id).filter(Boolean) as string[]);
    const referencedExistingIds = new Set<string>();

    for (const item of patch.add) {
      const sId = typeof item.start === 'string' ? item.start : item.start?.id;
      const eId = typeof item.end === 'string' ? item.end : item.end?.id;
      if (sId && !newIds.has(sId)) referencedExistingIds.add(sId);
      if (eId && !newIds.has(eId)) referencedExistingIds.add(eId);
      if (Array.isArray(item.children)) {
        for (const cid of item.children) {
          if (!newIds.has(cid)) referencedExistingIds.add(cid);
        }
      }
    }

    // Build proxy skeletons for any referenced existing elements so Excalidraw computes real edge bindings
    const proxies: CompactSketchElement[] = [];
    for (const refId of referencedExistingIds) {
      const existingEl = elements.find((e) => e.id === refId);
      if (!existingEl) continue;
      proxies.push({
        id: refId,
        type: String(existingEl.type),
        x: typeof existingEl.x === 'number' ? existingEl.x : 0,
        y: typeof existingEl.y === 'number' ? existingEl.y : 0,
        width: typeof existingEl.width === 'number' ? existingEl.width : 140,
        height: typeof existingEl.height === 'number' ? existingEl.height : 60,
      });
    }

    const { elements: hydrated, warnings: addWarnings } = await convertSkeletonsToElements(
      [...proxies, ...patch.add],
      elements
    );
    warnings.push(...addWarnings);

    // Merge newly created bindings back onto the real existing elements, and append truly new elements
    for (const h of hydrated) {
      const hid = typeof h.id === 'string' ? h.id : '';
      if (referencedExistingIds.has(hid)) {
        // Copy any new arrow boundElements from proxy back onto the real existing element
        const existingIdx = elements.findIndex((e) => e.id === hid);
        if (existingIdx >= 0 && Array.isArray(h.boundElements)) {
          const cur = elements[existingIdx];
          const existingBound = Array.isArray(cur.boundElements)
            ? [...(cur.boundElements as Array<{ id: string; type: string }>)]
            : [];
          const existingBoundIds = new Set(existingBound.map((b) => b.id));
          for (const b of h.boundElements as Array<{ id: string; type: string }>) {
            if (!existingBoundIds.has(b.id)) {
              existingBound.push(b);
            }
          }
          elements[existingIdx] = {
            ...cur,
            boundElements: existingBound,
            ...(typeof h.frameId === 'string' && h.frameId ? { frameId: h.frameId } : {}),
            version: (typeof cur.version === 'number' ? cur.version : 1) + 1,
            versionNonce: Math.floor(Math.random() * 2 ** 31),
          };
        }
      } else {
        elements.push(h);
      }
    }
  }

  const restored = excalidrawMod.restoreElements(
    elements as unknown as ExcalidrawElement[],
    null
  ) as unknown as Record<string, unknown>[];
  const nonDeleted = restored.filter((el) => !el.isDeleted);
  const fileIds = extractReferencedFileIds(nonDeleted);

  return {
    mode: 'patch',
    warnings,
    sketch: {
      elements: nonDeleted,
      appState: {
        ...(existing.appState ?? {}),
        ...(patch.appState ?? {}),
      },
      ...(fileIds.length > 0 ? { fileIds } : {}),
    },
  };
}

/**
 * Parses and hydrates any AI or user input into a valid SketchData:
 * - Bare array `[...]` of compact skeleton elements
 * - Full or compact `{ elements: [...], appState?, files? }` JSON
 * - Incremental patch `{ add?, update?, remove?, appState? }` (applied in place on `existing`)
 * - Accepts raw JS objects or JSON strings (with or without markdown fences)
 */
export async function hydrateSketchInput(
  input: string | unknown,
  existing?: SketchData
): Promise<HydrateSketchResult> {
  let parsed: unknown = input;
  if (typeof input === 'string') {
    const clean = unwrapJsonFence(input);
    if (!clean) {
      return {
        mode: 'replace',
        warnings: [],
        sketch: { elements: [], appState: existing?.appState },
      };
    }
    parsed = JSON.parse(clean);
  }

  // Case 1: Bare array of elements
  if (Array.isArray(parsed)) {
    const arr = parsed as Record<string, unknown>[];
    if (isRawExcalidrawElementArray(arr)) {
      const excalidrawMod = await import('@excalidraw/excalidraw');
      const restored = excalidrawMod.restoreElements(
        arr as unknown as ExcalidrawElement[],
        null
      ) as unknown as Record<string, unknown>[];
      const nonDeleted = restored.filter((el) => !el.isDeleted);
      const fileIds = extractReferencedFileIds(nonDeleted);
      return {
        mode: 'replace',
        warnings: [],
        sketch: {
          elements: nonDeleted,
          appState: existing?.appState,
          ...(fileIds.length > 0 ? { fileIds } : {}),
        },
      };
    }
    const { elements, warnings } = await convertSkeletonsToElements(arr as CompactSketchElement[]);
    const fileIds = extractReferencedFileIds(elements);
    return {
      mode: 'replace',
      warnings,
      sketch: {
        elements,
        appState: existing?.appState,
        ...(fileIds.length > 0 ? { fileIds } : {}),
      },
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Expected a JSON array of elements, { elements: [...] }, or a patch { add, update, remove }.');
  }

  const obj = parsed as Record<string, unknown>;

  // Case 2: In-place patch `{ add?, update?, remove?, appState? }`
  if (!Array.isArray(obj.elements) && ('add' in obj || 'update' in obj || 'remove' in obj)) {
    return applySketchPatch(existing ?? { elements: [] }, obj as SketchPatchInput);
  }

  // Case 3: `{ elements: [...], appState?, files? }`
  if (!Array.isArray(obj.elements)) {
    throw new Error('JSON object must contain an "elements" array or patch keys ("add", "update", "remove").');
  }

  if (obj.files && typeof obj.files === 'object') {
    await saveSketchFiles(obj.files as Record<string, StoredSketchFile>);
  }

  const rawAppState = obj.appState as
    | { viewBackgroundColor?: string; gridSize?: number | null; gridStep?: number }
    | undefined;
  const appState = rawAppState
    ? {
        ...(rawAppState.viewBackgroundColor !== undefined
          ? { viewBackgroundColor: rawAppState.viewBackgroundColor }
          : {}),
        ...(rawAppState.gridSize !== undefined ? { gridSize: rawAppState.gridSize } : {}),
        ...(rawAppState.gridStep !== undefined ? { gridStep: rawAppState.gridStep } : {}),
      }
    : existing?.appState;

  const arr = obj.elements as Record<string, unknown>[];
  if (arr.length === 0) {
    return { mode: 'replace', warnings: [], sketch: { elements: [], appState } };
  }

  if (isRawExcalidrawElementArray(arr)) {
    const excalidrawMod = await import('@excalidraw/excalidraw');
    const restored = excalidrawMod.restoreElements(
      arr as unknown as ExcalidrawElement[],
      null
    ) as unknown as Record<string, unknown>[];
    const nonDeleted = restored.filter((el) => !el.isDeleted);
    const fileIds = extractReferencedFileIds(nonDeleted);
    return {
      mode: 'replace',
      warnings: [],
      sketch: {
        elements: nonDeleted,
        appState,
        ...(fileIds.length > 0 ? { fileIds } : {}),
      },
    };
  }

  const { elements, warnings } = await convertSkeletonsToElements(arr as CompactSketchElement[]);
  const fileIds = extractReferencedFileIds(elements);
  return {
    mode: 'replace',
    warnings,
    sketch: {
      elements,
      appState,
      ...(fileIds.length > 0 ? { fileIds } : {}),
    },
  };
}
