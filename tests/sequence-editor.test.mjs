import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';

// Run with Playwright and its Chromium browser installed, or point NODE_PATH at their node_modules.
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); }
catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }

async function openBrowser(t) {
  // No bridge plugin, so the browser uses only its private localStorage.
  const server = await createServer({
    configFile: false, cacheDir: 'node_modules/.vite-seq-test',
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  t.after(() => server.close());
  await server.listen();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  context.setDefaultTimeout(10000);
  context.setDefaultNavigationTimeout(30000);
  const page = await context.newPage();
  return { page, url: server.resolvedUrls.local[0] };
}

test('sequence controls edit message order, number and participant roles', {
  skip: !chromium && 'requires Playwright',
}, async (t) => {
  const { page, url } = await openBrowser(t);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    if (localStorage.getItem('diaflex.workspace.v3')) return;
    localStorage.setItem('diaflex.workspace.v3', JSON.stringify({
      pages: { root: { id: 'root', title: 'root', parentId: null, order: 0, updatedAt: 1, blocks: [] } },
      panes: [{ id: 'a', pageId: 'root' }], shelf: [], layoutMode: 'single',
    }));
  });
  await page.goto(url);
  await page.waitForFunction(() => window.diaflex);
  const { pageId } = await page.evaluate(() => window.diaflex.createPage({
    title: 'Source', markdown: '```mermaid\nflowchart LR\n\n```', reveal: true,
  }));
  const click = name => page.getByRole('button', { name, exact: true }).last().click();
  const source = () => page.evaluate(id => window.diaflex.getPage(id).blocks[0].mermaid, pageId);
  await click('Edit');
  await page.locator('.diagram-card').getByText('Add', { exact: true }).click();
  await page.getByText('Sequence diagram', { exact: true }).click();
  await page.locator('[data-edge-id]').first().locator('path').first().click({ force: true });
  await click('Later');
  const code = await source();
  assert.match(code, /sequenceDiagram/);
  assert.ok(code.indexOf('Response') < code.indexOf('Request'));
  await page.locator('.diagram-card').getByText('Layout', { exact: true }).click();
  await page.getByText('Number messages', { exact: true }).click();
  assert.doesNotMatch(await source(), /autonumber/);
  await page.locator('[data-node-id="S"]').click();
  await page.locator('.shape-chip[title^="Actor"]').click();
  assert.match(await source(), /actor S as Service/);
  const flow = await page.evaluate(() => window.diaflex.createPage({
    title: 'Lane test', markdown: '```mermaid\nflowchart LR\nA[Staff] --> B[Service]\n```', reveal: true,
  }));
  await page.locator('[data-node-id="A"]').click();
  await page.locator('.diagram-card').getByText('Add', { exact: true }).click();
  await page.getByText('Swimlane', { exact: true }).click();
  const lane = await page.evaluate(id => window.diaflex.getPage(id).blocks[0].mermaid, flow.pageId);
  assert.match(lane, /%% @lane sg_/);
  assert.deepEqual(errors, []);
});

test('older workspaces keep the example team legend out of unrelated diagrams', {
  skip: !chromium && 'requires Playwright',
}, async t => {
  const { page, url } = await openBrowser(t);
  const teams = { blue: 'Orders team', teal: 'Platform team', orange: 'Data team', purple: 'Third-party' };
  await page.addInitScript(colorKey => {
    if (localStorage.getItem('diaflex.workspace.v3')) return;
    localStorage.setItem('diaflex.workspace.v3', JSON.stringify({
      pages: {
        root: { id: 'root', title: 'Queue', parentId: null, order: 0, updatedAt: 1, blocks: [] },
        'pg-order': {
          id: 'pg-order', title: 'My edited example', parentId: null, order: 1, updatedAt: 2,
          blocks: [{ type: 'diagram', id: 'blk-order-diag', diagram: {
            direction: 'LR', nodes: [], edges: [], subgraphs: [], legend: { teal: 'My team' },
          } }],
        },
      },
      panes: [{ id: 'a', pageId: 'root' }], layoutMode: 'single', colorKey,
    }));
  }, teams);
  await page.goto(url);
  await page.waitForFunction(() => window.diaflex);
  const mermaid = [
    'sequenceDiagram', 'participant A as Worker 1', 'participant Q as Queue', 'participant B as Worker 2',
    'A->>Q: Request', 'Q-->>B: Retry', '%% @participantColor A orange', '%% @participantColor Q blue',
    '%% @participantColor B teal',
  ].join('\n');
  const write = args => page.evaluate(args => window.diaflex.upsertDiagram('root', args), args);
  const source = () => page.evaluate(() => window.diaflex.getPage('root').blocks[0].mermaid);
  const { blockId } = await write({ mermaid });
  const card = page.locator('[data-block-id="' + blockId + '"] .diagram-card');
  await card.locator('[data-node-id="Q"]').waitFor();
  assert.doesNotMatch(await source(), /@legend/);
  assert.equal(await card.locator('.canvas-legend-row').count(), 0);
  await write({ blockId, mermaid: mermaid + '\n%% @legend blue Coordinator' });
  await card.getByText('Coordinator', { exact: true }).waitFor();
  assert.match(await source(), /@legend blue Coordinator/);
  assert.doesNotMatch(await source(), /Data team|Platform team/);
  const sample = await page.evaluate(() => window.diaflex.getPage('pg-order').blocks[0].mermaid);
  assert.match(sample, /@legend blue Orders team/);
  assert.match(sample, /@legend teal My team/);

  // A modified old key and a preset entered deliberately after migration both survive.
  const storageKey = 'diaflex.workspace.v3';
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k)).pages.root.blocks[0]?.diagram.legend?.blue === 'Coordinator', storageKey);
  const saved = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), storageKey);
  assert.deepEqual(saved.colorKey, {});
  for (const state of [
    { ...saved, colorKeyVersion: undefined, colorKey: { ...teams, teal: 'Retry' } },
    { ...saved, colorKey: teams },
  ]) {
    await page.evaluate(([k, state]) => localStorage.setItem(k, JSON.stringify(state)), [storageKey, state]);
    await page.reload();
    await page.waitForFunction(() => window.diaflex);
    const code = await source();
    assert.match(code, /@legend blue Coordinator/);
    assert.match(code, /@legend orange Data team/);
    assert.ok(code.includes('@legend teal ' + state.colorKey.teal));
  }
});
