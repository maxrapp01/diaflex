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
