import type { BinaryFiles } from '@excalidraw/excalidraw/types';
import type { ExcalidrawElement, NonDeleted } from '@excalidraw/excalidraw/element/types';
import { loadSketchFiles, saveSketchFiles, type StoredSketchFile } from '../store/sketchFilesDb';
import type { SketchData } from '../types/model';

/**
 * Computes a compact deterministic fingerprint of a SketchData object so we only
 * persist updates or regenerate SVG previews when the scene actually changed.
 */
export function computeSketchSignature(sketch: SketchData): string {
  const els = (sketch.elements ?? []).filter((el) => !el.isDeleted);
  const parts: string[] = [
    String(els.length),
    sketch.appState?.viewBackgroundColor ?? '#ffffff',
    (sketch.fileIds ?? []).slice().sort().join(','),
  ];
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    parts.push(`${String(el.id ?? '')}:${String(el.version ?? 0)}:${String(el.versionNonce ?? 0)}`);
  }
  return parts.join('|');
}

/** Extracts active (non-deleted) image fileIds referenced by elements. */
export function extractReferencedFileIds(elements: readonly Record<string, unknown>[]): string[] {
  const ids = new Set<string>();
  for (const el of elements) {
    if (el.isDeleted) continue;
    if (el.type === 'image' && typeof el.fileId === 'string' && el.fileId) {
      ids.add(el.fileId);
    }
  }
  return Array.from(ids);
}

/**
 * Renders a SketchData scene (including any IndexedDB-backed images) to a standalone SVG string.
 * Lazily imports `@excalidraw/excalidraw` so pages without sketches pay zero bundle cost.
 */
export async function renderSketchToSvgString(
  sketch: SketchData,
  theme: 'light' | 'dark',
  options?: { embedScene?: boolean; padding?: number; exportBackground?: boolean }
): Promise<{ svg: string; width: number; height: number; originX: number; originY: number } | null> {
  const nonDeleted = (sketch.elements ?? []).filter(
    (el) => !el.isDeleted
  ) as unknown as NonDeleted<ExcalidrawElement>[];
  if (nonDeleted.length === 0) return null;

  const padding = options?.padding ?? 18;
  const fileIds = sketch.fileIds?.length ? sketch.fileIds : extractReferencedFileIds(sketch.elements ?? []);
  const [excalidrawMod, storedFiles] = await Promise.all([
    import('@excalidraw/excalidraw'),
    loadSketchFiles(fileIds),
  ]);

  const [minX, minY] = excalidrawMod.getCommonBounds(nonDeleted);
  const files = storedFiles as unknown as BinaryFiles;
  const svgEl = await excalidrawMod.exportToSvg({
    elements: nonDeleted,
    files,
    exportPadding: padding,
    appState: {
      exportBackground: options?.exportBackground ?? true,
      exportWithDarkMode: theme === 'dark',
      exportEmbedScene: Boolean(options?.embedScene),
      exportScale: 1,
      viewBackgroundColor: sketch.appState?.viewBackgroundColor ?? '#ffffff',
    },
  });

  // Always use 1x scene-unit dimensions from viewBox so View-mode pan/zoom matches Excalidraw 1:1 on Retina displays
  const vb = (svgEl.getAttribute('viewBox') || '').trim().split(/\s+/).map(Number);
  const width = (vb.length === 4 && vb[2] > 0 ? vb[2] : parseFloat(svgEl.getAttribute('width') || '0')) || 600;
  const height = (vb.length === 4 && vb[3] > 0 ? vb[3] : parseFloat(svgEl.getAttribute('height') || '0')) || 400;

  svgEl.setAttribute('width', String(width));
  svgEl.setAttribute('height', String(height));
  if (!svgEl.getAttribute('viewBox')) {
    svgEl.setAttribute('viewBox', `0 0 ${width} ${height}`);
  }

  return {
    svg: new XMLSerializer().serializeToString(svgEl),
    width,
    height,
    originX: minX - padding,
    originY: minY - padding,
  };
}

/**
 * Renders a SketchData scene to a PNG data URL for visual inspection (e.g. AI visual feedback).
 */
