import {
  useLayoutEffect,
  useEffect,
  useMemo,
  useRef,
  useImperativeHandle,
  type Ref,
  type ComponentRef,
} from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei/core/OrbitControls.js';
import { TransformControls } from '@react-three/drei/core/TransformControls.js';
import * as T from 'three';
import { buildObject, dispose, environment, eye, fov, homeCamera, origin, placeLabels, viewDistance } from './geometry';
import type { Scene, Shape, XYZ } from './scene';
import { Minimap } from './Minimap';
import { scenePicks } from './picks';

export type View = {
  objects(): { id: string; position: number[]; rotation: number[]; hidden?: true }[];
  reset(): void; camera(): NonNullable<Scene['camera']> };
export type StageProps = {
  ref: Ref<View>;
  data: Scene;
  pages?: import("./geometry").LinkPages;
  frame: number;
  dark: boolean;
  zoom: boolean;
  map: HTMLCanvasElement | null;
  selected?: string;
  mode?: 'rotate' | 'translate';
  select(id?: string): void;
  open(id: string, beside: boolean): void;
  change(o: Shape): void;
};

function World(props: StageProps) {
  const { data, frame, dark, zoom, selected, mode, change, select, open } = props;
  const { camera, gl, invalidate, size } = useThree();
  // Keep the horizontal field of view in narrow panes, without moving the saved camera.
  useLayoutEffect(() => {
    if (!(camera instanceof T.PerspectiveCamera)) return;
    const widen = Math.max(1, (1.4 * size.height) / Math.max(1, size.width));
    camera.fov = T.MathUtils.radToDeg(2 * Math.atan(Math.tan(T.MathUtils.degToRad(fov / 2)) * widen));
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, invalidate, size.width, size.height]);
  const orbit = useRef<ComponentRef<typeof OrbitControls>>(null);
  // Without a saved camera, Reset frames the whole scene. Labels are sized for that view.
  const home = useMemo(() => homeCamera(data), [data]);
  const items = useMemo(
    () =>
      data.objects.map((o) => {
        const group = buildObject(o, data, frame, dark, { pages: props.pages, labels: viewDistance(home) });
        return { o, group, start: group.position.clone() };
      }),
    [data, frame, dark, props.pages, home]
  );
  // Overlapping labels are moved apart once, as seen from the home view. Orbiting only resizes them.
  useLayoutEffect(() => {
    if (!(camera instanceof T.PerspectiveCamera)) return;
    const view = camera.clone();
    view.position.set(...home.position);
    view.lookAt(...home.target);
    placeLabels(items.map((item) => item.group), view, size.height);
    invalidate();
  }, [items, home, camera, invalidate, size.width, size.height]);
  useFrame(({ scene }) => {
    if (camera instanceof T.PerspectiveCamera) placeLabels(scene, camera);
  });
  const surroundings = useMemo(() => environment(data.grid ?? true, dark), [data.grid, dark]);
  useEffect(() => () => items.forEach((item) => dispose(item.group)), [items]);
  useEffect(() => () => dispose(surroundings), [surroundings]);
  const active = items.find((item) => item.o.id === selected);
  const reset = () => {
    camera.position.set(...home.position);
    orbit.current?.target.set(...home.target);
    orbit.current?.update();
    invalidate();
  };
  useEffect(reset, [data.camera]);
  useImperativeHandle(props.ref, () => ({
    reset,
    camera: () => ({ position: camera.position.toArray(), target: orbit.current?.target.toArray() ?? origin }),
    objects: () => items.map(({ o, group }) => ({
      id: o.id, position: group.position.toArray(),
      rotation: [group.rotation.x, group.rotation.y, group.rotation.z].map(T.MathUtils.radToDeg),
      ...(group.visible ? {} : { hidden: true as const }),
    })),
  }));

  useEffect(() => {
    const canvas = gl.domElement;
    scenePicks.set(canvas, (x, y) => {
      const rect = canvas.getBoundingClientRect();
      const ray = new T.Raycaster();
      ray.setFromCamera(
        new T.Vector2(((x - rect.left) / rect.width) * 2 - 1, 1 - ((y - rect.top) / rect.height) * 2),
        camera
      );
      const hit = ray.intersectObjects(items.map((item) => item.group))[0];
      if (!hit) return;
      const item = items.find((i) => i.group.getObjectById(hit.object.id));
      if (!item) return;
      const bounds = new T.Box3().setFromObject(item.group);
      const points = new T.Box2();
      if (!bounds.isEmpty())
        for (const a of [bounds.min.x, bounds.max.x])
          for (const b of [bounds.min.y, bounds.max.y])
            for (const c of [bounds.min.z, bounds.max.z]) {
              const p = new T.Vector3(a, b, c).project(camera);
              points.expandByPoint(
                new T.Vector2(rect.left + ((p.x + 1) * rect.width) / 2, rect.top + ((1 - p.y) * rect.height) / 2)
              );
            }
      points.expandByPoint(new T.Vector2(x, y)).expandByScalar(16);
      const { min, max } = points;
      const left = Math.max(rect.left, min.x),
        top = Math.max(rect.top, min.y);
      return {
        pickedId: item.o.id,
        text: item.o.label ?? item.o.id,
        rect: {
          x: left,
          y: top,
          width: Math.min(rect.right, max.x) - left,
          height: Math.min(rect.bottom, max.y) - top,
        },
      };
    });
    return () => {
      scenePicks.delete(canvas);
    };
  }, [gl, camera, items]);

  function commit() {
    if (!active) return;
    const { o, group, start } = active;
    const round = (n: number) => Math.round(n * 1000) / 1000;
    const position = group.position
      .clone()
      .sub(start)
      .add(new T.Vector3(...(o.position ?? origin)))
      .toArray()
      .map(round) as XYZ;
    const rotation = [group.rotation.x, group.rotation.y, group.rotation.z].map((r) =>
      round(T.MathUtils.radToDeg(r))
    ) as XYZ;
    change({ ...o, position, rotation });
  }
  return (
    <>
      <primitive object={surroundings} />
      {items.map(({ o, group }) => (
        <primitive
          object={group}
          key={o.id}
          onClick={(event: ThreeEvent<MouseEvent>) => {
            event.stopPropagation();
            if (event.delta > 4) return;
            if (!mode && o.drillDownPageId) open(o.drillDownPageId, event.metaKey || event.ctrlKey);
            else select(o.id);
          }}
        />
      ))}
      {props.map && <Minimap canvas={props.map} items={items} surroundings={surroundings} orbit={orbit} />}
      <OrbitControls ref={orbit} makeDefault enableZoom={zoom} enableDamping={false} minDistance={0.25} />
      {active && mode && !active.o.from && <TransformControls object={active.group} mode={mode} size={0.86} onMouseUp={commit} />}
    </>
  );
}

export default function Stage(props: StageProps) {
  return (
    <Canvas
      frameloop="demand"
      dpr={[1, 2]}
      gl={{ antialias: true, preserveDrawingBuffer: true }}
      flat
      camera={{ position: props.data.camera?.position ?? eye, fov, near: 0.01, far: 10000 }}
      onPointerMissed={() => props.select(undefined)}
      fallback={<p>WebGL 2 is unavailable. Edit the scene source or open it in a WebGL browser.</p>}
    >
      <World {...props} />
    </Canvas>
  );
}
