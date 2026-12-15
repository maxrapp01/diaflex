import type { LiveSceneView } from './liveView';
import {
  Component,
  useMemo,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
  type ReactNode,
} from 'react';
import {
  Bookmark,
  Box,
  Camera,
  Code2,
  Copy,
  Move3d,
  Pause,
  Play,
  Plus,
  Rotate3d,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { readScene, type Scene, type Shape, type XYZ } from './scene';
import { components, preset, readLibrary, watchPresets, writeLibrary } from './library';
import Stage, { type View } from './Stage';
import './studio.css';

export type StudioActions = { snapshot(): LiveSceneView; reset(): void; source(): void };
type Props = {
  ref?: Ref<StudioActions>;
  data: Scene;
  pages?: import("./geometry").LinkPages;
  dark: boolean;
  zoom: boolean;
  minimap?: boolean;
  edit: boolean;
  save(next: Scene): void;
  selection(id?: string): void;
  open(id: string, beside: boolean): void;
  nest(o: Shape): ReactNode;
  startEditing(): void;
};

class Boundary extends Component<{ children: ReactNode; data: Scene; frame: number }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidUpdate(prev: Readonly<{ data: Scene; frame: number }>) {
    if (this.state.error && (prev.data !== this.props.data || prev.frame !== this.props.frame))
      this.setState({ error: undefined });
  }
  render() {
    return this.state.error ? (
      <p className="scene-error" role="alert">
        {this.state.error.message}. Check scene source and WebGL support.
      </p>
    ) : (
      this.props.children
    );
  }
}

