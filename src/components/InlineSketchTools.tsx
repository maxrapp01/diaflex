import { useEffect, useRef, useState } from 'react';
import { Download, Grid3X3, Magnet, Scan, Upload } from 'lucide-react';
import { serializeLibraryAsJSON } from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { sharedLibraryEnabled, importLibrary, readLibrary, watchLibrary } from '../store/library';

export function InlineSketchTools({ api }: { api: ExcalidrawImperativeAPI }) {
  const input = useRef<HTMLInputElement>(null);
  const [count, setCount] = useState<number>();
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState('');
  const [hint, setHint] = useState('');
  useEffect(() => {
    const update = () => {
      const state = api.getAppState();
      const n = Object.keys(state.selectedElementIds).length;
      setMode(state.gridModeEnabled ? 'grid' : state.objectsSnapModeEnabled ? 'snap' : '');
      setHint(state.openSidebar?.tab === 'library'
        ? 'Library + saves the selected shapes. Browse libraries for new packs. ' + (sharedLibraryEnabled ? 'Shared across this workspace.' : 'Saved in this browser for ' + location.host + '.')
        : state.activeTool.type === 'arrow'
          ? 'Drag between highlighted shape edges to bind the arrow. Hold Shift for a straight line.'
          : n >= 2
            ? 'Align edges with Ctrl/⌘ + Shift + arrow keys. Space 3+ shapes evenly with Alt/Option + H or V.'
            : n === 1
              ? 'Enter to label a shape. Shift-click more shapes to align. Library + saves the selection.'
              : 'R rectangle · A arrow · Enter label · Shift-click to select several · Library + saves a selection');
    };
    update();
    return api.onChange(update);
  }, [api]);
  useEffect(() => {
    void readLibrary().then(items => setCount(items.length)).catch(() => setNotice('Library storage unavailable'));
    return watchLibrary(items => setCount(items.length));
  }, []);

  function toggle(next: string) {
    api.updateScene({ appState: {
      gridModeEnabled: mode !== next && next === 'grid',
      objectsSnapModeEnabled: mode !== next && next === 'snap',
    } });
  }

  async function load(file: File) {
    try {
      const added = await importLibrary(file);
      api.toggleSidebar({ name: 'default', tab: 'library', force: true });
      setNotice(added ? 'Added ' + added + ' to Library' : 'Already in Library');
    } catch {
      setNotice('Import failed. Choose a valid .excalidrawlib file.');
    }
  }

  async function download() {
    try {
      const items = await readLibrary();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([serializeLibraryAsJSON(items)], { type: 'application/json' }));
      link.download = 'diaflex.excalidrawlib';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    } catch {
      setNotice('Could not read the saved library.');
    }
  }

  // Keep pointer clicks from stealing the canvas's tool shortcuts.
  return <div className="inline-sketch-tools" role="group" aria-label="Diagram aids"
    onMouseDown={event => {
      if ((event.target as Element).closest('button')) event.preventDefault();
    }}>
    <button className="btn btn-sm" title="Fit all shapes (Shift + 1)" onClick={() =>
      api.scrollToContent(api.getSceneElements(), { fitToContent: true, viewportZoomFactor: 0.85 })}><Scan size={14}/>Fit</button>
    <button className="btn btn-sm" aria-pressed={mode === 'snap'} title="Snap to other shapes and match spacing" onClick={() => toggle('snap')}><Magnet size={14}/>Snap</button>
    <button className="btn btn-sm" aria-pressed={mode === 'grid'} title="Snap to a grid" onClick={() => toggle('grid')}><Grid3X3 size={14}/>Grid</button>
    <span className="inline-tool-hint">{hint}</span>
    <input ref={input} type="file" hidden accept=".excalidrawlib,.json" onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) void load(file);
    }}/>
    <button className="btn btn-sm" onClick={() => input.current?.click()} title="Merge a .excalidrawlib pack with saved items"><Upload size={14}/>Import library</button>
    <button className="btn btn-sm" disabled={!count} onClick={download} title="Export saved items to use in another browser" aria-label="Export library"><Download size={14}/>{count}</button>
    {notice && <button className="btn btn-sm" onClick={() => setNotice('')} aria-live="polite">{notice} ×</button>}
  </div>;
}