export async function renderSketchToPngDataUrl(
  sketch: SketchData,
  theme: 'light' | 'dark' = 'light',
  options?: { padding?: number }
): Promise<{ dataURL: string; width: number; height: number } | null> {
  const nonDeleted = (sketch.elements ?? []).filter(
    (el) => !el.isDeleted
  ) as unknown as NonDeleted<ExcalidrawElement>[];
  if (nonDeleted.length === 0) return null;

  const fileIds = sketch.fileIds?.length ? sketch.fileIds : extractReferencedFileIds(sketch.elements ?? []);
  const [excalidrawMod, storedFiles] = await Promise.all([
    import('@excalidraw/excalidraw'),
    loadSketchFiles(fileIds),
  ]);

  const files = storedFiles as unknown as BinaryFiles;
  const canvas = await excalidrawMod.exportToCanvas({
    elements: nonDeleted,
    files,
    exportPadding: options?.padding ?? 24,
    appState: {
      exportBackground: true,
      exportWithDarkMode: theme === 'dark',
      viewBackgroundColor: sketch.appState?.viewBackgroundColor ?? '#ffffff',
    },
  });

  return {
    dataURL: canvas.toDataURL('image/png'),
    width: canvas.width,
    height: canvas.height,
  };
}

/** Serializes SketchData into a portable `.excalidraw` JSON payload (without bulky binary files). */
export function serializeSketchToExcalidrawJson(sketch: SketchData): string {
  return JSON.stringify(
    {
      type: 'excalidraw',
      version: 2,
      source: 'diaflex',
      elements: sketch.elements ?? [],
      appState: {
        viewBackgroundColor: sketch.appState?.viewBackgroundColor ?? '#ffffff',
        ...(sketch.appState?.gridSize !== undefined ? { gridSize: sketch.appState.gridSize } : {}),
        ...(sketch.appState?.gridStep !== undefined ? { gridStep: sketch.appState.gridStep } : {}),
      },
      ...(sketch.fileIds?.length ? { fileIds: sketch.fileIds } : {}),
    },
    null,
    2
  );
}

/** Parses a JSON string (e.g. from an ```excalidraw fence or .excalidraw file) into SketchData. */
export async function parseExcalidrawJson(rawJson: string): Promise<SketchData | null> {
  try {
    const parsed = JSON.parse(rawJson) as {
      type?: string;
      elements?: Record<string, unknown>[];
      appState?: {
        viewBackgroundColor?: string;
        gridSize?: number | null;
        gridStep?: number;
      };
      files?: Record<string, StoredSketchFile>;
      fileIds?: string[];
    };
    if (!parsed || !Array.isArray(parsed.elements)) return null;

    if (parsed.files && typeof parsed.files === 'object') {
      await saveSketchFiles(parsed.files);
    }

    const elements = parsed.elements.filter((el) => el && typeof el === 'object' && !el.isDeleted);
    const referenced = extractReferencedFileIds(elements);
    const fileIds = referenced.length > 0 ? referenced : parsed.fileIds;

    return {
      elements,
      appState: parsed.appState
        ? {
            viewBackgroundColor: parsed.appState.viewBackgroundColor,
            gridSize: parsed.appState.gridSize,
            gridStep: parsed.appState.gridStep,
          }
        : undefined,
      ...(fileIds && fileIds.length > 0 ? { fileIds } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Loads an `.excalidraw` or `.excalidraw.svg` file, persists any embedded images into IndexedDB,
 * and returns a clean SketchData object.
 */
export async function parseExcalidrawFile(file: File): Promise<{ title: string; sketch: SketchData } | null> {
  const title = file.name.replace(/(\.excalidraw)?\.(json|svg|excalidraw)$/i, '') || 'Imported Sketch';

  if (file.name.toLowerCase().endsWith('.excalidraw')) {
    const text = await file.text();
    const sketch = await parseExcalidrawJson(text);
    return sketch ? { title, sketch } : null;
  }

  // .excalidraw.svg or .svg with embedded Excalidraw scene
  try {
    const excalidrawMod = await import('@excalidraw/excalidraw');
    const loaded = await excalidrawMod.loadFromBlob(file, null, null);
    if (!loaded || !Array.isArray(loaded.elements)) return null;

    if (loaded.files && typeof loaded.files === 'object') {
      await saveSketchFiles(loaded.files as unknown as Record<string, StoredSketchFile>);
    }

    const elements = (loaded.elements as unknown as Record<string, unknown>[]).filter((el) => !el.isDeleted);
    const fileIds = extractReferencedFileIds(elements);

    return {
      title,
      sketch: {
        elements,
        appState: loaded.appState
          ? {
              viewBackgroundColor: loaded.appState.viewBackgroundColor,
              gridSize: loaded.appState.gridSize ?? undefined,
              gridStep: loaded.appState.gridStep,
            }
          : undefined,
        ...(fileIds.length > 0 ? { fileIds } : {}),
      },
    };
  } catch {
    return null;
  }
}
