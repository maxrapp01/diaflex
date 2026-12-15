import { drillGlyph } from '../utils/drillPath';
export type LinkPages = Record<string, { blocks: { type: string }[] }>;
import * as T from 'three';
import { formula, readScene, type Scene, type Shape, type XYZ } from './scene';

export const origin: XYZ = [0, 0, 0];
export const eye: XYZ = [6, 5, 8];
export const fov = 39;
export const views = { iso: eye, top: [0, 1, 0], front: [0, 0, 1], side: [1, 0, 0] } as const;
export type ViewName = keyof typeof views;
type Build = { pages?: LinkPages; labels?: number; all?: boolean };
// A see-through object must not hide what is drawn inside or behind it.
const look = (o: Shape) => ({ transparent: (o.opacity ?? 1) < 1, opacity: o.opacity ?? 1, depthWrite: (o.opacity ?? 1) >= 1 });

function badge(text: string, dark: boolean, size: number, kind?: string) {
  const c = document.createElement('canvas');
  c.width = 1200;
  c.height = 84;
  const ctx = c.getContext('2d')!;
  const font = '600 42px system-ui, sans-serif';
  ctx.font = font;
  const extra = kind ? 62 : 0;
  c.width = Math.min(1200, Math.ceil(ctx.measureText(text).width) + 60 + extra);
  ctx.font = font;
  ctx.fillStyle = dark ? '#262938ed' : '#ffffffed';
  ctx.beginPath();
  ctx.roundRect(2, 2, c.width - 4, 80, 22);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = dark ? '#464e66' : '#cdd5e3';
  ctx.stroke();
  ctx.fillStyle = dark ? '#f5f7ff' : '#152846';
  ctx.fillText(text, 30, 56, c.width - 60 - extra);
  if (kind) {
    // The diagram badge: a 20 unit chip around a 13 unit Lucide icon, here at 2.6 canvas pixels per unit.
    ctx.translate(c.width - 78, 16);
    ctx.scale(2.6, 2.6);
    ctx.strokeStyle = dark ? '#a5b4fc' : '#4f46e5';
    ctx.lineWidth = 1.3;
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.roundRect(0, 0, 20, 20, 5);
    ctx.stroke();
    ctx.translate(3.5, 3.5);
    ctx.scale(13 / 24, 13 / 24);
    ctx.lineWidth = 2;
    ctx.stroke(new Path2D(drillGlyph(kind)));
  }
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  // placeLabels sizes it: steady on screen up close, shrinking with the scene once the camera backs away.
  const sprite = new T.Sprite(new T.SpriteMaterial({ map, depthTest: false }));
  sprite.userData.unit = [c.width / 2000, c.height / 2000];
  sprite.userData.far = size * 1.25;
  sprite.scale.set((c.width / 2000) * size, (c.height / 2000) * size, 1);
  sprite.renderOrder = 10;
  // Labels draw in front of geometry. Pick them first even when their anchor is behind a surface.
  const raycast = sprite.raycast.bind(sprite);
  sprite.raycast = (ray, hits) => {
    const start = hits.length;
    raycast(ray, hits);
    for (let i = start; i < hits.length; i++) hits[i].distance = 0;
  };
  return sprite;
}

function surface(o: Shape, vars: Record<string, number>, color: T.Color, dark: boolean) {
  const height = formula(o.height!, [...Object.keys(vars), 'x', 'z']);
  const [w, , d] = o.size ?? [6, 1, 6];
  const geometry = new T.PlaneGeometry(w, d, 48, 48).rotateX(-Math.PI / 2);
  const p = geometry.attributes.position;
  let low = Infinity,
    high = -Infinity;
  for (let k = 0; k < p.count; k++) {
    const y = height({ ...vars, x: p.getX(k), z: p.getZ(k) });
    low = Math.min(low, y);
    high = Math.max(high, y);
    p.setY(k, y);
  }
  geometry.computeVertexNormals();
  const colors: number[] = [];
  for (let k = 0; k < p.count; k++) {
    const ratio = (p.getY(k) - low) / (high - low || 1);
    const tint = color.clone().lerp(new T.Color(dark ? '#70e4d4' : '#acf3ed'), Math.sqrt(ratio));
    colors.push(...tint.toArray());
  }
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  const mesh = new T.Mesh(
    geometry,
    new T.MeshStandardMaterial({
      ...look(o),
      vertexColors: true,
      side: T.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    })
  );
  const lines: T.Vector3[] = [];
  for (let i = 0; i <= 48; i += 3) {
    for (let j = 0; j < 48; j++) {
      for (const k of [j, j + 1]) lines.push(new T.Vector3().fromBufferAttribute(p, i * 49 + k));
      for (const k of [j, j + 1]) lines.push(new T.Vector3().fromBufferAttribute(p, k * 49 + i));
    }
  }
  const grid = new T.LineSegments(
    new T.BufferGeometry().setFromPoints(lines),
    new T.LineBasicMaterial({ color: '#183652', transparent: true, opacity: 0.28 * (o.opacity ?? 1) })
  );
  grid.raycast = () => {}; // Lines are picked from a world unit away. The surface itself is the target.
  mesh.add(grid);
  return mesh;
}

