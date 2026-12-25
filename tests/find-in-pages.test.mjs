import test from 'node:test';
import assert from 'node:assert/strict';
import { findInPages, fitOutline } from '../src/utils/findInPages.ts';

const node = (id, label, drillDownPageId) => ({ id, label, drillDownPageId });
const diagram = (id, nodes, edges) => ({ id, type: 'diagram', title: id, diagram: { nodes, edges, subgraphs: [] } });
const page = (id, title, parentId, blocks, order = 0) => ({ id, title, parentId, order, blocks, createdAt: 0, updatedAt: 0 });
const pages = Object.fromEntries([
  page('map', 'Mappings', null, [diagram('top', [node('S', 'Workload<br/>scheduler', 'sched'), node('R', 'Ray')],
    [{ id: 'e', source: 'S', target: 'R', label: 'example' }])]),
  page('sched', 'Scheduling', 'map', [diagram('inside', [node('K', 'Kueue')], [])]),
  page('lesson', 'Lists', null, [{ id: 'text', type: 'markdown', content: '# Arrays\n\nAn array of [[sched|queues]].\n\nRay starts tasks.' }]),
].map(p => [p.id, p]));

test('a term leads to its concept, relations and IDs, and whole words come first', () => {
  const { hits } = findInPages(pages, 'ray');
  assert.deepEqual(hits[0], {
    page: 'Mappings', pageId: 'map', kind: 'concept', text: 'Ray', blockId: 'top', tabId: 'main', nodeId: 'R',
    relations: ['<-example- Workload scheduler'],
  });
  assert.equal(hits[1].text, 'Ray starts tasks.');
  const [concept] = findInPages(pages, 'workload scheduler').hits;
  assert.equal(concept.opens, 'Scheduling [sched]');
  assert.deepEqual(findInPages(pages, 'array', { root: 'map' }), { hits: [], total: 0 });
  assert.equal(findInPages(pages, 'kueue').hits[0].path, 'Mappings');
  assert.deepEqual(findInPages(pages, ' - '), { hits: [], total: 0 });
});

test('the outline lists relations and drops deep pages first when it is too long', () => {
  const full = fitOutline(pages, 'map');
  assert.deepEqual(full.lines, [
    'Mappings [map]', '  # top [top/main]', '  S: Workload scheduler -example-> Ray => sched', '  R: Ray',
    '  Scheduling [sched]', '    # inside [inside/main]', '    K: Kueue',
  ]);
  assert.equal(full.hidden, undefined);
  const short = fitOutline(pages, 'map', 4);
  assert.equal(short.lines.length, 4);
  assert.match(short.hidden, /Deeper pages/);
});
