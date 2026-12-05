import React, { useEffect, useRef, useState } from 'react';
import { ColorKeyModal } from './components/ColorKeyModal';
import { CommandPalette } from './components/CommandPalette';
import { DiagramLightbox } from './components/DiagramLightbox';
import { ExportModal } from './components/ExportModal';
import { Sidebar } from './components/Sidebar';
import { WorkspacePanes } from './components/WorkspacePanes';
import { useDiaflexLiveBridge } from './bridge/diaflexBridge';
import { hydrateParsedSketchBlocks, importMarkdownToBlocks } from './mermaid/markdown';
import { saveSketchFiles, type StoredSketchFile } from './store/sketchFilesDb';
import { WorkspaceProvider, useWorkspace } from './store/workspaceStore';
import type { WorkspaceState } from './types/model';
import { parseExcalidrawFile } from './utils/sketchExport';

const DiaflexShell: React.FC = () => {
  useDiaflexLiveBridge();
  const {
    state,
    importPage,
    replaceWorkspace,
    undo,
    redo,
    toggleEditMode,
    toggleAutoZoom,
    armedCanvasId,
    setArmedCanvasId,
    goBackPane,
    goForwardPane,
  } = useWorkspace();
  const [cmdOpen, setCmdOpen] = useState(false);
  const [exportState, setExportState] = useState<{ open: boolean; pageId?: string }>({ open: false });
  const [colorKeyOpen, setColorKeyOpen] = useState(false);
  const importTargetParentRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
    toggleAutoZoom,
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

  const onFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    for (const file of Array.from(files)) {
      const lowerName = file.name.toLowerCase();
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

      <WorkspacePanes
        onExportPage={(pageId) => setExportState({ open: true, pageId })}
        onOpenCommandPalette={() => setCmdOpen(true)}
      />

      <DiagramLightbox />

      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        onOpenExport={() => setExportState({ open: true })}
        onTriggerImport={() => triggerImport(null)}
      />

      <ExportModal
        open={exportState.open}
        initialPageId={exportState.pageId}
        onClose={() => setExportState({ open: false })}
        onTriggerImport={() => triggerImport(null)}
      />

      <ColorKeyModal open={colorKeyOpen} onClose={() => setColorKeyOpen(false)} />

      <input
        ref={fileInputRef}
        type="file"
        accept=".md,.markdown,.mmd,.excalidraw,.svg,.json,text/markdown,text/plain,image/svg+xml"
        multiple
        style={{ display: 'none' }}
        onChange={onFilesSelected}
      />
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
