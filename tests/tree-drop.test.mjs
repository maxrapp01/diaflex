import test from 'node:test';
import assert from 'node:assert/strict';
import { moveInTree, rowDrop } from '../src/utils/treeDrop.ts';

const state = {
  pages: Object.fromEntries([
    ['p', null], ['q', null], ['a', null], ['b', null], ['c', 'p'], ['d', 'p'], ['e', 'c'],
  ].map(([id, parentId], order) => [id, { id, parentId, order }])),
  pinnedPageIds: ['p', 'q'],
  expandedPageIds: {},
  panes: [{ pageId: 'e' }],
};
const children = (s, parent = null) => Object.values(s.pages)
  .filter(p => p.parentId === parent && !s.pinnedPageIds.includes(p.id))
  .sort((a, b) => a.order - b.order).map(p => p.id);

test('sidebar rows insert at the edges and nest in the middle', () => {
  assert.deepEqual(rowDrop('a', 0.1), { id: 'a', position: 'before' });
  assert.deepEqual(rowDrop('a', 0.5), { id: 'a', position: 'inside' });
  assert.deepEqual(rowDrop('a', 0.9), { id: 'a', position: 'after' });
});

test('crossing root lists updates pin status, preserves descendants and leaves panes alone', () => {
  const pinned = moveInTree(state, 'a', rowDrop('q', 0.1));
  assert.deepEqual(pinned.pinnedPageIds, ['p', 'a', 'q']);
  assert.deepEqual(children(pinned), ['b']);
  const reordered = moveInTree(pinned, 'p', rowDrop('q', 0.9));
  assert.deepEqual(reordered.pinnedPageIds, ['a', 'q', 'p']);
  const moved = moveInTree(reordered, 'p', rowDrop('b', 0.1));
  assert.deepEqual(moved.pinnedPageIds, ['a', 'q']);
  assert.deepEqual(children(moved), ['p', 'b']);
  assert.deepEqual(children(moved, 'p'), ['c', 'd']);
  assert.equal(moved.panes, state.panes);
  assert.deepEqual(state.pinnedPageIds, ['p', 'q']);
});

test('nesting a pin under another pin unpins it and allows reordering among children', () => {
  const nested = moveInTree(state, 'q', rowDrop('p', 0.5));
  assert.deepEqual(nested.pinnedPageIds, ['p']);
  assert.equal(nested.expandedPageIds.p, true);
  assert.deepEqual(children(nested, 'p'), ['c', 'd', 'q']);
  const moved = moveInTree(nested, 'q', rowDrop('d', 0.1));
  assert.deepEqual(children(moved, 'p'), ['c', 'q', 'd']);
  assert.equal(moveInTree(moved, 'q', rowDrop('c', 0.9)), moved);
});

test('section headers promote children to roots, even when the target list is empty', () => {
  const pinned = moveInTree({ ...state, pinnedPageIds: [] }, 'c', { section: 'pinned' });
  assert.deepEqual(pinned.pinnedPageIds, ['c']);
  assert.equal(pinned.pages.c.parentId, null);
  const moved = moveInTree(pinned, 'c', { section: 'pages' });
  assert.deepEqual(moved.pinnedPageIds, []);
  assert.deepEqual(children(moved), ['p', 'q', 'a', 'b', 'c']);
  assert.equal(moved.pages.e.parentId, 'c');
});

test('stale targets, self drops and attempts to move into descendants do nothing', () => {
  for (const id of ['p', 'e', 'missing']) {
    for (const y of [0.1, 0.5, 0.9]) assert.equal(moveInTree(state, 'p', rowDrop(id, y)), state);
  }
  assert.equal(moveInTree(state, 'missing', { section: 'pages' }), state);
});
