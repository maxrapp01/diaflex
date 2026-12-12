import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY, expireTrash, restoreBranch, shelve } from '../src/store/pageShelf.ts';
import { linkChoices } from '../src/utils/pageLinks.ts';

import { copyItem, searchLibrary } from '../src/store/library.ts';
import { inlineSketches, inlineToken } from '../src/utils/inlineSketches.ts';

const pages = Object.fromEntries([
  ['a', null, 'Root'], ['b', 'a', 'Notes'], ['c', 'b', 'Item'], ['d', 'a', 'Sibling'],
  ['e', null, 'Elsewhere'], ['f', 'e', 'Notes'], ['g', 'f', 'Recent'],
].map(([id, parentId, title], order) => [id, { id, parentId, title, order, blocks: [] }]));
const state = { pages, pinnedPageIds: ['a'], panes: [{pageId:'c'}, {pageId:'e'}] };

test('Archive preserves a whole pinned tree and clears only its panes', () => {
  const archived = shelve(state, 'a', false, 1);
  assert.deepEqual(Object.keys(archived.pages), ['e', 'f', 'g']);
  assert.deepEqual(archived.panes.map(p => p.pageId), [null,'e']);
  assert.equal(expireTrash(archived, 1000 * DAY), archived);
  const restored = restoreBranch(archived, 'a');
  assert.deepEqual(restored.pages, pages);
  assert.deepEqual(restored.pinnedPageIds, ['a']);
});

test('Trash recovers in place until the 30 day cutoff and never purges Archive', () => {
  const trashed = shelve(shelve(state, 'b', false), 'a', true, 0);
  assert.equal(restoreBranch(trashed,'b'), trashed);
  assert.deepEqual(restoreBranch(restoreBranch(trashed,'a',30*DAY-1),'b').pages, pages);
  assert.equal(restoreBranch(trashed,'a',30*DAY), trashed);
  const expired = expireTrash(trashed,30*DAY);
  assert.deepEqual(expired.shelf.map(b => b.id), ['b']);
  const recovered = restoreBranch(expired,'b');
  assert.equal(recovered.pages.b.parentId, null);
  assert.equal(recovered.pages.c.parentId, 'b');
});

test('picker prioritizes relatives, then recents and distinguishes duplicate titles by path', () => {
  assert.deepEqual(linkChoices(pages,'b',['g','a'],'').slice(0,4).map(i=>i.page.id), ['a','c','d','g']);
  assert.deepEqual(linkChoices(pages,'d',[],'notes').map(i=>i.page.id), ['b','c','f','g']);
  assert.equal(linkChoices(pages,'b',[],'ELSE notes')[0].page.id, 'f');
});

test('copies keep geometry, group and internal bindings without sharing IDs or mutable data', () => {
  const shape = { x: 10, y: 20, groupIds: ['group'], index: 'a1' };
  const item = { id: 'item', name: 'GPU', elements: [
    { ...shape, id: 'box', type: 'rectangle', boundElements: [{id:'label',type:'text'}] },
    { ...shape, id: 'label', type: 'text', text: 'Compute', containerId:'box' },
    { ...shape, id: 'wire', type: 'arrow', startBinding:{elementId:'box'}, endBinding:{elementId:'outside'} },
  ] };
  assert.equal(searchLibrary([item], 'gpu COMPUTE')[0].id, 'item');
  const before = structuredClone(item);
  const [box,label,arrow] = copyItem(item, 20, -40);
  assert.deepEqual([box.x,box.y],[30,-20]);
  assert.equal(box.index,undefined);
  assert.equal(box.boundElements[0].id,label.id);
  assert.equal(label.containerId,box.id);
  assert.equal(arrow.startBinding.elementId,box.id);
  assert.equal(arrow.endBinding,null);
  assert.equal(box.groupIds[0],arrow.groupIds[0]);
  assert.notEqual(box.groupIds[0],'group');
  assert.notEqual(box.id,copyItem(item, 0, 0)[0].id);
  box.boundElements[0].id = 'changed';
  assert.deepEqual(item,before);
});

test('inline tokens keep backticks and edit one occurrence without touching fenced examples', () => {
  const scene = [{type:'text',text:'a`b'}];
  const token = inlineToken(scene);
  const md = '```md\n'+token+'\n```\n'+token+' and '+token;
  const items = inlineSketches(md);
  assert.equal(items.length,2);
  assert.equal(items[1].start, md.lastIndexOf(token));
  assert.deepEqual(JSON.parse(items[0].json),scene);
});

test('drill links survive recovery and are released only at expiry', () => {
  const block = { type: 'diagram', diagram: { nodes: [{ drillDownPageId: 'b' }], subgraphs: [] },
    tabs: [{ id:'detail', sketch:{ elements: [{ link:'diaflex://c' }] } }] };
  const root = { ...pages.a, blocks: [block] };
  const deleted = shelve({ ...state, pages: { ...pages, a:root } }, 'b', true, 0);
  assert.equal(restoreBranch(deleted, 'b', DAY).pages.a.blocks[0], block);
  const expired = expireTrash(deleted,30*DAY).pages.a.blocks[0];
  assert.equal(expired.diagram.nodes[0].drillDownPageId, undefined);
  assert.equal(expired.tabs[0].sketch.elements[0].link, null);
});
