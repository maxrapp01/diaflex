import test from 'node:test';
import assert from 'node:assert/strict';
import { initialVisits, recordViews, unopenedIds } from '../src/store/pageVisits.ts';

const hour = 3600000;
const now = Date.now();
const page = (id, createdAt = now) => ({ id, createdAt });
const pages = {
  legacy: page('legacy', now - 48 * hour),
  recent: page('recent'),
  visited: page('visited'),
  lesson: page('lesson', now - hour),
};

test('first run surfaces recent additions and respects both sources of prior visits', () => {
  const visits = initialVisits([{ history: ['visited'] }], ['recent'], now);
  assert.deepEqual([...unopenedIds(visits, pages)], ['lesson']);
});

test('unopened pages survive reload and edits until viewed, including in a split pane', () => {
  const visits = initialVisits([], [], now);
  const added = { ...pages, later: page('later', now + 24 * hour) };
  const restored = JSON.parse(JSON.stringify(visits));
  assert(unopenedIds(restored, added).has('lesson'));
  assert(unopenedIds(restored, added).has('later'));
  const viewed = recordViews(restored, [{ pageId: 'lesson' }, { pageId: null }, { pageId: 'later' }]);
  assert.equal(recordViews(viewed, [{ pageId: 'later' }]), viewed);
  assert.deepEqual([...unopenedIds(viewed, { ...added, later: { ...added.later, title: 'Edited' } })], ['recent', 'visited']);
  assert.equal(unopenedIds(viewed, {}).size, 0);
});
