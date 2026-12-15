/** The scene document contains data only. Coordinates are right handed, Y up. */
export type XYZ = [number, number, number];
type Scalar = number | string;
type Point = [Scalar, Scalar, Scalar];
export const kinds = ['box', 'sphere', 'tensor', 'vector', 'surface', 'path', 'label'] as const;
export type Shape = {
  id: string;
  type: (typeof kinds)[number];
  label?: string;
  color?: string;
  position?: XYZ; // editable translation, independent of animated coordinates
  rotation?: XYZ; // XYZ Euler angles in degrees
  at?: Point;
  size?: XYZ;
  shape?: XYZ;
  vector?: Point;
  height?: string;
  point?: Point;
  count?: number;
  drillDownPageId?: string;
  opacity?: number; // 0.05 to 1
  wireframe?: boolean; // box only: edges without faces
  visible?: Scalar; // shown while the result is above zero, for example "t >= 3"
  highlight?: Highlight[]; // tensor cells, later entries win
  from?: string; // vector only: connect two objects by ID
  to?: string;
  reveal?: boolean; // path only: false keeps the whole path drawn on a timeline
};
type Highlight = { x?: Scalar; y?: Scalar; z?: Scalar; color?: string };
export type Slider = { id: string; label?: string; min: number; max: number; step: number; value: number };
export type Scene = {
  objects: Shape[];
  sliders?: Slider[];
  timeline?: { steps: number; initial?: number; fps?: number };
  camera?: { position: XYZ; target?: XYZ };
  grid?: boolean;
};

type Scope = Record<string, number>;
type Fn = (scope: Scope) => number;
const math = new Map<string, (...values: number[]) => number>([
  ['sin', Math.sin],
  ['cos', Math.cos],
  ['sqrt', Math.sqrt],
  ['abs', Math.abs],
  ['exp', Math.exp],
  ['log', Math.log],
  ['floor', Math.floor],
  ['pow', Math.pow],
  ['min', Math.min],
  ['max', Math.max],
]);

/** Arithmetic and comparisons only. No property access, dynamic code, loops, implicit globals or user functions. */
export function formula(input: Scalar, variables: string[]): Fn {
  if (typeof input === 'number' && Number.isFinite(input)) return () => input;
  if (typeof input !== 'string' || input.length > 240)
    throw Error('Expected a number or a formula up to 240 characters.');
  const tokens = input.match(/[a-zA-Z_]\w*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|\S/g) ?? [];
  let i = 0;
  function expect(token: string) {
    if (tokens[i++] !== token) throw Error('Expected ' + token + ' in ' + input);
  }
  function atom(): Fn {
    const name = tokens[i++];
    if (name === '-') {
      const f = atom();
      return (s) => -f(s);
    }
    if (name === '(') {
      const f = compare();
      expect(')');
      return f;
    }
    if (name === 'pi') return () => Math.PI;
    if (Number.isFinite(Number(name))) return () => Number(name);
    if (variables.includes(name)) return (s) => s[name];
    const fn = math.get(name);
    if (!fn)
      throw Error(
        'Unknown term ' + (name ?? 'at the end') + ' in ' + input + '. Use ' +
          [...variables, 'pi', ...math.keys()].join(', ')
      );
    expect('(');
    const a = compare();
    if (['pow', 'min', 'max'].includes(name)) {
      expect(',');
      const b = compare();
      expect(')');
      return (s) => fn(a(s), b(s));
    }
    expect(')');
    return (s) => fn(a(s));
  }
  function product() {
    let f = atom();
    while (tokens[i] === '*' || tokens[i] === '/') {
      const op = tokens[i++],
        a = f,
        b = atom();
      f = op === '*' ? (s) => a(s) * b(s) : (s) => a(s) / b(s);
    }
    return f;
  }
  function sum() {
    let f = product();
    while (tokens[i] === '+' || tokens[i] === '-') {
      const op = tokens[i++],
        a = f,
        b = product();
      f = op === '+' ? (s) => a(s) + b(s) : (s) => a(s) - b(s);
    }
    return f;
  }
  // A comparison gives 1 or 0, so "t >= 3" can switch an object on.
  function compare(): Fn {
    const a = sum();
    if (tokens[i] !== '<' && tokens[i] !== '>') return a;
    let op = tokens[i++];
    if (tokens[i] === '=') op += tokens[i++];
    const b = sum();
    if (op === '<') return (s) => +(a(s) < b(s));
    if (op === '>') return (s) => +(a(s) > b(s));
    return op === '<=' ? (s) => +(a(s) <= b(s)) : (s) => +(a(s) >= b(s));
  }
  const f = compare();
  if (i !== tokens.length)
    throw Error('Unexpected ' + tokens[i] + ' in ' + input + (tokens[i] === '^' ? '. Use pow(a, b)' : ''));
  return (s) => {
    const n = f(s);
    if (!Number.isFinite(n) || Math.abs(n) > 1e5)
      throw Error('Result of ' + input + ' is not a number within 100000');
    return n;
  };
}

