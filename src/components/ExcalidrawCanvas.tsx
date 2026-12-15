import { NestMenu, type NestKind } from './NestMenu';
import { InlineSketchTools } from './InlineSketchTools';
import { libraryAdapter, watchLibrary } from '../store/library';
import { parseSketchLink } from '../utils/pageLinkClicks';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Excalidraw, MainMenu, WelcomeScreen, useHandleLibrary, getLibraryItemsHash } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import type {
  AppState,
  BinaryFileData,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  NormalizedZoomValue,
} from '@excalidraw/excalidraw/types';
import type { ExcalidrawElement, NonDeletedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { clearBlockSelection, reportSketchSelection } from '../bridge/liveContext';
import { loadSketchFiles, saveSketchFiles, type StoredSketchFile } from '../store/sketchFilesDb';
import type { SketchData } from '../types/model';
import { computeSketchSignature, extractReferencedFileIds } from '../utils/sketchExport';

export interface ExcalidrawViewport {
  scrollX: number;
  scrollY: number;
  zoom: number;
}

export interface ExcalidrawCanvasProps {
  blockId: string;
  sketch: SketchData;
  theme: 'light' | 'dark';
  title: string;
  initialViewport?: ExcalidrawViewport | null;
  onViewportChange?: (viewport: ExcalidrawViewport) => void;
  /** A modal keeps a local draft until the reader presses Save. */
  draftRef?: React.RefObject<SketchData | null>;
  onChange: (next: SketchData) => void;
  onNest?: (id: string, title: string, kind: NestKind) => void;
  onOpenPageLink?: (ref: string, newPane: boolean) => boolean;
}

const ExcalidrawCanvas: React.FC<ExcalidrawCanvasProps> = ({
  blockId,
  sketch,
  theme,
  title,
  initialViewport,
  onViewportChange,
  onChange,
  draftRef,
  onNest,
  onOpenPageLink,
}) => {
  const [picked, setPicked] = useState<string>();
  const [loadedFiles, setLoadedFiles] = useState<BinaryFiles | null>(null);
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const [canvas, setCanvas] = useState<ExcalidrawImperativeAPI | null>(null);
  useHandleLibrary({ excalidrawAPI: canvas, adapter: libraryAdapter });
  useEffect(() => {
    if (!canvas) return;
    return watchLibrary(items => {
      void canvas.updateLibrary({ libraryItems: current =>
        getLibraryItemsHash(current) === getLibraryItemsHash(items) ? current : items });
    });
  }, [canvas]);
  const lastEmittedSigRef = useRef<string>(computeSketchSignature(sketch));
  const lastSelectionSigRef = useRef<string>('');
  const pendingRef = useRef<SketchData | null>(null);
  const flushTimerRef = useRef<number | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onViewportChangeRef = useRef(onViewportChange);
  onViewportChangeRef.current = onViewportChange;
  const latestViewportRef = useRef<ExcalidrawViewport | null>(initialViewport ?? null);

  // Capture initial scene & viewport snapshots once before first mount
  const initialSketchRef = useRef<SketchData>(sketch);
  const initialViewportRef = useRef<ExcalidrawViewport | null | undefined>(initialViewport);

  // Load any referenced IndexedDB images before mounting Excalidraw so images render immediately
  useEffect(() => {
    let cancelled = false;
    const ids = initialSketchRef.current.fileIds?.length
      ? initialSketchRef.current.fileIds
      : extractReferencedFileIds(initialSketchRef.current.elements ?? []);

    if (ids.length === 0) {
      setLoadedFiles({});
      return;
    }

    loadSketchFiles(ids).then((files) => {
      if (!cancelled) {
        setLoadedFiles(files as unknown as BinaryFiles);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  // Flush any debounced changes & latest camera viewport when unmounting
  useEffect(() => {
    return () => {
      clearBlockSelection(blockId);
      const api = apiRef.current;
      if (onViewportChangeRef.current) {
        const st = api?.getAppState();
        if (st && typeof st.scrollX === 'number' && typeof st.scrollY === 'number' && st.zoom?.value) {
          onViewportChangeRef.current({
            scrollX: st.scrollX,
            scrollY: st.scrollY,
            zoom: st.zoom.value,
          });
        } else if (latestViewportRef.current) {
          onViewportChangeRef.current(latestViewportRef.current);
        }
      }
      if (flushTimerRef.current !== null) {
        window.clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
      if (pendingRef.current) {
        const toFlush = pendingRef.current;
        pendingRef.current = null;
        onChangeRef.current(toFlush);
      }
    };
  }, []);

  // Sync external updates (e.g. from Lightbox editing or workspace Undo/Redo)
  const incomingSig = useMemo(() => computeSketchSignature(sketch), [sketch]);
  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    if (incomingSig === lastEmittedSigRef.current) return;

    lastEmittedSigRef.current = incomingSig;
    const ids = sketch.fileIds?.length
      ? sketch.fileIds
      : extractReferencedFileIds(sketch.elements ?? []);

    const applyUpdate = () => {
      const elements = (sketch.elements ?? []) as unknown as ExcalidrawElement[];
      if (sketch.appState?.viewBackgroundColor) {
        api.updateScene({
          elements,
          appState: { viewBackgroundColor: sketch.appState.viewBackgroundColor },
        });
      } else {
        api.updateScene({ elements });
      }
    };

    if (ids.length > 0) {
      loadSketchFiles(ids).then((files) => {
        const list = Object.values(files) as unknown as BinaryFileData[];
        if (list.length > 0) api.addFiles(list);
        applyUpdate();
      });
    } else {
      applyUpdate();
    }
  }, [incomingSig, sketch]);

  const handleSceneChange = useCallback(
    (elements: readonly ExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
      // Track selected Excalidraw element IDs for live AI context
      const selIds = Object.entries(appState.selectedElementIds ?? {})
        .filter(([, selected]) => Boolean(selected))
        .map(([id]) => id);
      const selSig = selIds.join(',');
      if (selSig !== lastSelectionSigRef.current) {
        lastSelectionSigRef.current = selSig;
        reportSketchSelection(blockId, selIds);
        setPicked(selIds.length === 1 ? selIds[0] : undefined);
      }

      const nonDeleted = elements.filter((el) => !el.isDeleted) as unknown as Record<string, unknown>[];
      const fileIds = extractReferencedFileIds(nonDeleted);

      // Persist any newly pasted/inserted images to IndexedDB immediately (deduped in memory)
      if (files && Object.keys(files).length > 0) {
        void saveSketchFiles(files as unknown as Record<string, StoredSketchFile>);
      }

      const next: SketchData = {
        elements: nonDeleted,
        appState: {
          viewBackgroundColor: appState.viewBackgroundColor,
          ...(appState.gridSize !== undefined ? { gridSize: appState.gridSize } : {}),
          ...(appState.gridStep !== undefined ? { gridStep: appState.gridStep } : {}),
        },
        ...(fileIds.length > 0 ? { fileIds } : {}),
      };

      const sig = computeSketchSignature(next);
      if (sig === lastEmittedSigRef.current) return;

      lastEmittedSigRef.current = sig;
      if (draftRef) {
        draftRef.current = next;
        return;
      }
      pendingRef.current = next;

      if (flushTimerRef.current !== null) {
        window.clearTimeout(flushTimerRef.current);
      }
      flushTimerRef.current = window.setTimeout(() => {
        flushTimerRef.current = null;
        if (pendingRef.current) {
          const snapshot = pendingRef.current;
          pendingRef.current = null;
          onChangeRef.current(snapshot);
        }
      }, 180);
    },
    [blockId, draftRef]
  );

  const handleLinkOpen = useCallback(
    (
      element: NonDeletedExcalidrawElement,
      event: CustomEvent<{ nativeEvent: MouseEvent | React.PointerEvent<HTMLCanvasElement> }>
    ) => {
      if (!onOpenPageLink || !element.link) return;
      const ref = parseSketchLink(element.link);
      if (!ref) return;

      const native = event.detail.nativeEvent;
      const newPane = Boolean(native.metaKey || native.ctrlKey);
      if (onOpenPageLink(ref, newPane)) {
        event.preventDefault();
      }
    },
    [onOpenPageLink]
  );

  const initialData = useMemo(() => {
    if (loadedFiles === null) return null;
    const init = initialSketchRef.current;
    const vp = initialViewportRef.current;
    return {
      elements: (init.elements ?? []) as unknown as ExcalidrawElement[],
      appState: {
        viewBackgroundColor: init.appState?.viewBackgroundColor ?? '#ffffff',
        ...(typeof init.appState?.gridSize === 'number' ? { gridSize: init.appState.gridSize } : {}),
        ...(typeof init.appState?.gridStep === 'number' ? { gridStep: init.appState.gridStep } : {}),
        ...(vp
          ? {
              scrollX: vp.scrollX,
              scrollY: vp.scrollY,
              zoom: { value: Math.max(0.1, Math.min(30, vp.zoom)) as NormalizedZoomValue },
            }
          : {}),
      },
      files: loadedFiles,
      scrollToContent: !vp && (init.elements?.length ?? 0) > 0,
    };
  }, [loadedFiles]);

  if (!initialData) {
    return (
      <div className="sketch-loading">
        <span>Loading sketch…</span>
      </div>
    );
  }

  return (
    <>
    {draftRef && canvas && <InlineSketchTools api={canvas} />}
    <div className="sketch-excalidraw-host">
      <Excalidraw
        renderTopRightUI={() => {
          if (!onNest || !picked || !canvas) return null;
          const elements = canvas.getSceneElements();
          const item = elements.find(el => el.id === picked);
          if (!item || item.link) return null;
          const label = elements.find(el => el.type === 'text' && (el.id === picked || el.containerId === picked));
          return <NestMenu onChoose={kind => {
            if (pendingRef.current) {
              onChangeRef.current(pendingRef.current);
              pendingRef.current = null;
            }
            onNest(picked, label?.type === 'text' ? label.text : 'Detail', kind);
          }} />;
        }}
        excalidrawAPI={(api) => {
          apiRef.current = api;
          setCanvas(api);
        }}
        initialData={initialData}
        theme={theme}
        name={title}
        onChange={handleSceneChange}
        onScrollChange={(scrollX, scrollY, zoom) => {
          if (typeof scrollX === 'number' && typeof scrollY === 'number' && zoom?.value) {
            const vp = { scrollX, scrollY, zoom: zoom.value };
            latestViewportRef.current = vp;
            onViewportChangeRef.current?.(vp);
          }
        }}
        onLinkOpen={handleLinkOpen}
        autoFocus={!!draftRef}
        handleKeyboardGlobally={false}
        aiEnabled={false}
        UIOptions={{
          canvasActions: {
            loadScene: true,
            saveToActiveFile: false,
            export: { saveFileToDisk: true },
            saveAsImage: true,
            changeViewBackgroundColor: true,
            clearCanvas: true,
            toggleTheme: false,
          },
          tools: {
            image: true,
          },
        }}
      >
        <MainMenu>
          <MainMenu.DefaultItems.LoadScene />
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.Export />
          <MainMenu.DefaultItems.ClearCanvas />
          <MainMenu.Separator />
          <MainMenu.DefaultItems.ChangeCanvasBackground />
        </MainMenu>
        <WelcomeScreen>
          <WelcomeScreen.Center>
            <WelcomeScreen.Center.Heading>
              Sketch freely: paste images, draw shapes, arrows &amp; notes
            </WelcomeScreen.Center.Heading>
          </WelcomeScreen.Center>
        </WelcomeScreen>
      </Excalidraw>
    </div>
    </>
  );
};

export default ExcalidrawCanvas;