function Coordinates({ label, values, update }: { label: string; values: XYZ; update(v: XYZ): void }) {
  return (
    <div className="scene-coordinates">
      {label}
      <div>
        {values.map((n, i) => (
          <label key={i}>
            {'XYZ'[i]}
            <input
              type="number"
              step={label === 'Rotate' ? 5 : label === 'Cells' ? 1 : 0.1}
              aria-label={label + ' ' + 'XYZ'[i]}
              defaultValue={n}
              ref={(field) => {
                if (field && document.activeElement !== field) field.value = String(n);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              onBlur={(e) => {
                const value = Number(e.target.value);
                if (value !== n) update(values.map((old, j) => (i === j ? value : old)) as XYZ);
                e.target.value = String(n);
              }}
            />
          </label>
        ))}
      </div>
    </div>
  );
}

export default function Studio(props: Props) {
  const error = useMemo(() => {
    try {
      readScene(props.data);
    } catch (e) {
      return String(e);
    }
  }, [props.data]);
  if (error) return <p role="alert">{error}</p>;
  return <Editor {...props} />;
}

function Editor({ ref, pages, data, dark, zoom, minimap, edit, save, selection, open, nest, startEditing }: Props) {
  const [map, setMap] = useState<HTMLCanvasElement | null>(null);
  const view = useRef<View>(null);
  const [inspector, showInspector] = useState(true);
  const [picked, setPicked] = useState<string>();
  const [mode, setMode] = useState<'translate' | 'rotate'>('translate');
  const [source, setSource] = useState<string>();
  const [library, setLibrary] = useState(!data.objects.length);
  const [presets, setPresets] = useState(readLibrary);
  useEffect(() => watchPresets(() => setPresets(readLibrary())), []);
  const [error, setError] = useState('');
  const [playing, play] = useState(false);
  const timeline = data.timeline;
  const [frame, setFrame] = useState(timeline?.initial ?? 0);
  const current = data.objects.find((o) => o.id === picked);
  const reset = () => view.current?.reset();
  function showSource() {
    setLibrary(false);
    setError('');
    play(false);
    setSource(source === undefined ? JSON.stringify(data, null, 2) : undefined);
  }
  useImperativeHandle(ref, () => ({
    reset, source: showSource,
    snapshot: () => ({
      camera: view.current?.camera(), frame, playing, selectedId: current?.id,
      sliders: Object.fromEntries((data.sliders ?? []).map(s => [s.id, s.value])),
      objects: view.current?.objects(),
    }),
  }));
  useEffect(() => {
    setFrame(timeline?.initial ?? 0);
    play(false);
  }, [timeline]);
  useEffect(() => {
    if (!playing || !timeline) return;
    if (frame >= timeline.steps) {
      play(false);
      return;
    }
    const timer = setTimeout(() => setFrame(frame + 1), 1000 / (timeline.fps ?? 4));
    return () => clearTimeout(timer);
  }, [playing, frame, timeline]);

  function select(id?: string) {
    setPicked(id);
    selection(id);
    if (id) setLibrary(false);
  }
  function apply(next: Scene) {
    try {
      save(readScene(next));
      setError('');
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    }
  }
  function change(o: Shape) {
    apply({ ...data, objects: data.objects.map((item) => (item.id === o.id ? o : item)) });
  }
  function add(template: Shape) {
    const o: Shape = {
      ...template,
      id: template.type + '-' + crypto.randomUUID().slice(0, 8),
      drillDownPageId: undefined,
    };
    const p = template.position ?? [0, 0, 0];
    let offset = 0;
    // A connector has no place of its own. It follows the two objects it joins.
    if (!o.from)
      do {
        o.position = [p[0] + offset * 0.65, p[1] + offset * 0.4, p[2]];
        offset++;
      } while (data.objects.some((item) => (item.position ?? [0, 0, 0]).every((v, i) => v === o.position![i])));
    if (apply({ ...data, objects: [...data.objects, o] })) {
      if (!edit) startEditing();
      setMode('translate');
      showInspector(true);
      select(o.id);
    }
  }
  function store(items: Shape[]) {
    try {
      writeLibrary(items);
      setPresets(items);
      setError('');
      setLibrary(true);
    } catch (e) {
      setError('Could not save this object. ' + String(e));
    }
  }
  const visible = edit || !data.objects.length;
  return (
    <div className="scene-studio">
      <div className="scene-stage">
        <Boundary data={data} frame={frame}>
          <Stage
            pages={pages}
            ref={view}
            map={map}
            {...{ data, frame, dark, zoom, select, open, change }}
            selected={picked}
            mode={edit ? mode : undefined}
          />
        </Boundary>
        {minimap && data.objects.length > 0 && source === undefined && (
          <canvas
            className="scene-minimap"
            ref={setMap}
            width={288}
            height={192}
            aria-label="3D minimap"
            title="Top view · Click or drag to recenter · Double-click to reset"
            onDoubleClick={reset}
          />
        )}
        <div className="scene-tools">
          <button title="Reset camera (0)" onClick={reset}>
            <RotateCcw /> Reset
          </button>
          {visible && (
            <button
              aria-pressed={library}
              onClick={() => {
                setLibrary(!library);
                setPresets(readLibrary());
                setSource(undefined);
              }}
            >
              <Plus /> Objects
            </button>
          )}
          {edit && (
            <>
              <button aria-pressed={mode === 'translate'} onClick={() => setMode('translate')}>
                <Move3d /> Move
              </button>
              <button aria-pressed={mode === 'rotate'} onClick={() => setMode('rotate')}>
                <Rotate3d /> Rotate
              </button>
              <button
                title="Save camera and current step for this scene and its exports"
                onClick={() => {
                  if (view.current)
                    apply({
                      ...data,
                      camera: view.current.camera(),
                      timeline: timeline && { ...timeline, initial: frame },
                    });
                }}
              >
                <Camera /> Save view
              </button>
              <button
                aria-pressed={inspector}
                onClick={() => {
                  setLibrary(false);
                  showInspector(!inspector);
                }}
              >
                Details
              </button>
              <button title="Scene source" onClick={showSource}>
                <Code2 />
              </button>
            </>
          )}
        </div>
        {library && visible && (
          <aside className="scene-library">
            <strong>Objects</strong>
            {components.map((item) => (
              <button key={item.id} onClick={() => add(item)}>
                <Box color={item.color} /> {item.id}
              </button>
            ))}
            {!!presets.length && <strong>Saved on this browser</strong>}
            {presets.map((item) => (
              <div key={item.id}>
                <button onClick={() => add(item)}>
                  <Box color={item.color} />
                  {item.label || item.type}
                </button>
                <button
                  title="Remove saved object"
                  onClick={() => store(readLibrary().filter((p) => p.id !== item.id))}
                >
                  <X />
                </button>
              </div>
            ))}
          </aside>
        )}
        {edit && inspector && !library && source === undefined && !!data.objects.length && (
          <aside className="scene-inspector" key={picked}>
            <select
              aria-label="Select object"
              value={current?.id ?? ''}
              onChange={(e) => select(e.target.value || undefined)}
            >
              <option value="">Select object</option>
              {data.objects.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label || o.id}
                </option>
              ))}
            </select>
            {current && (
              <>
                <div>
                  <input
                    aria-label="Object color"
                    type="color"
                    value={current.color ?? '#5578df'}
                    onChange={(e) => change({ ...current, color: e.target.value })}
                  />
                  <input
                    aria-label="Object label"
                    placeholder="Label"
                    maxLength={100}
                    value={current.label ?? ''}
                    onChange={(e) => change({ ...current, label: e.target.value })}
                  />
                </div>
                {current.type !== 'label' && (
                  <label className="scene-opacity">
                    Opacity
                    <input
                      type="range"
                      aria-label="Object opacity"
                      min={0.05}
                      max={1}
                      step={0.05}
                      value={current.opacity ?? 1}
                      onChange={(e) => change({ ...current, opacity: +e.target.value === 1 ? undefined : +e.target.value })}
                    />
                  </label>
                )}
                {!current.from && (
                  <>
                    <Coordinates
                      label="Position"
                      values={current.position ?? [0, 0, 0]}
                      update={(position) => change({ ...current, position })}
                    />
                    <Coordinates
                      label="Rotate"
                      values={current.rotation ?? [0, 0, 0]}
                      update={(rotation) => change({ ...current, rotation })}
                    />
                  </>
                )}
                {current.type === 'tensor' && (
                  <Coordinates
                    label="Cells"
                    values={current.shape ?? [4, 2, 3]}
                    update={(shape) => change({ ...current, shape })}
                  />
                )}
                {['sphere', 'box'].includes(current.type) && (
                  <Coordinates
                    label="Size"
                    values={current.size ?? [1, 1, 1]}
                    update={(size) => change({ ...current, size })}
                  />
                )}
                {current.type === 'vector' && current.vector?.every((n) => typeof n === 'number') && (
                  <Coordinates
                    label="Vector"
                    values={current.vector as XYZ}
                    update={(vector) => change({ ...current, vector })}
                  />
                )}
                {current.type === 'surface' && (
                  <input
                    aria-label="Surface height"
                    defaultValue={current.height}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                    }}
                    onBlur={(e) => change({ ...current, height: e.target.value })}
                  />
                )}
                <div>
                  <button title="Duplicate" onClick={() => add(current)}>
                    <Copy />
                  </button>
                  <button title="Save to Objects" onClick={() => store([...readLibrary(), preset(current, data)])}>
                    <Bookmark />
                  </button>
                  <button
                    title="Delete object"
                    onClick={() => {
                      // Arrows joined to this object go with it.
                      apply({
                        ...data,
                        objects: data.objects.filter((o) => o !== current && o.from !== current.id && o.to !== current.id),
                      });
                      select();
                    }}
                  >
                    <Trash2 />
                  </button>
                  {nest(current)}
                </div>
              </>
            )}
          </aside>
        )}
        {!edit && current && !library && (
          <button className="scene-picked" onClick={startEditing}>
            <Rotate3d /> Move or rotate {current.label || current.id}
          </button>
        )}
        {source !== undefined && (
          <aside className="scene-source">
            <strong>Scene JSON</strong>
            <textarea
              spellCheck={false}
              aria-label="Scene JSON"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            />
            <div>
              <button
                onClick={() => {
                  try {
                    if (apply(JSON.parse(source))) {
                      select();
                      setSource(undefined);
                    }
                  } catch (e) {
                    setError(String(e));
                  }
                }}
              >
                Apply
              </button>
              <button onClick={showSource}>Cancel</button>
            </div>
          </aside>
        )}
        {error && (
          <button role="alert" className="scene-error" onClick={() => setError('')}>
            {error} ×
          </button>
        )}
        {!error && (
          <span className="scene-hint">
            Drag to orbit · {zoom ? 'Scroll' : 'Click then scroll'} to zoom{!edit && ' · Pick to edit'}
          </span>
        )}
      </div>
      {timeline || data.sliders?.length ? (
        <div className="scene-playbar">
          {timeline && (
            <label>
              <button
                aria-label={playing ? 'Pause' : 'Play'}
                onClick={() => {
                  if (frame === timeline.steps) setFrame(0);
                  play(!playing);
                }}
              >
                {playing ? <Pause /> : <Play />}
              </button>
              Step{' '}
              <input
                type="range"
                min={0}
                max={timeline.steps}
                value={frame}
                onChange={(e) => {
                  play(false);
                  setFrame(+e.target.value);
                }}
              />
              <output>
                {frame} / {timeline.steps}
              </output>
            </label>
          )}
          {data.sliders?.map((p) => (
            <label key={p.id}>
              {p.label || p.id}
              <input
                type="range"
                min={p.min}
                max={p.max}
                step={p.step}
                value={p.value}
                onChange={(e) =>
                  apply({
                    ...data,
                    sliders: data.sliders!.map((a) => (a === p ? { ...p, value: +e.target.value } : a)),
                  })
                }
              />
              <output>{p.value}</output>
            </label>
          ))}
        </div>
      ) : null}
    </div>
  );
}