function fail(detail: string): never {
  throw Error('Invalid 3D scene. ' + detail);
}
function check(ok: unknown, detail: string): asserts ok {
  if (!ok) fail(detail);
}
const finite = (n: number) => Number.isFinite(n) && Math.abs(n) <= 10000;
const count = (n: number, max: number) => Number.isInteger(n) && n >= 1 && n <= max;
const triple = (p: unknown): p is XYZ => Array.isArray(p) && p.length === 3 && p.every(finite);
const name = (s?: string) => s === undefined || (typeof s === 'string' && s.length <= 100);
const id = (s: string) => typeof s === 'string' && /^[a-zA-Z][\w-]{0,47}$/.test(s);
const hex = (s?: string) => s === undefined || (typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s));

const common = ['id', 'type', 'label', 'color', 'opacity', 'visible', 'position', 'rotation', 'at', 'drillDownPageId'];
const own: Record<Shape['type'], string[]> = {
  box: ['size', 'wireframe'],
  sphere: ['size'],
  tensor: ['shape', 'size', 'highlight'],
  vector: ['vector', 'from', 'to'],
  surface: ['height', 'size'],
  path: ['point', 'count', 'reveal'],
  label: [],
};
/** A misspelled key would otherwise be dropped without a word. Undefined values are absent keys. */
function only(value: unknown, allowed: string[], where: string): asserts value is Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value), where + ' must be an object');
  for (const [key, v] of Object.entries(value))
    check(v === undefined || allowed.includes(key), where + ' has unknown key "' + key + '". Use ' + allowed.join(', '));
}

