import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { loadPdfFile, updatePdfTextCache } from '../store/pdfFilesDb';

type PdfJsModule = typeof import('pdfjs-dist');

let pdfJsPromise: Promise<PdfJsModule> | null = null;

/** Lazily loads pdfjs-dist and configures the bundled Vite worker URL once. */
export async function getPdfJs(): Promise<PdfJsModule> {
  if (!pdfJsPromise) {
    pdfJsPromise = import('pdfjs-dist').then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      return mod;
    });
  }
  return pdfJsPromise;
}

/** Opens a PDFDocumentProxy from a raw ArrayBuffer along with its cleanup handle. */
export async function openPdfDocument(
  data: ArrayBuffer
): Promise<{ doc: PDFDocumentProxy; destroy: () => Promise<void> }> {
  const pdfjs = await getPdfJs();
  const copy = new Uint8Array(data.slice(0));
  const task = pdfjs.getDocument({ data: copy });
  const doc = await task.promise;
  return {
    doc,
    destroy: () => task.destroy(),
  };
}

/** Joins PDF.js TextContent items into clean readable paragraphs/lines. */
export async function extractPageText(page: PDFPageProxy): Promise<string> {
  return formatPageText(await page.getTextContent());
}

export function formatPageText(tc: Awaited<ReturnType<PDFPageProxy['getTextContent']>>): string {
  const parts: string[] = [];
  let prevY: number | null = null;

  for (const item of tc.items) {
    if (!('str' in item)) continue;
    const str = item.str;
    const y = Array.isArray(item.transform) ? Number(item.transform[5]) : null;

    if (prevY !== null && y !== null && Math.abs(y - prevY) > 6) {
      parts.push('\n');
    } else if (parts.length > 0 && str && !parts[parts.length - 1].endsWith(' ') && !parts[parts.length - 1].endsWith('\n') && !str.startsWith(' ')) {
      parts.push(' ');
    }
    parts.push(str);
    if (y !== null) prevY = y;
    if ('hasEOL' in item && item.hasEOL) {
      parts.push('\n');
    }
  }

  return parts
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Extracts and caches text for every page of a stored PDF (used by in-PDF search
 * and the AI live bridge `getPdfText` / `getPage` endpoints).
 */
export async function getOrExtractPdfTexts(fileId: string): Promise<{
  pageCount: number;
  pageTexts: string[];
} | null> {
  const stored = await loadPdfFile(fileId);
  if (!stored) return null;
  if (stored.pageTexts && stored.pageCount === stored.pageTexts.length) {
    return { pageCount: stored.pageCount, pageTexts: stored.pageTexts };
  }

  const { doc, destroy } = await openPdfDocument(stored.data);
  try {
    const texts: string[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      texts.push(await extractPageText(page));
      page.cleanup();
    }
    await updatePdfTextCache(fileId, doc.numPages, texts);
    return { pageCount: doc.numPages, pageTexts: texts };
  } finally {
    await destroy();
  }
}

/**
 * Renders a single 1-based page of a stored PDF to a crisp PNG data URL so AI agents
 * can visually inspect figures, tables, plots, and equations via `pnpm diaflex render`.
 */
export async function renderPdfPageToPngDataUrl(
  fileId: string,
  pageNumber = 1,
  scale = 1.75
): Promise<{ dataURL: string; width: number; height: number; pageNumber: number; pageCount: number } | null> {
  const stored = await loadPdfFile(fileId);
  if (!stored) return null;

  const { doc, destroy } = await openPdfDocument(stored.data);
  try {
    const safePage = Math.max(1, Math.min(doc.numPages, Math.round(pageNumber)));
    const page = await doc.getPage(safePage);
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    await page.render({ canvas, viewport }).promise;
    const dataURL = canvas.toDataURL('image/png');
    page.cleanup();

    return {
      dataURL,
      width: canvas.width,
      height: canvas.height,
      pageNumber: safePage,
      pageCount: doc.numPages,
    };
  } finally {
    await destroy();
  }
}
