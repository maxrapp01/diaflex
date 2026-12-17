import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { layoutGraph, mappingGraph } from '../src/mappings/graph.ts';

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
