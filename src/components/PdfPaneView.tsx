import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Columns2,
  Download,
  FileText,
  Scan,
  Search,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { clearPdfViewState, reportPdfViewState } from '../bridge/liveContext';
import { loadPdfFile, savePdfFile, updatePdfTextCache } from '../store/pdfFilesDb';
import { useWorkspace } from '../store/workspaceStore';
import type { PageItem } from '../types/model';
import { extractPageText, getPdfJs, openPdfDocument } from '../utils/pdfEngine';

interface PdfPaneViewProps {
  page: PageItem;
  paneId: string;
  isSticky: boolean;
}

interface PdfPageItemProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  targetWidth: number;
  defaultAspect: number;
  searchQuery: string;
  isVisible: boolean;
  onTextExtracted: (pageNumber: number, text: string) => void;
  registerPageEl: (pageNumber: number, el: HTMLDivElement | null) => void;
}

const PdfPageCanvas: React.FC<PdfPageItemProps> = ({
  doc,
  pageNumber,
  targetWidth,
  defaultAspect,
  searchQuery,
  isVisible,
  onTextExtracted,
  registerPageEl,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [pageSize, setPageSize] = useState<{ w: number; h: number }>({
    w: targetWidth,
    h: Math.round(targetWidth * defaultAspect),
  });
  const [renderedKey, setRenderedKey] = useState<string>('');

  const renderKey = `${pageNumber}:${Math.round(targetWidth)}`;

  // Render canvas + PDF.js selectable text layer whenever page is near viewport and width changes
  useEffect(() => {
    if (!isVisible || targetWidth < 80) return;
    if (renderedKey === renderKey) return;

    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    (async () => {
      try {
        const [pdfjs, pdfPage] = await Promise.all([getPdfJs(), doc.getPage(pageNumber)]);
        if (cancelled) return;

        const baseVp = pdfPage.getViewport({ scale: 1 });
        const scale = targetWidth / baseVp.width;
        const viewport = pdfPage.getViewport({ scale });

        const cssW = Math.max(1, Math.floor(viewport.width));
        const cssH = Math.max(1, Math.floor(viewport.height));
        setPageSize({ w: cssW, h: cssH });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        const dpr = Math.min(2.5, window.devicePixelRatio || 1);
        canvas.width = Math.max(1, Math.floor(cssW * dpr));
        canvas.height = Math.max(1, Math.floor(cssH * dpr));
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;

        const task = pdfPage.render({
          canvas,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });
        renderTask = task;
        await task.promise;
        if (cancelled) return;

        // Render selectable text layer aligned 1:1 over the canvas
        const textContainer = textLayerRef.current;
        if (textContainer && !cancelled) {
          textContainer.innerHTML = '';
          textContainer.style.setProperty('--scale-factor', String(scale));
          textContainer.style.setProperty('--total-scale-factor', String(scale));
          const textContent = await pdfPage.getTextContent();
          if (cancelled) return;
          const textLayer = new pdfjs.TextLayer({
            textContentSource: textContent,
            container: textContainer,
            viewport,
          });
          await textLayer.render();
          if (!cancelled) {
            const plain = await extractPageText(pdfPage);
            onTextExtracted(pageNumber, plain);
          }
        }

        if (!cancelled) setRenderedKey(renderKey);
      } catch (err) {
        // Ignore cancellation errors when scrolling fast or resizing
        const name = (err as { name?: string })?.name;
        if (name !== 'RenderingCancelledException' && !cancelled) {
          // keep placeholder cleanly
        }
      }
    })();

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {}
    };
  }, [doc, isVisible, onTextExtracted, pageNumber, renderKey, renderedKey, targetWidth]);

  // Highlight matching search spans inside the rendered text layer
  useEffect(() => {
    const container = textLayerRef.current;
    if (!container) return;
    const q = searchQuery.trim().toLowerCase();
    const spans = container.querySelectorAll<HTMLSpanElement>('span');
    spans.forEach((span) => {
      const hit = Boolean(q) && (span.textContent ?? '').toLowerCase().includes(q);
      span.classList.toggle('pdf-search-hit', hit);
    });
  }, [searchQuery, renderedKey]);

  // Keep placeholder dimensions in sync with width changes before rendering
  useEffect(() => {
    if (renderedKey !== renderKey) {
      setPageSize((prev) => {
        const aspect = prev.w > 0 ? prev.h / prev.w : defaultAspect;
        return { w: Math.round(targetWidth), h: Math.round(targetWidth * aspect) };
      });
    }
  }, [defaultAspect, renderKey, renderedKey, targetWidth]);

  return (
    <div
      ref={(el) => {
        wrapperRef.current = el;
        registerPageEl(pageNumber, el);
      }}
      data-pdf-page={pageNumber}
      className="pdf-page-sheet"
      style={{ width: pageSize.w, height: pageSize.h }}
    >
      <canvas ref={canvasRef} className="pdf-page-canvas" />
      <div ref={textLayerRef} className="pdf-text-layer" />
      <span className="pdf-page-badge">{pageNumber}</span>
    </div>
  );
};

