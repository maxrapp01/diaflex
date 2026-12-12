import test from 'node:test';
import assert from 'node:assert/strict';
import { linkCanvasPick } from '../src/notes/nest.ts';
import { canvasView, unlinkDeletedChildren, withTabData } from '../src/utils/sketchTabs.ts';
import { readOverlay, replaceOverlay } from '../src/utils/diagramOverlays.ts';
import { openConnections } from '../src/utils/drillLinks.ts';
import { answerOptions } from '../src/notes/answerOptions.ts';

const diagram = { nodes: [{ id: 'check' }], subgraphs: [{ id: 'group' }], edges: [] };
const sketch = { elements: [{ id: 'book', version: 3 }, { id: 'other', link: 'https://example.org' }] };
const canvas = { type: 'diagram', id: 'b', diagram, tabs: [{ id: 'detail', title: 'Receipt', sketch }] };

test('Nest links exactly the picked item in its original tab, with no overwrite', () => {
  const tab = canvas.tabs[0];
  const data = linkCanvasPick(tab, 'book', 'child');
  const edited = withTabData(canvas, tab.id, data);
  assert.equal(edited.diagram, diagram);
  const updated = canvasView(edited, 'detail').activeTab;
  assert.equal(updated.sketch.elements[0].link, 'diaflex://child');
  assert.equal(updated.sketch.elements[0].version, 4);
  assert.equal(linkCanvasPick(updated, 'book', 'another'), null);
  assert.equal(linkCanvasPick(updated, 'other', 'another'), null);
  assert.equal(linkCanvasPick(updated, 'removed', 'another'), null);
  const free = unlinkDeletedChildren(edited, new Set(['child'])).tabs[0];
  assert.ok(linkCanvasPick(free, 'book', 'next'));
  assert.equal(free.sketch.elements[1], sketch.elements[1]);
  for (const [id, key] of [['group', 'subgraphs'], ['check', 'nodes']]) {
    const linked = linkCanvasPick({ diagram }, id, 'child');
    assert.equal(linked.diagram[key][0].drillDownPageId, 'child');
    assert.equal(linkCanvasPick(linked, id, 'another'), null);
    assert.equal(diagram[key][0].drillDownPageId, undefined);
  }
});

test('open paths have distinct, stable pairs across pane flips, including wiki links and cycles', () => {
  const pages = { a: {}, b: {parentId:'a'}, c: {parentId:'b'}, d: {} };
  const links = new Map([['d', [{parentPageId:'a'}]], ['c', [{parentPageId:'a'}]]]);
  const ids = ['a', 'b', 'c', 'd'];
  const map = openConnections(ids, pages, links);
  assert.equal(map.c.parentPageId, 'b');
  assert.equal(map.d.parentPageId, 'a');
  assert.equal(new Set(Object.values(map).map(l => l.color)).size, 3);
  assert.deepEqual(openConnections(ids.reverse(), pages, links), map);
  assert.deepEqual(openConnections(['d', 'd', null], pages, links), {});
  links.set('a', [{parentPageId:'d'}]);
  assert.equal(Object.keys(openConnections(ids, pages, links)).length, 4);
});

test('drawing iteration changes one anchor and never rewrites the graph', () => {
  const first = readOverlay({anchor:'check', elements:[{type:'ellipse'}]});
  const next = readOverlay({anchor:'group', elements:[{type:'text', text:'second'}]});
  const both = replaceOverlay(replaceOverlay(diagram, first), next);
  const edited = replaceOverlay(both, {...first, elements:[{type:'line'}]});
  assert.equal(edited.nodes, diagram.nodes);
  assert.deepEqual(edited.overlays.map(o => o.elements[0].type), ['text','line']);
  assert.deepEqual(replaceOverlay(edited, {anchor:'check', elements:[]}).overlays, [next]);
  assert.throws(() => replaceOverlay(diagram, {...first, anchor:'gone'}));
  assert.throws(() => readOverlay({anchor:'check', elements:[{type:'image'}]}));
  assert.throws(() => readOverlay({anchor:'check', elements:[null]}));
});

test('Explain beside is offered only for top-level pictures', () => {
  const has = (blockType, inColumn) => answerOptions({ blockId: 'a', blockType, inColumn }, 'write')
    .some(o => o.variant === 'beside');
  assert.equal(has('diagram', false), true);
  assert.equal(has('sketch', false), true);
  assert.equal(has('diagram', true), false);
  assert.equal(has('markdown', false), false);
});