/** Shared ingress checks for the bridge, code drawer, Markdown fences and saved pages. */
export function readScene(value: unknown): Scene {
  const d = value as Scene;
  only(d, ['objects', 'sliders', 'timeline', 'camera', 'grid'], 'The scene');
  check(Array.isArray(d.objects) && d.objects.length <= 64, 'objects must be a list of up to 64');
  check(d.sliders === undefined || (Array.isArray(d.sliders) && d.sliders.length <= 8), 'sliders must be a list of up to 8');
  const vars = ['t'];
  for (const p of d.sliders ?? []) {
    only(p, ['id', 'label', 'min', 'max', 'step', 'value'], 'A slider');
    check(
      id(p.id) &&
        !p.id.includes('-') &&
        !vars.includes(p.id) &&
        !math.has(p.id) &&
        !['i', 'x', 'z', 'pi', 'constructor', 'prototype'].includes(p.id),
      'Slider id ' + JSON.stringify(p.id) + ' must be a unique letter followed by letters, digits or _. ' +
        'Reserved: t, i, x, z, pi and function names'
    );
    check(name(p.label), 'Slider ' + p.id + ' label must be text up to 100 characters');
    check(
      [p.min, p.max, p.step, p.value].every(finite) &&
        p.max > p.min &&
        p.step > 0 &&
        p.value >= p.min &&
        p.value <= p.max,
      'Slider ' + p.id + ' needs numbers with min < max, step > 0 and value from ' + p.min + ' to ' + p.max
    );
    vars.push(p.id);
  }
  if (d.timeline !== undefined) {
    const t = d.timeline;
    only(t, ['steps', 'initial', 'fps'], 'timeline');
    check(count(t.steps, 600), 'timeline steps must be a whole number from 1 to 600');
    check(
      t.initial === undefined || (Number.isInteger(t.initial) && t.initial >= 0 && t.initial <= t.steps),
      'timeline initial must be a whole number from 0 to ' + t.steps
    );
    check(t.fps === undefined || count(t.fps, 30), 'timeline fps must be a whole number from 1 to 30');
  }
  check(d.grid === undefined || typeof d.grid === 'boolean', 'grid must be true or false');
  if (d.camera !== undefined) {
    only(d.camera, ['position', 'target'], 'camera');
    check(
      triple(d.camera.position) && triple(d.camera.target ?? [0, 0, 0]),
      'camera position and target must be [x, y, z] numbers'
    );
  }
  const ids = new Set<string>();
  let cells = 0,
    surfaces = 0,
    samples = 0;
  d.objects.forEach((o, n) => {
    check(o && typeof o === 'object', 'Object ' + (n + 1) + ' must be an object');
    check(
      id(o.id),
      'Object ' + (n + 1) + ' needs an id: a letter followed by up to 47 letters, digits, _ or -'
    );
    check(!ids.has(o.id), 'Two objects share the id ' + o.id);
    ids.add(o.id);
    const me = 'Object ' + o.id;
    check(kinds.includes(o.type), me + ' has type ' + JSON.stringify(o.type) + '. Use ' + kinds.join(', '));
    only(o, [...common, ...own[o.type]], me + ' (' + o.type + ')');
    check(name(o.label), me + ' label must be text up to 100 characters');
    check(name(o.drillDownPageId), me + ' drillDownPageId must be a page ID');
    check(hex(o.color), me + ' color must be #rrggbb, for example #5578df');
    check(
      o.opacity === undefined || (typeof o.opacity === 'number' && o.opacity >= 0.05 && o.opacity <= 1),
      me + ' opacity must be a number from 0.05 to 1'
    );
    for (const flag of ['wireframe', 'reveal'] as const)
      check(o[flag] === undefined || typeof o[flag] === 'boolean', me + ' ' + flag + ' must be true or false');
    if (o.rotation !== undefined) check(triple(o.rotation), me + ' rotation must be [x, y, z] degrees');
    if (o.position !== undefined) check(triple(o.position), me + ' position must be [x, y, z] numbers');
    if (o.size !== undefined)
      check(triple(o.size) && o.size.every((v) => v > 0), me + ' size must be three numbers above zero');
    if (o.type === 'tensor') {
      const shape = o.shape === undefined ? ([4, 2, 3] as XYZ) : o.shape;
      check(triple(shape) && shape.every((v) => count(v, 64)), me + ' shape must be three cell counts from 1 to 64');
      cells += shape[0] * shape[1] * shape[2];
      check(
        o.highlight === undefined || (Array.isArray(o.highlight) && o.highlight.length <= 16),
        me + ' highlight must be a list of up to 16 entries'
      );
      for (const h of o.highlight ?? []) {
        only(h, ['x', 'y', 'z', 'color'], me + ' highlight entry');
        check(hex(h.color), me + ' highlight color must be #rrggbb');
      }
    }
    if (o.type === 'surface') {
      surfaces++;
      check(typeof o.height === 'string', me + ' needs a height formula over x and z, for example "0.2*(x*x+z*z)"');
    }
    if (o.type === 'path') {
      check(o.point, me + ' needs point: three formulas over the sample index i');
      check(count(o.count ?? 16, 256), me + ' count must be a whole number from 1 to 256');
      samples += o.count ?? 16;
    }
    if (o.from !== undefined || o.to !== undefined) {
      check(typeof o.from === 'string' && typeof o.to === 'string', me + ' needs both from and to object IDs');
      for (const field of ['vector', 'at', 'position', 'rotation'] as const)
        check(o[field] === undefined, me + ' connects two objects, so remove ' + field);
    }
    for (const field of ['at', 'point', 'vector'] as const) {
      const p = o[field];
      check(p === undefined || (Array.isArray(p) && p.length === 3), me + ' ' + field + ' must be [x, y, z]');
    }
  });
  for (const o of d.objects) {
    if (o.from === undefined) continue;
    for (const end of [o.from, o.to!]) {
      const other = d.objects.find((x) => x.id === end);
      check(other && other !== o, 'Object ' + o.id + ' connects to ' + end + ', which is not another object in this scene');
      check(other.from === undefined, 'Object ' + o.id + ' cannot connect to ' + end + ', which is itself a connector');
    }
    check(o.from !== o.to, 'Object ' + o.id + ' needs two different objects in from and to');
  }
  check(cells <= 8192 && surfaces <= 4 && samples <= 1024, 'The scene budget is 8192 tensor cells, 4 surfaces and 1024 path samples');
  probe(d, vars);
  return d;
}

