import { trackSceneView } from './liveView';
import { NestMenu, useNest } from '../components/NestMenu';
import { drillIcon } from '../components/drillIcons';
import { useCanvasDrill } from '../components/useCanvasDrill';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Code2, Grid3X3, Map as MapIcon } from 'lucide-react';
import { CanvasToolbar } from '../components/CanvasToolbar';
import { useTabKeys } from '../components/CanvasTabs';
import { useWorkspace } from '../store/workspaceStore';
import { reportSketchSelection, reportBlockInteraction, clearBlockSelection } from '../bridge/liveContext';
import { getEffectiveScheme, subscribeColorScheme } from '../utils/theme';
import type { CanvasView } from '../utils/sketchTabs';
import type { SceneBlock } from '../types/model';
import type { StudioActions } from './Studio';

const Studio = lazy(() => import('./Studio'));
type Props = {
  pageId: string;
  paneId: string;
  block: CanvasView & SceneBlock;
  focused: boolean;
  toolbarHost?: HTMLElement | null;
  onToggleFocus(): void;
  onOpenInNewPane?(): void;
  onCloseLightbox?(): void;
};

/** Diaflex adapter. Scene documents and the editor itself have no dependency on the workspace. */
export function SceneEditor(props: Props) {
  const { block, pageId, paneId, focused, toolbarHost, onCloseLightbox } = props;
  const { scene, id, activeTab } = block;
  const {
    editMode,
    setEditMode,
    autoZoom,
    armedCanvasId,
    setArmedCanvasId,
    state,
    updateScene,
    updateSketchBlockMeta,
    openLightbox,
    closeLightbox,
  } = useWorkspace();
  const host = useRef<HTMLDivElement>(null);
  const drag = useRef(0);
  const nest = useNest(pageId, paneId, id, activeTab.id);
  const drill = useCanvasDrill(pageId, paneId, block, Boolean(onCloseLightbox));
  const onTabKey = useTabKeys(block);
  const actions = useRef<StudioActions>(null);
  const full = Boolean(onCloseLightbox);
  useEffect(() => trackSceneView({
    pane: paneId, block: id, tab: activeTab.id, full, read: () => actions.current?.snapshot(),
  }), [paneId, id, activeTab.id, full]);
  const [minimap, setMinimap] = useState(focused);
  const [scheme, setScheme] = useState(getEffectiveScheme);
  useEffect(() => subscribeColorScheme(() => setScheme(getEffectiveScheme())), []);
  useEffect(() => () => clearBlockSelection(id), [id, activeTab.id]);
  const zoom = focused || autoZoom || armedCanvasId === id;
  const save = (next: SceneBlock['scene']) => updateScene(pageId, id, activeTab.id, next);
  const toolbar = (
    <CanvasToolbar
      {...props}
      fit={() => actions.current?.reset()}
      view={[
        { label: 'Minimap', icon: MapIcon, run: () => setMinimap((v) => !v), active: minimap },
        { label: 'Scene source', icon: Code2, run: () => actions.current?.source() },
        {
          label: 'Grid',
          icon: Grid3X3,
          active: scene.grid ?? true,
          run: () => save({ ...scene, grid: !(scene.grid ?? true) }),
        },
      ]}
    />
  );
  return (
    <div
      tabIndex={0}
      data-zoom-canvas-id={id}
      className={
        'diagram-card' + (focused ? ' focused' : '') + (armedCanvasId === id && !focused ? ' is-wheel-armed' : '')
      }
      onKeyDown={(e) => {
        onTabKey(e);
        if (
          (e.target as HTMLElement).closest('input,textarea,select,[contenteditable]') ||
          e.metaKey ||
          e.ctrlKey ||
          e.altKey
        )
          return;
        if (e.key === '0') actions.current?.reset();
        if (e.key === 'e' && !onCloseLightbox) openLightbox({ blockId: id, pageId, paneId });
      }}
      onPointerDown={() => {
        reportBlockInteraction(id);
        if (!zoom) setArmedCanvasId(id);
      }}
    >
      {toolbarHost ? createPortal(toolbar, toolbarHost) : toolbar}
      <div
        ref={host}
        className="diagram-workspace"
        style={!focused && block.height ? { height: block.height } : undefined}
      >
        <Suspense fallback={<div className="sketch-loading">Loading 3D…</div>}>
          <Studio
            pages={state.pages}
            key={id + activeTab.id}
            ref={actions}
            data={scene}
            edit={editMode}
            startEditing={() => setEditMode(true)}
            zoom={zoom}
            minimap={minimap}
            dark={scheme === 'dark'}
            save={save}
            selection={(pick) => reportSketchSelection(id, pick ? [pick] : [], 'scene')}
            open={drill}
            nest={(o) => {
              const target = o.drillDownPageId;
              if (target) {
                const Icon = drillIcon(state.pages[target]?.blocks[0]?.type);
                return <button onClick={() => drill(target, true)}><Icon />Open</button>;
              }
              return <NestMenu onChoose={kind => {
                if (onCloseLightbox) closeLightbox();
                nest(o.id, o.label || o.id, kind);
              }} />;
            }}
          />
        </Suspense>
      </div>
      {!focused && (
        <div
          className="diagram-resize-y"
          title="Drag to resize height · Double-click to reset"
          onDoubleClick={() => updateSketchBlockMeta(pageId, id, { height: undefined })}
          onPointerDown={(e) => {
            e.preventDefault();
            drag.current = (host.current?.offsetHeight ?? 520) - e.clientY;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId))
              updateSketchBlockMeta(pageId, id, {
                height: Math.max(280, Math.min(1200, drag.current + e.clientY)),
              });
          }}
        />
      )}
    </div>
  );
}
