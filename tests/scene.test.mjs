import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readScene, formula, patchScene } from '../src/scene/scene.ts';
import { components, preset } from '../src/scene/library.ts';
import { linkCanvasPick } from '../src/notes/nest.ts';
import { canvasView, findCanvasTab, unlinkDeletedChildren, withTabData } from '../src/utils/sketchTabs.ts';

const sample = (name) =>
  readScene(JSON.parse(readFileSync(new URL('../src/scene/examples/' + name + '.json', import.meta.url))));
const scene = sample('descent');

test('custom formulas only access arithmetic, permitted functions and bound variables', () => {
  const f = formula('-sqrt(4) + 2*pow(rate,2) - cos(pi)', ['rate']);
  assert.equal(f({ rate: 2 }), 7);
  for (const unsafe of [
    'constructor(1)',
    'x.foo',
    'x[0]',
    'x=1',
    'x;1',
    'this',
    'document',
    'fetch(1)',
    'sum(1,2)',
    'x +',
    'sin(1,2)',
    '0'.repeat(241),
  ]) {
    assert.throws(() => formula(unsafe, ['x']));
  }
  for (const invalid of ['1/0', 'sqrt(-1)', 'pow(10,100)']) assert.throws(() => formula(invalid, [])({}));
});

test('rejects malformed or oversized scenes before allocating geometry', () => {
  for (const o of [
    { type: 'tensor', shape: [64, 64, 64] },
    { type: 'tensor', shape: [1, 0, 3] },
    { type: 'tensor', shape: null },
    { type: 'box', rotation: [1, 2] },
    { type: 'sphere', size: [-1, 2, 3] },
    { type: 'surface', height: 'rate' },
    { type: 'path', point: [1, 2, 'i'], count: 999 },
    { type: 'label', color: 'url(http://example.com)' },
  ])
    assert.throws(() => readScene({ objects: [{ id: 'a', ...o }] }));
  assert.throws(() => readScene({ objects: [], timeline: { steps: 900 } }));
  assert.throws(() => readScene({ objects: [components[0], components[0]] }));
  assert.throws(() => readScene({ ...scene, sliders: [{ ...scene.sliders[0], id: 'constructor' }] }));
});

test('the demo updates are gradient steps on the displayed surface', () => {
  const loss = formula(scene.objects[0].height, ['x', 'z']);
  const path = scene.objects[1].point.map((v) => formula(v, ['i', 'rate']));
  for (const rate of [0.05, 0.5, 0.85, 1]) {
    let x = -2.4,
      z = -2.5;
    for (let i = 0; i <= scene.timeline.steps; i++) {
      const [a, h, b] = path.map((f) => f({ rate, i }));
      assert.ok(Math.abs(a - x) + Math.abs(b - z) + Math.abs(h - 0.1 - loss({ x, z })) < 1e-10);
      x -= rate * 2 * x;
      z -= (rate * z) / 2;
    }
  }
});

test('built-ins and reusable presets work without a parent document', () => {
  readScene({ objects: components });
  for (const data of [scene, sample('shards')]) {
    const objects = data.objects.map((o) => preset({ ...o, drillDownPageId: 'x' }, data));
    readScene({ objects });
    assert.ok(objects.every((o) => !o.drillDownPageId && !o.at));
  }
});

