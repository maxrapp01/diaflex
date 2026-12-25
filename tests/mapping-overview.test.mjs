import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { firstSentence, layoutGraph, mappingGraph } from '../src/mappings/graph.ts';

const page = (id, title, parentId, blocks = []) => ({ id, title, parentId, order: 0, updatedAt: 1, blocks });
const node = (id, label, drillDownPageId) => ({ id, label, drillDownPageId });
const data = (nodes, edges = [], subgraphs = []) => ({ nodes, edges, subgraphs });
const diagram = (id, diagram) => ({ id, diagram, type: 'diagram', title: id });

test('Overview follows local nesting, mixed tabs and groups, with external links as destinations', () => {
  const pages = {
    root: page('root', 'Mappings', null, [diagram('top', data([
      node('A','Data','data'), node('B','Store','external'),
    ], [{ source: 'A', target: 'B', label: 'example', kind: 'solid' }]))]),
    data: page('data', 'Data', 'root', [{ type: 'columns', columns: [[{
      type: 'sketch', id: 'sk', sketch: { elements: [] }, tabs: [{
        id: 't', title: 'Examples', diagram: data([
          node('A','Data'), { ...node('B','Store'), subgraphId: 'G' },
        ], [{ source: 'A', target: 'B', kind: 'bidirectional' }], [
          { id: 'G', title: 'Network', drillDownPageId: 'leaf' },
        ]),
      }],
    }], []] }]),
    leaf: page('leaf', 'Network', 'data'),
    orphan: page('orphan', 'Nested', 'data', [diagram('cycle', data([
      node('A','Loop','data'), node('B','Lost','deleted'),
    ]))]),
    external: page('external','Lesson',null,[diagram('outside',data([node('A','Unrelated')]))]),
  };
  const snapshot = structuredClone(pages);
  const graph = layoutGraph(mappingGraph(pages, 'root'));
  assert.equal(graph.diagrams, 3);
  assert.equal(graph.pages, 4);
  assert.equal(graph.nodes.filter(n => n.label === 'Store').length, 2);
  assert.equal(graph.nodes.some(n => n.label === 'Unrelated'), false);
  assert.equal(graph.nodes.find(n => n.label === 'Lost').pageId, undefined);
  assert.equal(graph.nodes.find(n => n.group).pageId, 'leaf');
  assert.equal(graph.nodes.find(n => n.group).sources[0].tabId, 't');
  assert.ok(graph.links.some(l => l.kind === 'group' && l.target.label === 'Store'));
  assert.ok(graph.links.some(l => l.label === 'example' && l.target.pageId === 'external'));
  assert.ok(graph.links.some(l => l.direction === 'both'));
  assert.ok(graph.links.some(l => l.kind === 'nested' && l.target.label === 'Nested'));
  assert.deepEqual(pages, snapshot);
  assert.deepEqual(layoutGraph(mappingGraph(pages, 'root')), graph);
});

test('Concepts lead, and the unlinked parts of a worked example step back', () => {
  const pages = {
    root: page('root', 'Mappings', null, [diagram('top', data([node('S','Storage','storage')]))]),
    storage: page('storage', 'Storage', 'root', [diagram('map', data([
      node('S','Storage'), node('O','Object storage'), node('F','FastFS','fast'),
    ], [{ source: 'S', target: 'O', kind: 'solid' }, { source: 'S', target: 'F', kind: 'solid' }]))]),
    fast: page('fast', 'FastFS', 'storage', [diagram('example', data([
      node('W','Worker A'), node('D','Record store','db'),
    ], [{ source: 'W', target: 'D', kind: 'solid' }], [{ id: 'G', title: 'Rack' }]))]),
    db: page('db', 'Record store', 'fast'),
  };
  const { nodes } = layoutGraph(mappingGraph(pages, 'root'));
  assert.deepEqual(nodes.filter(n => n.detail).map(n => n.label).sort(), ['Rack', 'Worker A']);
  assert.ok(nodes.every(n => n.from === 0), 'a small map is never thinned');
});

test('A page is introduced by its first plain sentence', () => {
  const says = content => firstSentence(page('p', 'P', null, [
    diagram('d', data([])), { type: 'markdown', id: 'm', content },
  ]), { s3: page('s3', 'Amazon S3', null) });
  assert.equal(says('# Heading\n\n**Database** · KV\n\nA transactional [key-value](https://x.y) database for [[s3]] and [[q|others]]. More.'),
    'A transactional key-value database for Amazon S3 and others.');
  assert.equal(says('**Do I need one? Not for a small team. You do once teams compete.** Rest.'),
    'Do I need one? Not for a small team. You do once teams compete.');
  assert.equal(says('- only\n- a list'), undefined);
});