function extent(o: Shape): XYZ {
  if (o.type === 'tensor') return o.size ?? ((o.shape ?? [4, 2, 3]).map((n) => n * 0.65) as XYZ);
  if (o.type === 'surface') return [(o.size ?? [6, 1, 6])[0], 0, (o.size ?? [6, 1, 6])[2]];
  return o.type === 'box' || o.type === 'sphere' ? o.size ?? [1, 1, 1] : [0, 0, 0];
}

/** How far the object reaches from its centre along a direction, so a connector stops at its surface. */
function reach(o: Shape, direction: T.Vector3) {
  const turn = new T.Euler(...((o.rotation ?? origin).map(T.MathUtils.degToRad) as XYZ));
  const d = direction.clone().applyQuaternion(new T.Quaternion().setFromEuler(turn).invert()).toArray();
  const half = extent(o).map((n) => n / 2);
  if (direction.lengthSq() < 1e-12) return 0;
  if (o.type === 'sphere') return 1 / Math.hypot(...d.map((n, i) => n / half[i]));
  const hits = d.map((n, i) => (Math.abs(n) > 1e-6 ? half[i] / Math.abs(n) : Infinity));
  return Math.min(...hits) === Infinity ? 0 : Math.min(...hits);
}

function tensor(o: Shape, color: T.Color, vars: Record<string, number>) {
  const [a, b, c] = o.shape ?? [4, 2, 3];
  const [w, h, d] = extent(o);
  const marks = (o.highlight ?? []).map((mark) => ({
    color: new T.Color(mark.color ?? '#ff702a'),
    cell: [mark.x, mark.y, mark.z].map((v) => v === undefined ? undefined : Math.round(formula(v, Object.keys(vars))(vars))),
  }));
  const cells = new T.InstancedMesh(
    new T.BoxGeometry((w / a) * 0.91, (h / b) * 0.91, (d / c) * 0.91),
    new T.MeshStandardMaterial({ ...look(o), color: marks.length ? '#ffffff' : color }),
    a * b * c
  );
  let index = 0;
  const m = new T.Matrix4();
  for (let i = 0; i < a; i++)
    for (let j = 0; j < b; j++)
      for (let k = 0; k < c; k++) {
        const at = [i, j, k];
        const mark = marks.findLast((item) => item.cell.every((n, axis) => n === undefined || n === at[axis]));
        if (marks.length) cells.setColorAt(index, mark?.color ?? color);
        cells.setMatrixAt(
          index++,
          m.makeTranslation(((i + 0.5) / a - 0.5) * w, ((j + 0.5) / b - 0.5) * h, ((k + 0.5) / c - 0.5) * d)
        );
      }
  return cells;
}

/** labels is the distance of the home view. Leave it out to measure the geometry alone.
 * all ignores visibility and path reveal, for framing every step at once. */