export const PdfPaneView: React.FC<PdfPaneViewProps> = ({ page, paneId, isSticky }) => {
  const {
    state,
    openPage,
    createPage,
    togglePaneSticky,
    updatePdfMeta,
  } = useWorkspace();

  const pdfMeta = page.pdf;
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const reattachInputRef = useRef<HTMLInputElement | null>(null);
  const pageElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const pageTextsRef = useRef<Map<number, string>>(new Map());

  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const destroyDocRef = useRef<(() => Promise<void>) | null>(null);
  const [numPages, setNumPages] = useState<number>(pdfMeta?.pageCount ?? 0);
  const [defaultAspect, setDefaultAspect] = useState<number>(1.294); // US Letter fallback
  const [loading, setLoading] = useState<boolean>(true);
  const [missingBinary, setMissingBinary] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [currentPage, setCurrentPage] = useState<number>(pdfMeta?.lastPage ?? 1);
  const [pageInput, setPageInput] = useState<string>(String(pdfMeta?.lastPage ?? 1));
  const [visiblePages, setVisiblePages] = useState<number[]>([pdfMeta?.lastPage ?? 1]);
  const [zoomMode, setZoomMode] = useState<'fit' | 'custom'>('fit');
  const [zoom, setZoom] = useState<number>(1);
  const [containerWidth, setContainerWidth] = useState<number>(640);

  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [matchingPages, setMatchingPages] = useState<number[]>([]);
  const [matchCursor, setMatchCursor] = useState<number>(0);
  const [allTextsReady, setAllTextsReady] = useState<boolean>(false);

  const restoredInitialPageRef = useRef(false);

  const registerPageEl = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    if (el) pageElsRef.current.set(pageNumber, el);
    else pageElsRef.current.delete(pageNumber);
  }, []);

  // Load PDF binary from IndexedDB and open with PDF.js
  useEffect(() => {
    if (!pdfMeta?.fileId) return;
    let cancelled = false;
    let destroyFn: (() => Promise<void>) | null = null;

    setLoading(true);
    setMissingBinary(false);
    setErrorMsg(null);
    setDoc(null);
    pageTextsRef.current.clear();
    setAllTextsReady(false);
    restoredInitialPageRef.current = false;

    (async () => {
      try {
        const stored = await loadPdfFile(pdfMeta.fileId);
        if (cancelled) return;
        if (!stored) {
          setMissingBinary(true);
          setLoading(false);
          return;
        }
        if (stored.pageTexts) {
          stored.pageTexts.forEach((txt, idx) => {
            pageTextsRef.current.set(idx + 1, txt);
          });
          setAllTextsReady(stored.pageTexts.length === stored.pageCount);
        }

        const opened = await openPdfDocument(stored.data);
        if (cancelled) {
          void opened.destroy();
          return;
        }
        destroyFn = opened.destroy;
        destroyDocRef.current = opened.destroy;
        const firstPage = await opened.doc.getPage(1);
        const vp = firstPage.getViewport({ scale: 1 });
        if (!cancelled) {
          setDefaultAspect(vp.height / vp.width);
          setNumPages(opened.doc.numPages);
          setDoc(opened.doc);
          setLoading(false);
          if (pdfMeta.pageCount !== opened.doc.numPages) {
            updatePdfMeta(page.id, { pageCount: opened.doc.numPages });
          }
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to open PDF');
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      clearPdfViewState(page.id);
      if (destroyFn) {
        void destroyFn();
        if (destroyDocRef.current === destroyFn) destroyDocRef.current = null;
      }
    };
  }, [page.id, pdfMeta?.fileId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Track scroller width for responsive Fit-to-Width rendering
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0) setContainerWidth(el.clientWidth);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [doc]);

  // Compute rendered page width in CSS px
  const fitWidth = Math.max(240, containerWidth - 40);
  const targetWidth = zoomMode === 'fit' ? fitWidth : Math.max(240, Math.round(fitWidth * zoom));

  const scrollToPage = useCallback((targetPage: number, smooth = true) => {
    const clamped = Math.max(1, Math.min(numPages || 1, targetPage));
    setCurrentPage(clamped);
    setPageInput(String(clamped));
    const el = pageElsRef.current.get(clamped);
    if (el) {
      el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    }
  }, [numPages]);

  // Restore last viewed page once document mounts
  useEffect(() => {
    if (!doc || restoredInitialPageRef.current) return;
    restoredInitialPageRef.current = true;
    const initial = pdfMeta?.lastPage && pdfMeta.lastPage > 1 && pdfMeta.lastPage <= doc.numPages
      ? pdfMeta.lastPage
      : 1;
    if (initial > 1) {
      window.requestAnimationFrame(() => scrollToPage(initial, false));
    }
  }, [doc, pdfMeta?.lastPage, scrollToPage]);

  // Observe which pages are visible (for lazy rendering + live currentPage tracking)
  useEffect(() => {
    const root = scrollerRef.current;
    if (!root || !doc || numPages === 0) return;

    const visibleSet = new Set<number>();
    const ratios = new Map<number, number>();

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const p = Number((entry.target as HTMLElement).dataset.pdfPage);
          if (!p) continue;
          if (entry.isIntersecting) {
            visibleSet.add(p);
            ratios.set(p, entry.intersectionRatio);
          } else {
            visibleSet.delete(p);
            ratios.delete(p);
          }
        }
        const sorted = Array.from(visibleSet).sort((a, b) => a - b);
        if (sorted.length > 0) {
          setVisiblePages(sorted);
          let bestPage = sorted[0];
          let bestRatio = -1;
          for (const p of sorted) {
            const r = ratios.get(p) ?? 0;
            if (r > bestRatio) {
              bestRatio = r;
              bestPage = p;
            }
          }
          setCurrentPage(bestPage);
          setPageInput(String(bestPage));
        }
      },
      { root, rootMargin: '360px 0px', threshold: [0, 0.15, 0.4, 0.7] }
    );

    for (let p = 1; p <= numPages; p++) {
      const el = pageElsRef.current.get(p);
      if (el) io.observe(el);
    }

    return () => io.disconnect();
  }, [doc, numPages]);

  // Persist last viewed page lightly
  useEffect(() => {
    if (!pdfMeta || currentPage === pdfMeta.lastPage) return;
    const timer = window.setTimeout(() => {
      updatePdfMeta(page.id, { lastPage: currentPage });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [currentPage, page.id, pdfMeta, updatePdfMeta]);

  const publishLivePdfContext = useCallback(() => {
    if (!pdfMeta) return;
    const sel = window.getSelection();
    let selectedText = '';
    if (sel && sel.rangeCount > 0 && scrollerRef.current) {
      const anchor = sel.anchorNode;
      if (anchor && scrollerRef.current.contains(anchor)) {
        selectedText = sel.toString().trim();
      }
    }
    reportPdfViewState(page.id, {
      pageId: page.id,
      fileId: pdfMeta.fileId,
      fileName: pdfMeta.fileName,
      currentPage,
      visiblePages,
      pageCount: numPages || pdfMeta.pageCount || 0,
      selectedText: selectedText || undefined,
      currentPageText: pageTextsRef.current.get(currentPage) || undefined,
    });
  }, [currentPage, numPages, page.id, pdfMeta, visiblePages]);

  useEffect(() => {
    publishLivePdfContext();
  }, [publishLivePdfContext]);

  useEffect(() => {
    const onSelChange = () => publishLivePdfContext();
    document.addEventListener('selectionchange', onSelChange);
    return () => document.removeEventListener('selectionchange', onSelChange);
  }, [publishLivePdfContext]);

  const handleTextExtracted = useCallback(
    (pageNumber: number, text: string) => {
      pageTextsRef.current.set(pageNumber, text);
      if (pageNumber === currentPage) publishLivePdfContext();
    },
    [currentPage, publishLivePdfContext]
  );

  // Extract full text lazily when the user opens in-PDF search
  useEffect(() => {
    if (!searchOpen || !doc || !pdfMeta?.fileId || allTextsReady) return;
    let cancelled = false;
    (async () => {
      const texts: string[] = [];
      for (let p = 1; p <= doc.numPages; p++) {
        if (cancelled) return;
        const cached = pageTextsRef.current.get(p);
        if (cached !== undefined) {
          texts.push(cached);
        } else {
          const pdfPage = await doc.getPage(p);
          const txt = await extractPageText(pdfPage);
          pageTextsRef.current.set(p, txt);
          texts.push(txt);
        }
      }
      if (!cancelled) {
        setAllTextsReady(true);
        void updatePdfTextCache(pdfMeta.fileId, doc.numPages, texts);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [allTextsReady, doc, pdfMeta?.fileId, searchOpen]);

  // Update search matches across extracted page texts
  useEffect(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !doc) {
      setMatchingPages([]);
      setMatchCursor(0);
      return;
    }
    const hits: number[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const txt = (pageTextsRef.current.get(p) ?? '').toLowerCase();
      if (txt.includes(q)) hits.push(p);
    }
    setMatchingPages(hits);
    setMatchCursor(0);
    if (hits.length > 0 && !visiblePages.includes(hits[0])) {
      scrollToPage(hits[0]);
    }
  }, [allTextsReady, doc, searchQuery]); // eslint-disable-line react-hooks/exhaustive-deps

  const jumpMatch = (delta: number) => {
    if (matchingPages.length === 0) return;
    const nextIdx = (matchCursor + delta + matchingPages.length) % matchingPages.length;
    setMatchCursor(nextIdx);
    scrollToPage(matchingPages[nextIdx]);
  };

  // Open or create a linked companion Notes page in a split pane right beside this PDF!
  const openSplitNotes = useCallback(() => {
    if (!isSticky) togglePaneSticky(paneId);

    // Reuse an existing child notes page if one already exists
    const existingChild = Object.values(state.pages)
      .filter((p) => p.parentId === page.id && !p.pdf)
      .sort((a, b) => a.order - b.order)[0];

    if (existingChild) {
      openPage(existingChild.id, { newPane: true, sourcePaneId: paneId });
      return;
    }

    const notesTitle = `${page.title} Notes`;
    const intro = [
      `Companion notes for [[${page.title}]].`,
      '',
      '## Key Ideas',
      '',
      '- ',
      '',
      '## Questions & Diagrams',
      '',
      'Ask your AI to explain sections or draw a Mermaid flowchart / Excalidraw sketch right here while you read.',
    ].join('\n');

    createPage(
      page.id,
      notesTitle,
      [{ id: `blk-${crypto.randomUUID().slice(0, 8)}`, type: 'markdown', content: intro }],
      { newPane: true, sourcePaneId: paneId }
    );
  }, [createPage, isSticky, openPage, page.id, page.title, paneId, state.pages, togglePaneSticky]);

  const handleDownloadPdf = async () => {
    if (!pdfMeta?.fileId) return;
    const stored = await loadPdfFile(pdfMeta.fileId);
    if (!stored) return;
    const blob = new Blob([stored.data], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = pdfMeta.fileName || `${page.title}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleReattachPdf = async (file: File) => {
    if (!pdfMeta) return;
    const data = await file.arrayBuffer();
    await savePdfFile({
      id: pdfMeta.fileId,
      fileName: file.name,
      data,
      sizeBytes: file.size,
      createdAt: Date.now(),
    });
    updatePdfMeta(page.id, { fileName: file.name, sizeBytes: file.size });
    // Trigger reload
    if (destroyDocRef.current) {
      void destroyDocRef.current();
      destroyDocRef.current = null;
    }
    setMissingBinary(false);
    setLoading(true);
    const opened = await openPdfDocument(data);
    destroyDocRef.current = opened.destroy;
    const firstPage = await opened.doc.getPage(1);
    const vp = firstPage.getViewport({ scale: 1 });
    setDefaultAspect(vp.height / vp.width);
    setNumPages(opened.doc.numPages);
    setDoc(opened.doc);
    setLoading(false);
    updatePdfMeta(page.id, { pageCount: opened.doc.numPages });
  };

  const visibleSet = useMemo(() => {
    const set = new Set<number>(visiblePages);
    for (const p of visiblePages) {
      if (p > 1) set.add(p - 1);
      if (p < numPages) set.add(p + 1);
    }
    return set;
  }, [numPages, visiblePages]);

  const pageNumbers = useMemo(
    () => Array.from({ length: numPages }, (_, i) => i + 1),
    [numPages]
  );

  const zoomPercent = zoomMode === 'fit' ? 'Fit' : `${Math.round(zoom * 100)}%`;

  if (!pdfMeta) return null;

  return (
    <div
      className="pdf-pane-root"
      tabIndex={0}
      onKeyDown={(e) => {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
          e.preventDefault();
          setSearchOpen(true);
          return;
        }
        if (e.key === 'ArrowRight' || e.key === 'PageDown') {
          if (currentPage < numPages) {
            e.preventDefault();
            scrollToPage(currentPage + 1);
          }
        } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
          if (currentPage > 1) {
            e.preventDefault();
            scrollToPage(currentPage - 1);
          }
        }
      }}
    >
      {/* Compact PDF reader toolbar */}
      <div className="pdf-toolbar">
        <div className="pdf-toolbar-group">
          <button
            type="button"
            className="icon-btn"
            disabled={currentPage <= 1}
            title="Previous page"
            aria-label="Previous page"
            onClick={() => scrollToPage(currentPage - 1)}
          >
            <ChevronLeft size={14} />
          </button>
          <form
            className="pdf-page-jump"
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = parseInt(pageInput, 10);
              if (Number.isFinite(parsed)) scrollToPage(parsed);
            }}
          >
            <input
              className="pdf-page-input"
              value={pageInput}
              aria-label="Page number"
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={() => {
                const parsed = parseInt(pageInput, 10);
                if (Number.isFinite(parsed) && parsed !== currentPage) scrollToPage(parsed);
                else setPageInput(String(currentPage));
              }}
            />
            <span className="pdf-page-total">/ {numPages || '…'}</span>
          </form>
          <button
            type="button"
            className="icon-btn"
            disabled={numPages === 0 || currentPage >= numPages}
            title="Next page"
            aria-label="Next page"
            onClick={() => scrollToPage(currentPage + 1)}
          >
            <ChevronRight size={14} />
          </button>
        </div>

        <div className="pdf-toolbar-group">
          <button
            type="button"
            className="icon-btn"
            title="Zoom out"
            aria-label="Zoom out"
            onClick={() => {
              setZoomMode('custom');
              setZoom((z) => Math.max(0.5, Math.round((z - 0.15) * 100) / 100));
            }}
          >
            <ZoomOut size={14} />
          </button>
          <button
            type="button"
            className={`pdf-zoom-pill${zoomMode === 'fit' ? ' active' : ''}`}
            title="Fit PDF to pane width"
            onClick={() => {
              setZoomMode('fit');
              setZoom(1);
            }}
          >
            <Scan size={12} />
            <span>{zoomPercent}</span>
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Zoom in"
            aria-label="Zoom in"
            onClick={() => {
              setZoomMode('custom');
              setZoom((z) => Math.min(2.6, Math.round((z + 0.15) * 100) / 100));
            }}
          >
            <ZoomIn size={14} />
          </button>
          <div className="toolbar-sep" />
          <button
            type="button"
            className={`icon-btn${searchOpen ? ' active' : ''}`}
            title="Search text in PDF (Cmd+F)"
            aria-label="Search text in PDF"
            onClick={() => setSearchOpen((v) => !v)}
          >
            <Search size={14} />
          </button>
        </div>

        <div className="pdf-toolbar-group">
          <button
            type="button"
            className="pdf-notes-btn"
            title="Pin this PDF and open a split notes page beside it"
            onClick={openSplitNotes}
          >
            <Columns2 size={13} />
            <span>Split Notes</span>
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Download original PDF"
            aria-label="Download PDF"
            onClick={handleDownloadPdf}
          >
            <Download size={14} />
          </button>
        </div>
      </div>

      {searchOpen && (
        <div className="pdf-search-bar">
          <Search size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <input
            autoFocus
            className="pdf-search-input"
            placeholder="Search text in PDF…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                jumpMatch(e.shiftKey ? -1 : 1);
              } else if (e.key === 'Escape') {
                setSearchOpen(false);
                setSearchQuery('');
              }
            }}
          />
          {searchQuery.trim() && (
            <span className="pdf-search-count">
              {matchingPages.length > 0
                ? `p.${matchingPages[matchCursor]} (${matchCursor + 1}/${matchingPages.length})`
                : allTextsReady
                  ? 'No matches'
                  : 'Scanning…'}
            </span>
          )}
          <button
            type="button"
            className="icon-btn"
            disabled={matchingPages.length === 0}
            title="Previous match"
            onClick={() => jumpMatch(-1)}
          >
            <ChevronUp size={13} />
          </button>
          <button
            type="button"
            className="icon-btn"
            disabled={matchingPages.length === 0}
            title="Next match"
            onClick={() => jumpMatch(1)}
          >
            <ChevronDown size={13} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Close search"
            onClick={() => {
              setSearchOpen(false);
              setSearchQuery('');
            }}
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Main continuous PDF scroller */}
      <div ref={scrollerRef} className="pdf-scroller scroller">
        {loading ? (
          <div className="pdf-empty-state">
            <FileText size={24} style={{ color: 'var(--text-muted)' }} />
            <p>Opening {pdfMeta.fileName}…</p>
          </div>
        ) : missingBinary ? (
          <div className="pdf-empty-state">
            <FileText size={26} style={{ color: 'var(--text-muted)' }} />
            <h3>PDF file not found in local storage</h3>
            <p>
              Re-attach <strong>{pdfMeta.fileName}</strong> to view it in this browser.
            </p>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => reattachInputRef.current?.click()}
            >
              <Upload size={13} /> Choose PDF file
            </button>
            <input
              ref={reattachInputRef}
              type="file"
              accept=".pdf,application/pdf"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleReattachPdf(f);
                e.target.value = '';
              }}
            />
          </div>
        ) : errorMsg ? (
          <div className="pdf-empty-state">
            <FileText size={24} style={{ color: 'var(--danger)' }} />
            <p>{errorMsg}</p>
          </div>
        ) : doc ? (
          <div className="pdf-pages-stack">
            {pageNumbers.map((pageNum) => (
              <PdfPageCanvas
                key={pageNum}
                doc={doc}
                pageNumber={pageNum}
                targetWidth={targetWidth}
                defaultAspect={defaultAspect}
                searchQuery={searchQuery}
                isVisible={visibleSet.has(pageNum)}
                onTextExtracted={handleTextExtracted}
                registerPageEl={registerPageEl}
              />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
};
