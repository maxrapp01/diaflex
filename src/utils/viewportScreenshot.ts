/**
 * Captures a PNG screenshot of the exact live Diaflex viewport (or a single pane)
 * directly inside the open browser tab via lazy-loaded `modern-screenshot`.
 * Preserves live scroll offsets, split panes, PDF canvases, Excalidraw canvases,
 * Mermaid diagrams, columns, and theme without requiring OS screen permissions.
 */

export interface ScreenshotOptions {
  /** 'window' (default), 'workspace' (panes without sidebar), or a specific paneId */
  scope?: 'window' | 'workspace' | 'pane';
  paneId?: string;
  scale?: number;
}

export interface ScreenshotResult {
  dataURL: string;
  width: number;
  height: number;
  scope: 'window' | 'workspace' | 'pane';
  paneId?: string;
}

export async function captureLiveViewportPng(
  opts: ScreenshotOptions = {}
): Promise<ScreenshotResult> {
  const scope = opts.paneId ? 'pane' : opts.scope ?? 'window';
  let targetEl: HTMLElement | null = null;

  if (scope === 'pane' && opts.paneId) {
    targetEl = document.querySelector<HTMLElement>(`[data-pane-id="${CSS.escape(opts.paneId)}"]`);
    if (!targetEl) {
      throw new Error(`Pane "${opts.paneId}" is not currently mounted in the viewport.`);
    }
  } else if (scope === 'workspace') {
    targetEl =
      document.querySelector<HTMLElement>('.workspace-main') ??
      document.querySelector<HTMLElement>('.app-shell') ??
      document.body;
  } else {
    // If a lightbox or modal dialog is open, capture document.body so overlays appear too
    const hasOpenOverlay = Boolean(
      document.querySelector('.lightbox-backdrop, dialog[open]')
    );
    targetEl = hasOpenOverlay
      ? document.body
      : document.querySelector<HTMLElement>('.app-shell') ?? document.body;
  }

  const rect = targetEl.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width || window.innerWidth));
  const height = Math.max(1, Math.round(rect.height || window.innerHeight));
  const scale = opts.scale ?? Math.min(1.5, Math.max(1, window.devicePixelRatio || 1));

  const { domToPng } = await import('modern-screenshot');
  const bg = getComputedStyle(document.body).backgroundColor || '#ffffff';

  const dataURL = await domToPng(targetEl, {
    width,
    height,
    scale,
    backgroundColor: bg,
    filter: (node) => {
      // Skip hidden file inputs and temporary drop overlays
      if (node instanceof HTMLElement) {
        if (node.classList.contains('pdf-drop-overlay')) return false;
      }
      return true;
    },
  });

  return {
    dataURL,
    width: Math.round(width * scale),
    height: Math.round(height * scale),
    scope,
    ...(scope === 'pane' && opts.paneId ? { paneId: opts.paneId } : {}),
  };
}

/**
 * Fast path for capture notes: renders `.app-shell` straight to a canvas (no PNG encode/decode
 * of the whole window). Returns the canvas plus the shell's on-screen rect for cropping.
 */
export async function captureShellCanvas(): Promise<{ canvas: HTMLCanvasElement; shellRect: DOMRect }> {
  const targetEl =
    document.querySelector<HTMLElement>('dialog.diagram-lightbox[open]') ??
    document.querySelector<HTMLElement>('.app-shell') ??
    document.body;
  const shellRect = targetEl.getBoundingClientRect();
  const width = Math.max(1, Math.round(shellRect.width || window.innerWidth));
  const height = Math.max(1, Math.round(shellRect.height || window.innerHeight));
  const scale = Math.min(1.5, Math.max(1, window.devicePixelRatio || 1));
  const { domToCanvas } = await import('modern-screenshot');
  const canvas = await domToCanvas(targetEl, {
    width,
    height,
    scale,
    backgroundColor: getComputedStyle(document.body).backgroundColor || '#ffffff',
    filter: (node) =>
      !(
        node instanceof HTMLElement &&
        (node.classList.contains('pdf-drop-overlay') ||
          node.classList.contains('capture-overlay') ||
          node.classList.contains('ask-popup') ||
          node.classList.contains('note-toasts'))
      ),
  });
  return { canvas, shellRect };
}

/** Loads the screenshot library ahead of time so the first capture is not slower. */
export function prewarmScreenshot(): void {
  void import('modern-screenshot');
}