export function buildObject(o: Shape, scene: Scene, t: number, dark: boolean, { pages, labels, all }: Build = {}) {
  const vars = Object.fromEntries((scene.sliders ?? []).map((p) => [p.id, p.value]));
  vars.t = t;
  const point = (p: NonNullable<Shape['at']>, scope = vars) =>
    new T.Vector3().fromArray(p.map((v) => formula(v, Object.keys(scope))(scope)));
  const anchor = (item: Shape) => point(item.at ?? origin).add(new T.Vector3(...(item.position ?? origin)));
  const shown = (item: Shape) =>
    all || item.visible === undefined || formula(item.visible, Object.keys(vars))(vars) > 0;
  const group = new T.Group();
  group.name = o.id;
  group.position.copy(anchor(o));
  const ends = o.from === undefined ? [] : [o.from, o.to].map((end) => scene.objects.find((item) => item.id === end)!);
  const turn = () => group.rotation.set(...((o.rotation ?? origin).map(T.MathUtils.degToRad) as XYZ));
  if (!shown(o) || !ends.every(shown)) {
    group.visible = false;
    turn();
    return group;
  }
  const color = new T.Color(o.color ?? '#5578df');
  let labelAt = new T.Vector3();
  if (o.type === 'surface') {
    group.add(surface(o, vars, color, dark));
  } else if (o.type === 'tensor') {
    group.add(tensor(o, color, vars));
  } else if (o.type === 'path') {
    const n = Math.min(o.count ?? 16, scene.timeline && o.reveal !== false && !all ? t + 1 : Infinity);
    const functions = o.point!.map((v) => formula(v, [...Object.keys(vars), 'i']));
    const points = Array.from({ length: n }, (_, i) =>
      new T.Vector3().fromArray(functions.map((f) => f({ ...vars, i })))
    );
    const beads = new T.InstancedMesh(
      new T.SphereGeometry(0.067, 16, 12),
      new T.MeshStandardMaterial({ ...look(o), color }),
      n
    );
    points.forEach((v, i) => {
      const s = i === n - 1 ? 2 : 1;
      beads.setMatrixAt(i, new T.Matrix4().makeScale(s, s, s).setPosition(v));
    });
    group.add(beads);
    const rod = new T.CylinderGeometry(0.026, 0.026, 1, 8);
    const links = new T.InstancedMesh(rod, new T.MeshBasicMaterial({ ...look(o), color }), n - 1);
    for (let i = 1; i < n; i++) {
      const delta = points[i].clone().sub(points[i - 1]);
      const mid = points[i].clone().lerp(points[i - 1], 0.5);
      const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), delta.clone().normalize());
      links.setMatrixAt(i - 1, new T.Matrix4().compose(mid, q, new T.Vector3(1, delta.length(), 1)));
    }
    group.add(links);
    labelAt = points[n - 1].clone();
  } else if (o.type === 'vector') {
    let v = point(o.vector ?? [2, 1, 0]);
    if (ends.length) {
      // From surface to surface, leaving a small gap. Nothing is drawn while the two overlap.
      const [a, b] = ends.map(anchor);
      const along = b.clone().sub(a);
      const gap = along.length() - reach(ends[0], along.normalize()) - reach(ends[1], along) - 0.16;
      group.position.copy(a).addScaledVector(along, reach(ends[0], along) + 0.08);
      v = along.multiplyScalar(Math.max(0, gap));
    }
    const len = v.length();
    if (len > 0.02) {
      const dir = v.clone().normalize();
      const head = Math.min(0.38, len * 0.32);
      const shaft = new T.Mesh(
        new T.CylinderGeometry(0.036, 0.036, len - head),
        new T.MeshStandardMaterial({ ...look(o), color })
      );
      const cone = new T.Mesh(
        new T.ConeGeometry(head * 0.36, head, 24),
        new T.MeshStandardMaterial({ ...look(o), color })
      );
      shaft.position.y = (len - head) / 2;
      cone.position.y = len - head / 2;
      const arrow = new T.Group();
      arrow.add(shaft, cone);
      arrow.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir);
      group.add(arrow);
    }
    labelAt = ends.length ? v.clone().multiplyScalar(0.5) : v;
  } else if (o.type !== 'label') {
    const mesh = o.wireframe
      ? new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry()), new T.LineBasicMaterial({ ...look(o), color }))
      : new T.Mesh(
          o.type === 'box' ? new T.BoxGeometry() : new T.SphereGeometry(0.5, 32, 24),
          new T.MeshStandardMaterial({ ...look(o), color })
        );
    mesh.scale.set(...(o.size ?? [1, 1, 1]));
    if (o.wireframe) {
      // Pick an outline by its edges, so a click passes through to what it contains.
      const raycast = mesh.raycast.bind(mesh);
      mesh.raycast = (ray, hits) => {
        const wide = ray.params.Line.threshold;
        ray.params.Line.threshold = 0.07;
        raycast(ray, hits);
        ray.params.Line.threshold = wide;
      };
    }
    group.add(mesh);
  }
  if (labels && (o.label || o.type === 'label' || o.drillDownPageId)) {
    const label = badge(
      o.label || o.id,
      dark,
      labels,
      o.drillDownPageId ? pages?.[o.drillDownPageId]?.blocks[0]?.type ?? 'page' : undefined
    );
    if (o.type !== 'label') {
      // Stand above the object as it is turned, whatever size the label is. The label is a child
      // of the turned group, so work out the place in the world and turn it back.
      turn();
      const lift = labelAt.clone().applyQuaternion(group.quaternion);
      if (!['vector', 'path'].includes(o.type))
        lift.set(0, new T.Box3().setFromObject(group).max.y - group.position.y, 0);
      lift.y += 0.16;
      labelAt = lift.applyQuaternion(group.quaternion.clone().invert());
      label.center.set(0.5, 0);
    }
    label.position.copy(labelAt);
    label.userData.home = labelAt.clone();
    group.add(label);
  }
  turn();
  return group;
}

