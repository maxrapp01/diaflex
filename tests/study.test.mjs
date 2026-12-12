import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY, expireTrash, restoreBranch, shelve } from '../src/store/pageShelf.ts';
import { linkChoices } from '../src/utils/pageLinks.ts';

const pages = Object.fromEntries([
  ['a', null, 'Root'], ['b', 'a', 'Notes'], ['c', 'b', 'Item'], ['d', 'a', 'Sibling'],
  ['e', null, 'Elsewhere'], ['f', 'e', 'Notes'], ['g', 'f', 'Recent'],
].map(([id, parentId, title], order) => [id, { id, parentId, title, order }]));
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
