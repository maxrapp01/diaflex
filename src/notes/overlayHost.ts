/**
 * Where capture UI (overlay, ask box, toasts) must render. A modal <dialog> (the popped-out
 * diagram/sketch) sits in the browser's top layer and makes everything outside it inert, so
 * while one is open the capture UI goes inside it; otherwise it goes on document.body.
 */
export function openLightbox(): HTMLDialogElement | null {
  return document.querySelector<HTMLDialogElement>('dialog.diagram-lightbox[open]');
}

export function overlayHost(): HTMLElement {
  return openLightbox() ?? document.body;
}