export function environment(grid: boolean, dark: boolean) {
  const group = new T.Group();
  const light = new T.DirectionalLight('#ffffff', 2.2);
  light.position.set(4, 8, 6);
  group.add(new T.HemisphereLight('#ffffff', '#d5e0ff', 1.85), light);
  if (grid) {
    const helper = new T.GridHelper(12, 24, dark ? '#555f74' : '#adbccc', dark ? '#2c3343' : '#e1e7f0');
    helper.position.y = -0.01;
    group.add(helper);
  }
  return group;
}

export function dispose(root: T.Object3D) {
  root.traverse((obj) => {
    if (obj instanceof T.InstancedMesh) obj.dispose();
    if (obj instanceof T.Mesh || obj instanceof T.Line) obj.geometry.dispose();
    if (obj instanceof T.Sprite) obj.material.map?.dispose();
    if (obj instanceof T.Mesh || obj instanceof T.Line || obj instanceof T.Sprite) obj.material.dispose();
  });
}

/** Size each label for the camera: it keeps its reading size from the home view inwards, so zooming
 * in never inflates it, and shrinks with its object further out.
 * With a height, also lift a label that would cover a nearer one on a screen that tall. That is done
 * once for the home view and kept while the camera orbits, so labels never hop about mid-drag. */
export function placeLabels(root: T.Object3D | T.Object3D[], camera: T.PerspectiveCamera, height?: number) {
  const labels: T.Sprite[] = [];
  for (const part of [root].flat())
    part.traverse((item) => {
      if (item instanceof T.Sprite && item.userData.home) labels.push(item);
    });
  camera.updateMatrixWorld();
  const up = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  const placed: { left: number; right: number; bottom: number; top: number }[] = [];
  const items = labels.map((label) => {
    if (height) label.position.copy(label.userData.home);
    label.parent!.updateWorldMatrix(true, false);
    const world = label.parent!.localToWorld(label.position.clone());
    const seen = world.clone().applyMatrix4(camera.matrixWorldInverse);
    const [w, h] = label.userData.unit as [number, number];
    const reach = Math.min(Math.max(-seen.z, 0.01), label.userData.far);
    label.scale.set(w * reach, h * reach, 1);
    return { label, world, depth: -seen.z, x: seen.x, y: seen.y };
  });
  if (!height) return;
  const unit = height / (2 * Math.tan(T.MathUtils.degToRad(camera.fov) / 2));
  for (const { label, world, depth, x, y } of items.filter((i) => i.depth > 0.01).sort((a, b) => a.depth - b.depth)) {
    const px = unit / depth;
    const w = label.scale.x * px,
      h = label.scale.y * px;
    const left = x * px - w / 2,
      start = y * px - label.center.y * h;
    let bottom = start;
    for (let tries = 0; tries <= placed.length; tries++) {
      const hit = placed.find((p) => left < p.right && left + w > p.left && bottom < p.top && bottom + h > p.bottom);
      if (!hit) break;
      bottom = hit.top + 3;
    }
    if (bottom !== start) label.position.copy(label.parent!.worldToLocal(world.addScaledVector(up, (bottom - start) / px)));
    placed.push({ left, right: left + w, bottom, top: bottom + h });
  }
}

/** The view Reset returns to: the saved camera, or one that frames every object across the timeline.
 * A named view frames the scene from that side. */
export function homeCamera(data: Scene, view?: ViewName): { position: XYZ; target: XYZ } {
  if (!view && data.camera) return { position: data.camera.position, target: data.camera.target ?? origin };
  const box = new T.Box3();
  const steps = data.timeline?.steps ?? 0;
  const moving = (o: Shape) => o.from !== undefined || /\bt\b/.test(JSON.stringify(o));
  // Five steps across the timeline catch an object that swings out and back. Still objects are built once.
  for (const o of data.objects)
    for (const t of moving(o) ? new Set([0, 0.25, 0.5, 0.75, 1].map((part) => Math.round(part * steps))) : [0]) {
      const group = buildObject(o, data, t, false, { all: true });
      group.updateMatrixWorld(true);
      box.expandByObject(group).expandByPoint(group.position);
      dispose(group);
    }
  if (box.isEmpty()) return { position: eye, target: origin };
  const { center, radius } = box.getBoundingSphere(new T.Sphere());
  const distance = (Math.max(radius, 0.75) / Math.sin(T.MathUtils.degToRad(fov / 2))) * 1.08;
  const round = (v: T.Vector3) => v.toArray().map((n) => Math.round(n * 1000) / 1000) as XYZ;
  const from = new T.Vector3(...views[view ?? 'iso']).normalize().multiplyScalar(distance).add(center);
  return { position: round(from), target: round(center) };
}
export const viewDistance = (home: { position: XYZ; target: XYZ }) =>
  new T.Vector3(...home.position).distanceTo(new T.Vector3(...home.target));

