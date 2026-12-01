import React, { useEffect, useRef, useState } from 'react';
import { ColorKeyModal } from './components/ColorKeyModal';
import { CommandPalette } from './components/CommandPalette';
import { DiagramLightbox } from './components/DiagramLightbox';
import { ExportModal } from './components/ExportModal';
import { Sidebar } from './components/Sidebar';
import { WorkspacePanes } from './components/WorkspacePanes';
import { importMarkdownToBlocks } from './mermaid/markdown';
import { WorkspaceProvider, useWorkspace } from './store/workspaceStore';
import type { WorkspaceState } from './types/model';

const DiaflexShell: React.FC = () => {
  const {
    state,
    importPage,
    replaceWorkspace,
    undo,
    redo,
    toggleEditMode,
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

      const tag = (e.target as HTMLElement)?.tagName;
      const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (!isTyping && mod && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }
      if (!isTyping && mod && ((key === 'z' && e.shiftKey) || key === 'y')) {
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
  }, [goBackPane, goForwardPane, redo, state.activePaneId, toggleEditMode, undo]);

  const triggerImport = (parentId: string | null = null) => {
    importTargetParentRef.current = parentId;
    fileInputRef.current?.click();
  };

  const onFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    for (const file of Array.from(files)) {
      const text = await file.text();
      if (file.name.endsWith('.json')) {
        try {
          const parsed = JSON.parse(text) as WorkspaceState;
          if (parsed && parsed.pages && Array.isArray(parsed.panes)) {
            replaceWorkspace(parsed);
          }
        } catch {
          // ignore malformed JSON
        }
      } else {
        const fallbackTitle = file.name.replace(/\.(md|markdown|mmd)$/i, '');
        const { title, blocks } = importMarkdownToBlocks(text, fallbackTitle);
        importPage(importTargetParentRef.current, title, blocks);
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
        accept=".md,.markdown,.mmd,.json,text/markdown,text/plain"
        multiple
        style={{ display: 'none' }}
        onChange={onFilesSelected}
      />
    </div>
  );
};

export const App: React.FC = () => (
  <WorkspaceProvider>
    <DiaflexShell />
  </WorkspaceProvider>
);

export default App;