test('three canvas kinds round-trip independently, nested links protect occupied targets', () => {
  const block = {
    id: 'x',
    type: 'scene',
    title: '3D',
    scene,
    tabs: [
      { id: 'drawing', title: 'Drawing', sketch: { elements: [] } },
      { id: 'graph', title: 'Graph', diagram: { nodes: [] } },
      { id: 'tensor', title: 'Shards', scene: sample('shards') },
    ],
  };
  assert.equal(canvasView(block, 'main').scene, scene);
  assert.equal(withTabData(block, 'drawing', { scene }), block);
  assert.equal(withTabData(block, 'main', { sketch: { elements: [] } }), block);
  const picked = findCanvasTab(block, 'tensor');
  const next = withTabData(block, 'tensor', linkCanvasPick(picked, 'left', 'child'));
  const child = findCanvasTab(next, 'tensor');
  assert.equal(child.scene.objects[0].drillDownPageId, 'child');
  assert.equal(linkCanvasPick(child, 'left', 'other'), null);
  const clean = unlinkDeletedChildren(next, new Set(['child']));
  assert.equal(findCanvasTab(clean, 'tensor').scene.objects[0].drillDownPageId, undefined);
  assert.equal(clean.scene, scene);
  assert.equal(clean.tabs[0], block.tabs[0]);
  assert.equal(clean.tabs[1], block.tabs[1]);
});