const uses = (v: Scalar | undefined, key: string) => typeof v === 'string' && new RegExp('\\b' + key + '\\b').test(v);
const spread = <V,>(all: V[], most: number) =>
  all.length <= most ? all : Array.from({ length: most }, (_, n) => all[Math.round((n * (all.length - 1)) / (most - 1))]);

/** Run every formula where the scene can actually go: each step, and each stop of each slider.
 * A scene that parses but divides by zero would otherwise save and then fail to draw.
 * A formula is only run again for a variable it mentions. A long path or a surface costs hundreds
 * of evaluations a time, so it tries at least 24 values of a variable, always including both ends. */
function probe(d: Scene, vars: string[]) {
  const sliders = d.sliders ?? [];
  const base: Scope = Object.fromEntries(sliders.map((s) => [s.id, s.value]));
  base.t = d.timeline?.initial ?? 0;
  const ranges: [string, number[]][] = [['t', Array.from({ length: (d.timeline?.steps ?? 0) + 1 }, (_, t) => t)]];
  for (const s of sliders) {
    const stops = Array.from({ length: Math.floor((s.max - s.min) / s.step + 1e-9) + 1 }, (_, n) => s.min + n * s.step);
    ranges.push([s.id, spread([...stops, s.max], 200)]);
  }
  for (const o of d.objects) {
    let field = '';
    let where: Scope | undefined;
    try {
      const run = (source: Scalar[], cost: number, f: (scope: Scope) => void) => {
        where = base;
        f(base);
        for (const [key, values] of ranges)
          if (source.some((v) => uses(v, key)))
            for (const value of spread(values, Math.max(24, Math.floor(20000 / cost))))
              f((where = { ...base, [key]: value }));
        where = undefined;
      };
      const plain: [string, Scalar][] = [
        ...(['at', 'vector'] as const).flatMap((key) => (o[key] ?? []).map((v): [string, Scalar] => [key, v])),
        ...(o.visible === undefined ? [] : [['visible', o.visible] as [string, Scalar]]),
        ...(o.highlight ?? []).flatMap((h) =>
          [h.x, h.y, h.z].filter((v) => v !== undefined).map((v): [string, Scalar] => ['highlight', v])
        ),
      ];
      for (const [key, source] of plain) {
        field = key;
        run([source], 1, formula(source, vars));
      }
      if (o.type === 'path') {
        field = 'point';
        const point = o.point!.map((v) => formula(v, [...vars, 'i']));
        run(o.point!, 3 * (o.count ?? 16), (scope) => {
          const s = { ...scope, i: 0 };
          for (s.i = 0; s.i < (o.count ?? 16); s.i++) for (const f of point) f(s);
        });
      }
      if (o.type === 'surface') {
        field = 'height';
        const height = formula(o.height!, [...vars, 'x', 'z']);
        const [w, , depth] = o.size ?? [6, 1, 6];
        run([o.height!], 2401, (scope) => {
          const s = { ...scope, x: 0, z: 0 };
          // The same 49 by 49 grid the surface is drawn on.
          for (let a = 0; a <= 48; a++)
            for (let b = 0; b <= 48; b++) {
              s.x = a * (w / 48) - w / 2;
              s.z = b * (depth / 48) - depth / 2;
              height(s);
            }
        });
      }
    } catch (e) {
      const at = where && Object.entries(where).map(([k, v]) => (k === 't' ? 'step ' + v : k + ' = ' + v));
      fail('Object ' + o.id + ' ' + field + ': ' + (e as Error).message + (at ? ' (at ' + at.join(', ') + ')' : ''));
    }
  }
}

