import test from 'node:test';
import assert from 'node:assert/strict';
import { linkHighlight } from '../src/notes/nest.ts';
import { flipPanes } from '../src/utils/paneFlip.ts';

test('nest keeps emphasis and links the selected occurrence', () => {
  const link = (markdown, offset) => linkHighlight(markdown, { text: 'data', offset }, 'pg-child');
  assert.equal(link('Our **data**.'), 'Our **[[pg-child|data]]**.');
  assert.equal(link('data and data', 9), 'data and [[pg-child|data]]');
  assert.equal(link('data and data'), null);
  assert.equal(link('moved data', 0), 'moved [[pg-child|data]]');
});

test('nest falls back to a separate link when inline replacement is unsafe', () => {
  for (const markdown of ['gone', '[[data]]', '[data](url)', '`data`', 'https://data.test', '| data |']) {
    assert.equal(linkHighlight(markdown, { text: 'data' }, 'pg-child'), null);
  }
});

test('flips mirror the grid, preserving focus, pane identities and sizes', () => {
  for (const [layoutMode, axis, mirrored, order] of [
    ['cols-2', 'horizontal', 'cols-2', '10'],
    ['rows-2', 'vertical', 'rows-2', '10'],
    ['left-1-right-2', 'horizontal', 'left-2-right-1', '120'],
    ['left-1-right-2', 'vertical', 'left-1-right-2', '021'],
    ['left-2-right-1', 'vertical', 'left-2-right-1', '102'],
    ['top-1-bottom-2', 'vertical', 'top-2-bottom-1', '120'],
    ['top-1-bottom-2', 'horizontal', 'top-1-bottom-2', '021'],
    ['top-2-bottom-1', 'horizontal', 'top-2-bottom-1', '102'],
    ['grid-2x2', 'vertical', 'grid-2x2', '2301'],
    ['grid-2x2', 'horizontal', 'grid-2x2', '1032'],
  ]) {
    const panes = Array.from(order, (_, id) => ({ id, history: [id] }));
    const state = { layoutMode, panes, activePaneId: 1, splitColRatio: 0.375, splitRowRatio: 0.25 };
    const flipped = flipPanes(state, axis);
    assert.equal(flipped.layoutMode, mirrored);
    assert.equal(flipped.activePaneId, 1);
    assert.equal(flipped.splitColRatio, axis === 'horizontal' ? 0.625 : 0.375);
    assert.equal(flipped.splitRowRatio, axis === 'vertical' ? 0.75 : 0.25);
    flipped.panes.forEach((pane, i) => assert.equal(pane, panes[order[i]]));
    assert.deepEqual(flipPanes(flipped, axis), state);
    if (panes.length === 2) assert.equal(flipPanes(state, axis === 'horizontal' ? 'vertical' : 'horizontal'), state);
  }
});
