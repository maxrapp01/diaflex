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
    features: { restoreScrollPosition: true },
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

// The browser exposes hundreds of computed properties per element. Copy the
// layout, text and illustration styles for notes. Full exports use all styles.
const captureStyles = `
  display visibility position top bottom left right z-index float clear box-sizing width height
  min-width min-height max-width max-height aspect-ratio margin-top margin-bottom margin-left
  margin-right padding-top padding-bottom padding-left padding-right border-top-width
  border-right-width border-bottom-width border-left-width border-top-style border-right-style
  border-bottom-style border-left-style border-top-color border-right-color border-bottom-color
  border-left-color border-top-left-radius border-top-right-radius border-bottom-left-radius
  border-bottom-right-radius border-collapse border-spacing table-layout vertical-align
  list-style-type list-style-position background-color background-image background-position
  background-size background-repeat background-clip box-shadow opacity outline-color outline-width
  outline-style outline-offset overflow-x overflow-y text-overflow clip-path object-fit
  object-position transform transform-origin transform-box translate scale rotate flex-grow
  flex-shrink flex-basis flex-direction flex-wrap order align-content align-items align-self
  justify-content justify-items justify-self row-gap column-gap grid-template-columns
  grid-template-rows grid-auto-flow grid-auto-rows grid-auto-columns grid-column-start
  grid-column-end grid-row-start grid-row-end color color-scheme font-size font-weight font-style
  font-family line-height letter-spacing word-spacing text-align text-transform
  text-decoration-line text-decoration-color text-decoration-style text-shadow white-space
  word-break overflow-wrap text-indent tab-size direction fill stroke stroke-width stroke-linecap
  stroke-linejoin stroke-dasharray stroke-dashoffset stroke-opacity fill-opacity fill-rule
  paint-order marker-end marker-start text-anchor dominant-baseline vector-effect filter mask-image
  -webkit-line-clamp -webkit-box-orient -webkit-text-fill-color writing-mode text-rendering
  font-variant-numeric -webkit-text-stroke-width stroke-miterlimit background-position-x
  background-position-y transform-style font-feature-settings unicode-bidi counter-reset
  counter-increment padding-inline-start padding-inline-end box-decoration-break stop-color
  stop-opacity flood-color flood-opacity
`.trim().split(/\s+/);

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
  // Let the editor paint first. A background tab may suspend animation frames.
  await new Promise<void>(resolve => {
    const fallback = setTimeout(resolve, 80);
    requestAnimationFrame(() => {
      clearTimeout(fallback);
      setTimeout(resolve, 0);
    });
  });
  const { createContext, destroyContext, domToCanvas } = await import('modern-screenshot');
  // Cloning a large split workspace otherwise blocks keystrokes in one long task.
  let deadline = performance.now() + 8;
  const context = await createContext(targetEl, {
    includeStyleProperties: captureStyles,
    onCloneEachNode() {
      if (performance.now() < deadline) return;
      return new Promise<void>(resolve => setTimeout(() => {
        deadline = performance.now() + 8;
        resolve();
      }, 0));
    },
    width,
    height,
    scale,
    features: { restoreScrollPosition: true },
    backgroundColor: getComputedStyle(document.body).backgroundColor || '#ffffff',
    filter: (node) =>
      !(
        node instanceof HTMLElement &&
        (node.classList.contains('pdf-drop-overlay') ||
          node.classList.contains('capture-overlay') ||
          node.classList.contains('ask-popup') ||
          node.classList.contains('ask-backdrop') ||
          node.classList.contains('note-toasts'))
      ),
  });
  // The library normally navigates this iframe during cloning. Keep a stable
  // blank document so its body is still available after yielding to input.
  const sandbox = document.createElement('iframe');
  sandbox.style.cssText = 'visibility:hidden;position:fixed;width:0;height:0';
  context.sandbox = document.body.appendChild(sandbox);
  try {
    return { canvas: await domToCanvas(context), shellRect };
  } finally {
    destroyContext(context);
  }
}

/** Loads the screenshot library ahead of time so the first capture is not slower. */
export function prewarmScreenshot(): void {
  void import('modern-screenshot');
}