export type RenderOptions = {
  frames?: number[];
  views?: (ViewName | 'saved')[];
  sliders?: Record<string, number>;
  camera?: Scene['camera']; // replaces the saved view, for example with the reader's live camera
};

/** One picture, or a sheet with a captioned panel for every requested step and view. */
export function renderScene(input: Scene, scheme: 'light' | 'dark', pages?: LinkPages, options: RenderOptions = {}) {
  const set = options.sliders ?? {};
  for (const key of Object.keys(set))
    if (!input.sliders?.some((s) => s.id === key))
      throw Error('No slider ' + key + '. This scene has ' + (input.sliders?.map((s) => s.id).join(', ') || 'no sliders'));
  const data = readScene({
    ...input,
    sliders: input.sliders?.map((s) => (Object.hasOwn(set, s.id) ? { ...s, value: set[s.id] } : s)),
  });
  const steps = data.timeline?.steps ?? 0;
  const frames = options.frames ?? [data.timeline?.initial ?? 0];
  for (const frame of frames)
    if (!Number.isInteger(frame) || frame < 0 || frame > steps)
      throw Error('Step ' + frame + ' is outside this scene. Use 0' + (steps ? ' to ' + steps : ', it has no timeline'));
  const names = options.views ?? ['saved'];
  for (const view of names)
    if (view !== 'saved' && !Object.hasOwn(views, view)) throw Error('Unknown view ' + view + '. Use saved, iso, top, front, side');
  for (const p of options.camera ? [options.camera.position, options.camera.target ?? origin] : [])
    if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite))
      throw Error('camera position and target must be [x, y, z] numbers');
  const panels = frames.flatMap((frame) => names.map((view) => ({ frame, view })));
  if (!panels.length || panels.length > 12) throw Error('Render 1 to 12 panels at once.');
  const dark = scheme === 'dark',
    single = panels.length === 1,
    width = single ? 1280 : 800,
    height = single ? 720 : 450,
    columns = single ? 1 : panels.length <= 4 ? 2 : 3;
  const sheet = document.createElement('canvas');
  sheet.width = columns * width;
  sheet.height = Math.ceil(panels.length / columns) * height;
  const ctx = sheet.getContext('2d')!;
  ctx.fillStyle = dark ? '#101217' : '#fbfcfd';
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  // Labels keep the size they have for the reader, whose home view is the scene's own.
  const reset = homeCamera(data);
  const saved = options.camera
    ? { position: options.camera.position, target: options.camera.target ?? origin }
    : reset;
  const renderer = new T.WebGLRenderer({ antialias: true });
  try {
    renderer.setSize(width, height);
    renderer.setClearColor(ctx.fillStyle);
    panels.forEach(({ frame, view }, n) => {
      const home = view === 'saved' ? saved : homeCamera(data, view);
      const scene = new T.Scene();
      const camera = new T.PerspectiveCamera(fov, width / height, 0.01, 10000);
      camera.position.set(...home.position);
      camera.lookAt(...home.target);
      try {
        scene.add(environment(data.grid ?? true, dark));
        for (const o of data.objects)
          scene.add(buildObject(o, data, frame, dark, { pages, labels: viewDistance(view === 'saved' ? reset : home) }));
        // A live camera shows the labels where the reader has them: spread for the home view.
        const spread = camera.clone();
        if (view === 'saved') {
          spread.position.set(...reset.position);
          spread.lookAt(...reset.target);
        }
        placeLabels(scene, spread, height);
        placeLabels(scene, camera);
        renderer.render(scene, camera);
        const x = (n % columns) * width,
          y = Math.floor(n / columns) * height;
        ctx.drawImage(renderer.domElement, x, y, width, height);
        if (!single) {
          ctx.font = '600 20px system-ui, sans-serif';
          ctx.fillStyle = dark ? '#f5f7ff' : '#152846';
          ctx.fillText((data.timeline ? 'Step ' + frame + ' · ' : '') + view, x + 16, y + 30);
          ctx.strokeStyle = dark ? '#2c3343' : '#e1e7f0';
          ctx.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
        }
      } finally {
        dispose(scene);
      }
    });
    return { dataURL: sheet.toDataURL(), width: sheet.width, height: sheet.height, panels };
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