test('A large map reveals subjects first and keeps its places after an edit', () => {
  const pages = { root: page('root', 'Mappings', null) };
  const add = (id, parent, count) => {
    pages[id] = page(id, 'Topic ' + id, parent, [diagram('d' + id, data(
      Array.from({ length: count }, (_, i) => node('n' + i, i ? id + ' part ' + i : 'Topic ' + id)),
      Array.from({ length: count - 1 }, (_, i) => ({ source: 'n0', target: 'n' + (i + 1), kind: 'solid' })),
    ))]);
  };
  for (let i = 0; i < 40; i++) add('t' + i, i < 4 ? 'root' : 't' + i % 4, 12);
  const graph = layoutGraph(mappingGraph(pages, 'root'));
  assert.ok(graph.nodes.filter(n => n.major).length === 4 && graph.nodes.every(n => !n.major || n.from === 0));
  const early = graph.nodes.filter(n => n.from === 0).length;
  assert.ok(early < graph.nodes.length / 4, early + ' points in the first view');
  assert.ok(graph.nodes.every(n => Number.isFinite(n.x + n.y) && n.from <= .5));

  const before = new Map(graph.nodes.map(n => [n.id, [n.x, n.y]]));
  add('fresh', 't2', 6);
  delete pages.t39;
  const next = layoutGraph(mappingGraph(pages, 'root'), graph);
  const fresh = next.nodes.filter(n => !before.has(n.id));
  assert.equal(fresh.length, 6);
  for (const n of next.nodes) {
    if (before.has(n.id)) assert.deepEqual([n.x, n.y], before.get(n.id));
    else for (const o of next.nodes) assert.ok(o === n || Math.hypot(o.x - n.x, o.y - n.y) > 30, 'overlaps ' + o.label);
  }
});

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); }
catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }

test('Overview is optional and updates in place, navigates to a specific diagram tab', {
  skip: !chromium && 'requires Playwright',
}, async t => {
  const server = await createServer({
    configFile: false, cacheDir: 'node_modules/.vite-map-test',
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  t.after(() => server.close());
  await server.listen();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const p = await browser.newPage();
  p.setDefaultTimeout(6000);
  p.setDefaultNavigationTimeout(30000);
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.addInitScript(root => {
    localStorage.setItem('diaflex.workspace.v3', JSON.stringify({
      pages: { root }, panes: [{ id: 'a', pageId: 'root' }], shelf: [], layoutMode: 'single',
    }));
  }, page('root', 'Mappings', null));
  await p.goto(server.resolvedUrls.local[0]);
  await p.waitForFunction(() => window.diaflex);
  const overview = p.getByRole('dialog', { name: 'Mappings overview' });
  assert.equal(await overview.count(), 0);
  await p.locator('.overview-trigger').click();
  await overview.waitFor();
  const { pageId } = await p.evaluate(() => window.diaflex.createPage({
    title: 'New topic', parent: 'root', markdown: '```mermaid\nflowchart LR\nA[One] --> B[Two]\n```',
  }));
  await p.locator('.map-plane').getByText('One', { exact: true }).waitFor();
  const { blockId } = await p.evaluate(id => window.diaflex.upsertDiagram(id, {
    blockId: window.diaflex.getPage(id).blocks[0].id, tab: 'Alternate',
    mermaid: 'flowchart LR\nX[Leaf] -->|runs| Y[Test]',
  }), pageId);
  await p.locator('.map-plane').getByText('Leaf', { exact: true }).click();
  await p.locator('.mapping-overview aside h2').getByText('Leaf').waitFor();
  await p.getByRole('button', { name: 'Fit all' }).click();
  await p.getByLabel('Find a concept').fill('leaf');
  await p.keyboard.press('Enter');
  await p.locator('.map-link').filter({ hasText: 'runs' }).click();
  await p.locator('.mapping-overview aside h2').getByText('Test').waitFor();
  await p.locator('.map-link').filter({ hasText: 'Alternate' }).click();
  await overview.waitFor({ state: 'detached' });
  await p.locator('[data-page-id="' + pageId + '"] [data-node-id="X"]').first().waitFor();
  assert.ok(blockId);
  await p.locator('.overview-trigger').click();
  await p.evaluate(({ pageId, blockId }) => window.diaflex.upsertDiagram(pageId, {
    blockId, tab: 'Alternate', mermaid: 'flowchart LR\nX[Changed] -->|runs| Y[Test]',
  }), { pageId, blockId });
  await p.locator('.map-plane').getByText('Changed', { exact: true }).waitFor();
  assert.equal(await p.locator('.map-plane').getByText('Leaf', { exact: true }).count(), 0);
  await p.keyboard.press('Escape');
  await overview.waitFor({ state: 'detached' });
  await p.locator('[data-page-id="' + pageId + '"] [data-node-id="X"]').first().waitFor();
  assert.deepEqual(errors, []);
});

test('A big map with busy hubs stays compact, and each hub is named before its neighbors', () => {
  const node = (id, label, drillDownPageId) => ({ id, label, drillDownPageId, x: 0, y: 0, width: 1, height: 1 });
  const page = (id, title, parentId, nodes) => ({ id, title, parentId, order: 0, blocks: [{
    id: 'b-' + id, type: 'diagram', title, diagram: { nodes: [node('hub', title), ...nodes], subgraphs: [],
      edges: nodes.map(n => ({ id: 'e-' + n.id, source: 'hub', target: n.id, kind: 'solid' })) },
  }] });
  const topics = Array.from({ length: 12 }, (_, i) => 'topic' + i);
  const pages = { root: page('root', 'Mappings', null, topics.map((t, i) => node('n' + i, t, t))) };
  for (const t of topics) pages[t] = page(t, t, 'root', Array.from({ length: 60 }, (_, i) => node('n' + i, t + ' part ' + i)));
  const { nodes } = layoutGraph(mappingGraph(pages, 'root'));
  assert.ok(nodes.length > 700);
  for (const p of nodes) assert.ok(Math.hypot(p.x, p.y) < 20_000, p.label + ' at ' + p.x);
  for (const t of topics) {
    const hub = nodes.find(p => p.label === t);
    assert.equal(hub.weight, 60);
    const beside = nodes.filter(p => p.label.startsWith(t + ' part') && Math.hypot(p.x - hub.x, p.y - hub.y) < 44);
    for (const p of beside) assert.ok(hub.from <= p.from, t);
  }
});