export type ScenePatch = {
  update?: ({ id: string } & { [K in keyof Shape]?: Shape[K] | null })[];
  add?: Shape[];
  remove?: string[];
  sliders?: Record<string, number> | Slider[];
  timeline?: Partial<NonNullable<Scene['timeline']>> | null;
  camera?: Scene['camera'] | null;
  grid?: boolean | null;
};

/** Change part of a scene and keep the rest, including moves the reader made since it was read.
 * null removes a key. The result is validated as a whole. */
export function patchScene(scene: Scene, value: unknown): Scene {
  const patch = value as ScenePatch;
  only(patch, ['update', 'add', 'remove', 'sliders', 'timeline', 'camera', 'grid'], 'The patch');
  const list = (key: 'update' | 'add' | 'remove') => {
    check(patch[key] === undefined || Array.isArray(patch[key]), key + ' must be a list');
    return (patch[key] ?? []) as unknown[];
  };
  const known = () => 'This scene has ' + (objects.map((o) => o.id).join(', ') || 'no objects');
  const drop = <V extends object>(v: V) =>
    Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined)) as V;
  let objects = scene.objects;
  for (const gone of list('remove')) {
    check(objects.some((o) => o.id === gone), 'remove names ' + JSON.stringify(gone) + '. ' + known());
    objects = objects.filter((o) => o.id !== gone);
  }
  for (const change of list('update') as { id: string }[]) {
    check(change && objects.some((o) => o.id === change.id), 'update names ' + JSON.stringify(change?.id) + '. ' + known());
    objects = objects.map((o) => (o.id === change.id ? (drop({ ...o, ...change }) as Shape) : o));
  }
  for (const o of list('add') as Shape[]) {
    check(o && !objects.some((x) => x.id === o.id), 'add repeats the id ' + JSON.stringify(o?.id) + '. Use update to change it');
    objects = [...objects, o];
  }
  const next: Scene = { ...scene, objects };
  if (Array.isArray(patch.sliders)) next.sliders = patch.sliders;
  else if (patch.sliders) {
    const values = patch.sliders;
    for (const key of Object.keys(values))
      check(
        scene.sliders?.some((s) => s.id === key),
        'sliders names ' + key + '. This scene has ' + (scene.sliders?.map((s) => s.id).join(', ') || 'no sliders')
      );
    next.sliders = scene.sliders?.map((s) => (Object.hasOwn(values, s.id) ? { ...s, value: values[s.id] } : s));
  }
  if (patch.timeline === null) delete next.timeline;
  else if (patch.timeline) next.timeline = drop({ ...scene.timeline, ...patch.timeline }) as Scene['timeline'];
  if (patch.camera === null) delete next.camera;
  else if (patch.camera) next.camera = patch.camera;
  if (patch.grid === null) delete next.grid;
  else if (patch.grid !== undefined) next.grid = patch.grid;
  return readScene(next);
}
