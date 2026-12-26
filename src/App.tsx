import { MappingOverview, ShowOverview } from './mappings/Overview';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import { ColorKeyModal } from './components/ColorKeyModal';
import { CommandPalette } from './components/CommandPalette';
import { DiagramLightbox } from './components/DiagramLightbox';
import { ExportModal } from './components/ExportModal';
import { NotesLayer } from './components/NotesLayer';
import { Sidebar } from './components/Sidebar';
import { WorkspacePanes } from './components/WorkspacePanes';
import { useMouseHistory } from './components/useMouseHistory';
import { usePageLinkMiddleClick } from './components/usePageLinkMiddleClick';
import { useDiaflexLiveBridge } from './bridge/diaflexBridge';
import { hydrateParsedSketchBlocks, importMarkdownToBlocks } from './mermaid/markdown';
import { savePdfFile } from './store/pdfFilesDb';
import { saveSketchFiles, type StoredSketchFile } from './store/sketchFilesDb';
import { WorkspaceProvider, useWorkspace } from './store/workspaceStore';
import type { WorkspaceState } from './types/model';
import { parseExcalidrawFile } from './utils/sketchExport';

const DiaflexShell: React.FC = () => {
  useDiaflexLiveBridge();
  usePageLinkMiddleClick();
  useMouseHistory();
  const {
    state,
    importPage,
    importPdfPage,
    replaceWorkspace,
    undo,
    redo,
    toggleEditMode,
    toggleAutoZoom,
    togglePaneSticky,
    setTargetPane,
    setActivePane,
    armedCanvasId,
    setArmedCanvasId,
    goBackPane,
    goForwardPane,
  } = useWorkspace();
  const [overview, setOverview] = useState(false);
  useEffect(() => {
    const followOverview = () => {
      if (location.hash !== '#mappings') return;
      history.replaceState(history.state, '', location.pathname + location.search);
      setOverview(true);
    };
    // A page link shows its page, so it cannot stay behind the overview.
    const leaveOverview = () => setOverview(false);
    followOverview();
    window.addEventListener('hashchange', followOverview);
    window.addEventListener('diaflex:page-link', leaveOverview);
    return () => {
      window.removeEventListener('hashchange', followOverview);
      window.removeEventListener('diaflex:page-link', leaveOverview);
    };
  }, []);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [exportState, setExportState] = useState<{ open: boolean; pageId?: string }>({ open: false });
  const [colorKeyOpen, setColorKeyOpen] = useState(false);
  const [draggingPdf, setDraggingPdf] = useState(false);
  const dragDepthRef = useRef(0);
  const importTargetParentRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (mod && key === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
        return;
      }

      if (mod && key === 'e') {
        e.preventDefault();
        toggleEditMode();
        return;
      }

      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const inExcalidraw = Boolean(targetEl?.closest('.excalidraw'));

      const paneKeys = !isTyping && !inExcalidraw && !targetEl?.isContentEditable &&
        !targetEl?.closest('[role="textbox"], [role="combobox"], [popover], dialog, [role="dialog"]') &&
        !mod && !e.defaultPrevented && !e.isComposing;
      if (paneKeys && !e.altKey && e.key === 'Tab' && state.panes.length > 1) {
        const panes = state.panes;
        const index = panes.findIndex(p => p.id === state.activePaneId);
        const next = panes[(index + (e.shiftKey ? -1 : 1) + panes.length) % panes.length];
        e.preventDefault();
        setActivePane(next.id);
        document.querySelector<HTMLElement>(`.pane-shell[data-pane-id="${CSS.escape(next.id)}"]`)
          ?.focus({ preventScroll: true });
        return;
      }
      if (paneKeys && !e.shiftKey && !e.altKey && key === 't') {
        e.preventDefault();
        if (!e.repeat) setTargetPane(state.targetPaneId === state.activePaneId ? null : state.activePaneId);
        return;
      }
      if (paneKeys && !e.shiftKey && (e.altKey ? e.code === 'KeyP' : key === 'f')) {
        e.preventDefault();
        if (!e.repeat) togglePaneSticky(state.activePaneId);
        return;
      }

      if (!isTyping && !inExcalidraw && e.altKey && !mod && e.code === 'KeyZ') {
        e.preventDefault();
        toggleAutoZoom();
        return;
      }

      if (!isTyping && !inExcalidraw && e.key === 'Escape' && armedCanvasId) {
        setArmedCanvasId(null);
      }

      if (!isTyping && !inExcalidraw && mod && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }
      if (!isTyping && !inExcalidraw && mod && ((key === 'z' && e.shiftKey) || key === 'y')) {
        e.preventDefault();
        redo();
        return;
      }
      if (!isTyping && mod && e.key === '[') {
        e.preventDefault();
        goBackPane(state.activePaneId);
        return;
      }
      if (!isTyping && mod && e.key === ']') {
        e.preventDefault();
        goForwardPane(state.activePaneId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    armedCanvasId,
    goBackPane,
    goForwardPane,
    redo,
    setArmedCanvasId,
    state.activePaneId,
    state.targetPaneId,
    state.panes,
    toggleAutoZoom,
    togglePaneSticky,
    setTargetPane,
    setActivePane,
    toggleEditMode,
    undo,
  ]);

  // Disarm click-to-zoom canvas when clicking outside of it
  useEffect(() => {
    if (!armedCanvasId) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const canvasHost = target?.closest<HTMLElement>('[data-zoom-canvas-id]');
      if (canvasHost?.dataset.zoomCanvasId === armedCanvasId) return;
      setArmedCanvasId(null);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [armedCanvasId, setArmedCanvasId]);

  const triggerImport = (parentId: string | null = null) => {
    importTargetParentRef.current = parentId;
    fileInputRef.current?.click();
  };

  const triggerPdfOpen = (parentId: string | null = null) => {
    importTargetParentRef.current = parentId;
    pdfInputRef.current?.click();
  };

  const openPdfFile = useCallback(
    async (file: File, parentId: string | null, openInNewPane = false) => {
      const data = await file.arrayBuffer();
      const fileId = `pdf-${crypto.randomUUID().slice(0, 10)}`;
      await savePdfFile({
        id: fileId,
        fileName: file.name,
        data,
        sizeBytes: file.size,
        createdAt: Date.now(),
      });
      const title = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim() || 'PDF Document';
      importPdfPage(
        parentId,
        title,
        {
          fileId,
          fileName: file.name,
          sizeBytes: file.size,
          lastPage: 1,
        },
        openInNewPane ? { newPane: true } : undefined
      );
    },
    [importPdfPage]
  );

  // Global drag-and-drop for opening PDF files anywhere in the workspace
  useEffect(() => {
    const hasFilePayload = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types ?? []).includes('Files');

    const onDragEnter = (e: DragEvent) => {
      if (!hasFilePayload(e)) return;
      dragDepthRef.current += 1;
      setDraggingPdf(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (!hasFilePayload(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasFilePayload(e)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setDraggingPdf(false);
    };
    const onDrop = (e: DragEvent) => {
      dragDepthRef.current = 0;
      setDraggingPdf(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      const pdfs = files.filter((f) => f.name.toLowerCase().endsWith('.pdf') || f.type === 'application/pdf');
      if (pdfs.length === 0) return;
      e.preventDefault();
      const openBeside = e.metaKey || e.ctrlKey || e.shiftKey;
      for (const pdfFile of pdfs) {
        void openPdfFile(pdfFile, null, openBeside);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [openPdfFile]);

  const onFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    for (const file of Array.from(files)) {
      const lowerName = file.name.toLowerCase();
      if (lowerName.endsWith('.pdf') || file.type === 'application/pdf') {
        await openPdfFile(file, importTargetParentRef.current, false);
        continue;
      }
      if (lowerName.endsWith('.excalidraw') || lowerName.endsWith('.svg')) {
        const parsedSketch = await parseExcalidrawFile(file);
        if (parsedSketch) {
          importPage(importTargetParentRef.current, parsedSketch.title, [
            {
              id: `blk-${crypto.randomUUID().slice(0, 8)}`,
              type: 'sketch',
              title: parsedSketch.title,
              sketch: parsedSketch.sketch,
            },
          ]);
        }
        continue;
      }

      const text = await file.text();
      if (lowerName.endsWith('.json')) {
        try {
          const parsed = JSON.parse(text) as WorkspaceState & {
            sketchFiles?: Record<string, StoredSketchFile>;
          };
          if (parsed && parsed.pages && Array.isArray(parsed.panes)) {
            if (parsed.sketchFiles && typeof parsed.sketchFiles === 'object') {
              await saveSketchFiles(parsed.sketchFiles);
            }
            const { sketchFiles: _sketchFiles, ...workspace } = parsed;
            replaceWorkspace(workspace);
          }
        } catch {
          // ignore malformed JSON
        }
      } else {
        const fallbackTitle = file.name.replace(/\.(md|markdown|mmd)$/i, '');
        const { title, blocks } = importMarkdownToBlocks(text, fallbackTitle);
        const hydratedBlocks = await hydrateParsedSketchBlocks(blocks);
        importPage(importTargetParentRef.current, title, hydratedBlocks);
      }
    }
    e.target.value = '';
  };

  return (
    <div className="app-shell">
      <Sidebar
        onOpenCommandPalette={() => setCmdOpen(true)}
        onOpenExportModal={(pageId) => setExportState({ open: true, pageId })}
        onOpenColorKey={() => setColorKeyOpen(true)}
        onImportFiles={(parentId) => triggerImport(parentId)}
      />

      <ShowOverview.Provider value={() => setOverview(true)}>
        <WorkspacePanes
          onExportPage={(pageId) => setExportState({ open: true, pageId })}
          onOpenCommandPalette={() => setCmdOpen(true)}
        />
      </ShowOverview.Provider>
      {overview && <MappingOverview close={() => setOverview(false)} />}

      <DiagramLightbox />

      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        onOpenExport={() => setExportState({ open: true })}
        onTriggerImport={() => triggerImport(null)}
        onTriggerPdfOpen={() => triggerPdfOpen(null)}
      />

      <ExportModal
        open={exportState.open}
        initialPageId={exportState.pageId}
        onClose={() => setExportState({ open: false })}
        onTriggerImport={() => triggerImport(null)}
      />

      <ColorKeyModal open={colorKeyOpen} onClose={() => setColorKeyOpen(false)} />

      <NotesLayer />

      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.md,.markdown,.mmd,.excalidraw,.svg,.json,application/pdf,text/markdown,text/plain,image/svg+xml"
        multiple
        style={{ display: 'none' }}
        onChange={onFilesSelected}
      />

      <input
        ref={pdfInputRef}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        style={{ display: 'none' }}
        onChange={onFilesSelected}
      />

      {draggingPdf && (
        <div className="pdf-drop-overlay">
          <div className="pdf-drop-card">
            <FileText size={28} style={{ color: 'var(--accent)' }} />
            <span>Drop PDF to open in Diaflex</span>
            <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-muted)' }}>
              Hold Cmd or Shift while dropping to open in a split pane
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            height: '100vh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            padding: 24,
            background: 'var(--bg-app)',
            color: 'var(--text-primary)',
            textAlign: 'center',
          }}
        >
          <strong style={{ fontSize: 15 }}>Something went wrong during hot reload</strong>
          <code style={{ fontSize: 12, color: 'var(--text-muted)', maxWidth: 520 }}>
            {this.state.error.message}
          </code>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => this.setState({ error: null })}
            >
              Retry
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => window.location.reload()}
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export const App: React.FC = () => (
  <AppErrorBoundary>
    <WorkspaceProvider>
      <DiaflexShell />
    </WorkspaceProvider>
  </AppErrorBoundary>
);

export default App;
