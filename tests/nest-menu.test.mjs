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
    configFile: false, cacheDir: 'node_modules/.vite-nest-test',
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  t.after(() => server.close());
  await server.listen();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.setDefaultTimeout(10000);
  return { page, url: server.resolvedUrls.local[0] };
}

test('Nest links a diagram node to a sketch and a fresh sketch shape to a 3D scene', {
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
    title: 'Source', markdown: '```mermaid\nflowchart LR\nA[Storage] --> B\n```', reveal: true,
  }));
  const choose = async label => {
    await page.getByRole('button', { name: 'Nest', exact: true }).click();
    await page.locator('.nest-options').getByText(label, { exact: true }).click();
  };
  const block = id => page.evaluate(id => window.diaflex.getPage(id).blocks[0], id);
  await page.getByRole('button', { name: 'Edit', exact: true }).last().click();
  await page.locator('[data-node-id="A"]').click();
  await choose('Sketch');
  const sketchId = (await block(pageId)).mermaid.match(/% @drill A (pg-\w+)/)[1];
  const canvas = page.locator('.excalidraw canvas.interactive');
  await canvas.waitFor();
  const { x, y, width, height } = await canvas.boundingBox();
  await page.locator('label:has([data-testid=toolbar-rectangle])').click();
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 + 120, y + height / 2 + 80, { steps: 4 });
  await page.mouse.up();
  await choose('3D scene');
  await page.locator('.scene-stage canvas').waitFor();
  const sketch = await block(sketchId);
  assert.equal(sketch.type, 'sketch');
  const [shape] = sketch.compact.elements;
  assert.equal(shape.type, 'rectangle');
  assert.match(shape.link, /^diaflex:\/\/pg-/);
  const sceneId = shape.link.slice('diaflex://'.length);
  assert.equal((await block(sceneId)).type, 'scene');
  await page.waitForFunction(({ sketchId, sceneId }) => {
    const { pages } = JSON.parse(localStorage.getItem('diaflex.workspace.v3'));
    return pages[sceneId]?.parentId === sketchId &&
      pages[sketchId].blocks[0].sketch.elements[0]?.link === 'diaflex://' + sceneId;
  }, { sketchId, sceneId });
  await page.reload();
  await page.waitForFunction(() => window.diaflex);
  assert.equal((await block(sketchId)).compact.elements[0].link, shape.link);
  assert.deepEqual(errors, []);
});
