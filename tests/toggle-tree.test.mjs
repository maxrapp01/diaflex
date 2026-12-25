import test from 'node:test';
import assert from 'node:assert/strict';
import {
  asColumnChildren, deleteBlockById, editBlockList, findBlockById, flattenLeafBlocks,
  isColumnChild, mapLeafBlocks, reindexClonedBlocks, replaceLeafBlock,
} from '../src/utils/pageBlocks.ts';

const text = id => ({ id, type: 'markdown', content: id });
const toggle = (id, blocks) => ({ id, type: 'toggle', title: id, blocks });
const columns = (id, left, right) => ({ id, type: 'columns', columns: [left, right] });
const graph = { id: 'graph', type: 'diagram', title: 'Flow', diagram: { nodes: [] } };
const inner = columns('inner', [text('x')], [graph]);
const popup = toggle('popup', [text('intro'), inner]);
const outer = columns('outer', [text('before'), popup], [text('after')]);
const page = [text('start'), toggle('details', [outer]), text('end')];
const ids = blocks => flattenLeafBlocks(blocks).map(b => b.id);
const order = ['start', 'before', 'intro', 'x', 'graph', 'after', 'end'];

test('closed nested toggles keep their leaves discoverable and distinguish direct column children', () => {
  assert.deepEqual(ids(page), order);
  assert.equal(findBlockById(page, 'popup'), popup);
  assert.equal(findBlockById(page, 'graph'), graph);
  assert.equal(findBlockById(page, 'absent'), undefined);
  assert.equal(isColumnChild(page, 'popup'), true);
  assert.equal(isColumnChild(page, 'intro'), false);
  assert.equal(isColumnChild(page, 'inner'), false);
  assert.equal(isColumnChild(page, 'graph'), true);
});

test('only modified branches change identity when editing an enclosed canvas', () => {
  assert.equal(mapLeafBlocks(page, x => x), page);
  assert.equal(deleteBlockById(page, 'absent'), page);
  const edited = mapLeafBlocks(page, b => b === graph ? { ...graph, title: 'New' } : b);
  assert.equal(findBlockById(edited, 'graph').title, 'New');
  assert.equal(findBlockById(page, 'graph').title, 'Flow');
  assert.equal(findBlockById(edited, 'inner').columns[0], inner.columns[0]);
  assert.equal(findBlockById(edited, 'outer').columns[1], outer.columns[1]);
  assert.notEqual(findBlockById(edited, 'popup'), popup);
  assert.equal(edited[0], page[0]);
});

test('nested add, move, unwrap and delete preserve sibling content and layout', () => {
  const added = replaceLeafBlock(page, 'graph', [graph, toggle('more', [text('answer')])]);
  const moved = editBlockList(added, 'more', (siblings, i, inColumn) => {
    assert.equal(inColumn, true);
    assert.equal(i, 1);
    return siblings.toReversed();
  });
  assert.deepEqual(ids(moved), ['start', 'before', 'intro', 'x', 'answer', 'graph', 'after', 'end']);
  const unwrapped = replaceLeafBlock(moved, 'popup', findBlockById(moved, 'popup').blocks);
  assert.deepEqual(ids(unwrapped), ids(moved));
  assert.equal(findBlockById(unwrapped, 'more').title, 'more');
  assert.equal(findBlockById(unwrapped, 'inner'), undefined);
  assert.deepEqual(asColumnChildren([outer]), [outer.columns[0][0], popup, outer.columns[1][0]]);
  assert.deepEqual(ids(deleteBlockById(added, 'popup')), ['start', 'before', 'after', 'end']);
  assert.deepEqual(ids(page), order);
});

test('duplicating a page reindexes every container and every leaf exactly once', () => {
  const copy = reindexClonedBlocks(structuredClone(page), 'clone');
  const walk = blocks => blocks.flatMap(b => [
    b.id,
    ...walk(b.type === 'toggle' ? b.blocks : b.type === 'columns' ? b.columns.flat() : []),
  ]);
  assert.deepEqual(walk(copy), walk(page).map((_, i) => 'blk-clone-' + i));
  assert.equal(copy[1].blocks[0].columns[0][1].title, 'popup');
  assert.deepEqual(ids(page), order);
});