test('a scene that would not draw is refused with the object and the fix named', () => {
  const refuse = (objects, message, extra = {}) =>
    assert.throws(() => readScene({ objects, ...extra }), (e) => message.test(e.message) || assert.fail(e.message));
  refuse([{ id: 'a', type: 'box', positon: [1, 1, 1] }], /Object a \(box\) has unknown key "positon"\. Use .*position/);
  refuse([{ id: 'a', type: 'vector', height: 'x' }], /unknown key "height"/);
  refuse([{ id: 'a', type: 'cylinder' }], /type "cylinder"\. Use box, sphere/);
  refuse([{ id: 'a', type: 'box', color: 'red' }], /Object a color must be #rrggbb/);
  refuse([{ id: 's', type: 'surface', height: 'x^2' }], /Object s height: .*Use pow\(a, b\)/);
  refuse([{ id: 's', type: 'surface', height: '1/(x*x+z*z)' }], /Object s height: .*\(at step 0\)/);
  refuse([{ id: 'a', type: 'box', at: ['q', 0, 0] }], /Unknown term q in q\. Use t, pi, sin/);
  refuse([], /unknown key "cam"/, { cam: {} });
  const gap = { id: 'gap', min: 0, max: 1, step: 0.1, value: 0.5 };
  refuse([{ id: 'a', type: 'box', at: ['1/gap', 0, 0] }], /Object a at: .*\(at gap = 0, step 0\)/, { sliders: [gap] });
  refuse([{ id: 'p', type: 'path', point: ['1/(i-12)', 0, 0] }], /Object p point/);
  refuse([{ id: 'a', type: 'box', at: ['1/(t-6)', 0, 0] }], /\(at step 6\)/, { timeline: { steps: 6 } });
  // A step or slider stop in the middle is checked too, not only the ends.
  refuse([{ id: 'a', type: 'box', at: ['1/(t-5)', 0, 0] }], /\(at step 5\)/, { timeline: { steps: 10 } });
  refuse([{ id: 'a', type: 'box', at: ['1/(gap-0.2)', 0, 0] }], /Object a at/, { sliders: [gap] });
  refuse([{ id: 'p', type: 'path', count: 4, point: ['i', '1/(t-300)', 0] }], /Object p point/, { timeline: { steps: 600 } });
  // Undefined is how the editor clears a key.
  readScene({ objects: [{ id: 'a', type: 'box', position: undefined, drillDownPageId: undefined }] });
});

test('steps and sliders can switch objects on, color tensor cells and keep a path whole', () => {
  assert.deepEqual([2, 3, 4].map((t) => formula('t >= 3', ['t'])({ t })), [0, 1, 1]);
  assert.deepEqual([1, 3, 5].map((t) => formula('min(t > 1, t <= 4)', ['t'])({ t })), [0, 1, 0]);
  assert.equal(formula('1 + 2 < 4', [])({}), 1);
  for (const bad of ['t >', 't = 3', 't >> 3', '< 3']) assert.throws(() => formula(bad, ['t']), bad);
  const k = { id: 'k', min: 0, max: 3, step: 1, value: 1 };
  const base = [
    { id: 'w', type: 'tensor', shape: [4, 3, 2], opacity: 0.4, highlight: [{ x: 'k' }, { x: 3, y: 2, z: 1, color: '#10a69a' }] },
    { id: 'box', type: 'box', wireframe: true, visible: 't >= 2' },
    { id: 'ring', type: 'path', point: ['cos(i)', 0, 'sin(i)'], reveal: false },
    { id: 'link', type: 'vector', from: 'w', to: 'box', label: 'reads' },
  ];
  readScene({ objects: base, sliders: [k], timeline: { steps: 4 } });
  const broken = (change, message) =>
    assert.throws(
      () => readScene({ objects: base.map((o) => ({ ...o, ...change[o.id] })), sliders: [k], timeline: { steps: 4 } }),
      message
    );
  broken({ link: { to: 'nowhere' } }, /connects to nowhere/);
  broken({ link: { to: 'link' } }, /connects to link/);
  broken({ link: { to: 'w' } }, /two different objects/);
  broken({ link: { position: [1, 0, 0] } }, /remove position/);
  broken({ link: { to: undefined } }, /needs both from and to/);
  broken({ w: { opacity: 0 } }, /opacity must be a number from 0.05 to 1/);
  broken({ w: { highlight: [{ w: 1 }] } }, /highlight entry has unknown key "w"/);
  broken({ box: { visible: 'k >' } }, /Object box visible/);
  broken({ ring: { wireframe: true } }, /unknown key "wireframe"/);
});

test('a patch changes what it names and keeps the rest, including what the reader moved', () => {
  const read = sample('descent');
  // The reader drags a label and a slider after the agent read the scene.
  const moved = {
    ...read,
    sliders: [{ ...read.sliders[0], value: 0.3 }],
    objects: read.objects.map((o) => (o.id === 'start' ? { ...o, position: [1, 2, 3] } : o)),
  };
  const next = patchScene(moved, {
    update: [{ id: 'minimum', label: 'Lowest loss', color: '#10a69a', position: null }],
    add: [{ id: 'note', type: 'label', label: 'Overshoots' }],
    remove: ['updates'],
    timeline: { fps: 4 },
    camera: null,
  });
  assert.deepEqual(next.objects.map((o) => o.id), ['loss', 'start', 'minimum', 'note']);
  assert.deepEqual(next.objects[1].position, [1, 2, 3]);
  assert.equal(next.sliders[0].value, 0.3);
  assert.deepEqual(next.objects[2], { id: 'minimum', type: 'label', label: 'Lowest loss', color: '#10a69a' });
  assert.deepEqual(next.timeline, { steps: 9, initial: 9, fps: 4 });
  assert.equal(next.camera, undefined);
  assert.equal(patchScene(moved, { sliders: { rate: 0.5 } }).sliders[0].value, 0.5);
  assert.equal('grid' in patchScene(moved, { grid: null }), false);
  // A slider may be named like something every object already has.
  const odd = { objects: [], sliders: [{ ...read.sliders[0], id: 'toString' }, read.sliders[0]] };
  assert.equal(patchScene(odd, { sliders: { rate: 0.5 } }).sliders[0].value, 0.85);
  assert.equal(moved.objects.length, 4);
  for (const [patch, message] of [
    [{ update: [{ id: 'missing', label: 'x' }] }, /update names "missing"\. This scene has loss, updates/],
    [{ remove: ['missing'] }, /remove names "missing"/],
    [{ add: [{ id: 'loss', type: 'box' }] }, /add repeats the id "loss"\. Use update/],
    [{ sliders: { speed: 1 } }, /sliders names speed\. This scene has rate/],
    [{ sliders: { rate: 9 } }, /Slider rate/],
    [{ update: [{ id: 'loss', colour: '#000000' }] }, /unknown key "colour"/],
    [{ objects: [] }, /The patch has unknown key "objects"/],
    [undefined, /The patch must be an object/],
  ])
    assert.throws(() => patchScene(moved, patch), message);
});
