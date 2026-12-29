import test from 'node:test';
import assert from 'node:assert/strict';
import { canvasView, findCanvasTab, listCanvasTabs, mapDiagrams, tabAfterDelete, withTabData } from '../src/utils/sketchTabs.ts';
import { planPaneDrop } from '../src/utils/paneDrop.ts';

const diagram = { direction: 'LR', nodes: [], edges: [], subgraphs: [] };
const sketch = { elements: [{ id: 'dot' }] };
const canvas = {
  id: 'block', type: 'diagram', title: 'Overview', diagram,
  tabs: [{ id: 'a', title: 'Detail', sketch }, { id: 'b', title: 'Flow', diagram }],
};

test('mixed tabs keep the same block identity and edits stay local', () => {
  const view = canvasView(canvas, 'a');
  assert.equal(view.type, 'sketch');
  assert.equal(view.id, canvas.id);
  assert.equal(findCanvasTab(canvas, ' detail ').id, 'a');
  const edited = withTabData(canvas, 'b', { diagram: { ...diagram, direction: 'TD' } });
  assert.equal(canvasView(edited, 'b').diagram.direction, 'TD');
  assert.equal(edited.diagram, diagram);
  assert.equal(edited.tabs[0], canvas.tabs[0]);
  assert.equal(withTabData(edited, 'main', { sketch }), edited);
  assert.equal(withTabData(edited, 'removed', { diagram }), edited);
  assert.equal(canvasView(edited, 'removed').activeTab.id, 'main');
});

test('legacy sketch tabs need no migration and diagram transforms skip drawings', () => {
  const legacy = { id: 'x', title: 'Example', type: 'sketch', sketch, tabs: [canvas.tabs[0]] };
  assert.deepEqual(listCanvasTabs(legacy).map((t) => t.id), ['main', 'a']);
  const mixed = { ...legacy, tabs: canvas.tabs };
  const transformed = mapDiagrams(mixed, (d) => ({ ...d, direction: 'RL' }));
  assert.equal(transformed.sketch, sketch);
  assert.equal(canvasView(transformed, 'b').diagram.direction, 'RL');
});

test('deleting a tab leaves the reader on the tab they have open', () => {
  assert.equal(tabAfterDelete(canvas, 'a', 'b'), 'b');
  assert.equal(tabAfterDelete(canvas, 'main', 'b'), 'b');
  assert.equal(tabAfterDelete(canvas, 'main', 'a'), 'main'); // a moves up and is main now
  assert.equal(tabAfterDelete(canvas, 'main'), 'main');
  assert.equal(tabAfterDelete(canvas, 'a', 'a'), 'b');
  assert.equal(tabAfterDelete(canvas, 'b', 'b'), 'a');
  assert.equal(tabAfterDelete({ ...canvas, tabs: [canvas.tabs[0]] }, 'a', 'a'), 'main');
  assert.equal(tabAfterDelete(canvas, 'b'), 'main');
});

function layout(layoutMode, count) {
  return { layoutMode, splitColRatio: 0.5, splitRowRatio: 0.5,
    panes: Array.from({ length: count }, (_, i) => ({ pageId: String(i) })) };
}

test('drops on each edge create a pane on that side', () => {
  for (const [x, y, mode, index] of [
    [0.1, 0.5, 'cols-2', 0], [0.9, 0.5, 'cols-2', 1],
    [0.5, 0.1, 'rows-2', 0], [0.5, 0.9, 'rows-2', 1],
  ]) {
    const plan = planPaneDrop(layout('single', 1), 0, x, y);
    assert.equal(plan.mode, mode);
    assert.equal(plan.index, index);
    assert.equal(plan.order[index], -1);
  }
});

test('every split preserves all occupied slots and previews the new slot', () => {
  for (const mode of ['cols-2', 'rows-2']) {
    for (const x of [0.2, 0.8]) for (const y of [0.2, 0.8]) {
      const three = planPaneDrop(layout(mode, 2), 0, x, y);
      const four = planPaneDrop(layout(three.mode, 3), 0, x, y);
      assert.equal(four.mode, 'grid-2x2');
      for (const plan of [three, four]) {
        assert.equal(plan.order[plan.index], -1);
        assert.deepEqual([...plan.order].sort(), plan.order.map((_, i) => i - 1));
      }
    }
  }
});

test('an empty pane takes priority and a full grid cannot overwrite pages', () => {
  const grid = layout('grid-2x2', 4);
  assert.equal(planPaneDrop(grid, 1, 0.2, 0.2), null);
  grid.panes[3].pageId = null;
  assert.equal(planPaneDrop(grid, 1, 0.2, 0.2).index, 3);
  grid.panes[1].pageId = null;
  assert.equal(planPaneDrop(grid, 1, 0.2, 0.2).index, 1);
});
