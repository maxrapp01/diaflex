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
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  context.setDefaultTimeout(10000);
  context.setDefaultNavigationTimeout(30000);
  const page = await context.newPage();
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

test('canvas tab survives reload, explicit links override it and browser tabs stay independent', {
  skip: !chromium && 'requires Playwright',
}, async (t) => {
  const { page, url } = await openBrowser(t);
  await page.addInitScript(() => {
    const diagram = { direction: 'LR', nodes: [], edges: [], subgraphs: [] };
    const blocks = [{ id: 'canvas', type: 'diagram', title: 'Design', diagram,
      tabs: [{ id: 'brain', title: 'Brainstorm', diagram }] }];
    localStorage.setItem('diaflex.workspace.v3', JSON.stringify({
      pages: { root: { id: 'root', title: 'root', parentId: null, order: 0, updatedAt: 1, blocks } },
      panes: [{ id: 'a', pageId: 'root' }], shelf: [], layoutMode: 'single',
    }));
  });
  const selected = p => p.locator('.sketch-tab.active .sketch-tab-label').innerText();
  await page.goto(url);
  await page.getByRole('tab', { name: /Brainstorm/ }).click();
  assert.equal(await selected(page), 'Brainstorm');
  await page.reload();
  assert.equal(await selected(page), 'Brainstorm');

  const other = await page.context().newPage();
  await other.goto(url);
  assert.equal(await selected(other), 'Design');
  await page.goto(url + '#canvas=root&block=canvas&tab=main');
  await page.waitForURL(url);
  await page.locator('.sketch-tab.active.is-main').waitFor();
  await page.reload();
  assert.equal(await selected(page), 'Design');
});

test('page links open any page where the reader sees it, and unknown targets are harmless', {
  skip: !chromium && 'requires Playwright',
}, async (t) => {
  const { page, url } = await openBrowser(t);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    if (localStorage.getItem('diaflex.workspace.v3')) return;
    const diagram = { direction: 'LR', nodes: [], edges: [], subgraphs: [] };
    const text = (id, content = id) => ({ id, type: 'markdown', content });
    const item = (id, blocks) => ({ id, title: id, parentId: null, order: 0, updatedAt: 1, blocks });
    localStorage.setItem('diaflex.workspace.v3', JSON.stringify({
      pages: {
        root: item('root', [text('intro')]),
        other: item('other', [text('aside')]),
        words: item('words', [text('long', 'line\n\n'.repeat(80)),
          { id: 'fold', type: 'toggle', title: 'More', blocks: [text('hidden')] }]),
        drawn: item('drawn', [{ id: 'canvas', type: 'diagram', title: 'Design', diagram,
          tabs: [{ id: 'brain', title: 'Brainstorm', diagram }] }]),
      },
      panes: [{ id: 'a', pageId: 'root' }, { id: 'b', pageId: 'other' }],
      activePaneId: 'b', shelf: [], layoutMode: 'cols-2',
    }));
  });
  const follow = async hash => {
    await page.evaluate(hash => { location.hash = hash; }, hash);
    await page.waitForURL(url);
  };
  const shown = id => page.locator(`.pane-shell.is-active[data-page-id="${id}"]`).waitFor();
  const panes = () => page.locator('.pane-shell').evaluateAll(all => all
    .sort((a, b) => a.dataset.paneId.localeCompare(b.dataset.paneId)).map(p => p.dataset.pageId));

  await page.goto(url + '#page:words');
  await page.waitForURL(url);
  await shown('words');
  assert.deepEqual(await panes(), ['root', 'words']);

  await follow('page:other');
  await shown('other');
  await follow('page:words');
  await shown('words');

  await follow('canvas=missing');
  await follow('canvas=missing&block=nothing');
  assert.deepEqual(await panes(), ['root', 'words']);

  // The same link works again after the reader has moved on.
  for (let i = 0; i < 2; i++) {
    await follow('canvas=drawn&block=canvas&tab=brain');
    await shown('drawn');
    await page.locator('.is-active .sketch-tab.active', { hasText: 'Brainstorm' }).waitFor();
    await follow('canvas=words&block=hidden');
    await shown('words');
    await page.waitForFunction(() => {
      const box = document.querySelector('.is-active [data-block-id="hidden"]')?.getBoundingClientRect();
      return box && box.top > 0 && box.bottom < innerHeight;
    });
  }
  for (const target of ['block=nothing', 'block=canvas&tab=nothing']) {
    await follow('canvas=words');
    await shown('words');
    await follow('canvas=drawn&' + target);
    await shown('drawn');
    assert.equal(await page.locator('.is-active .pane-body-focused').count(), 0);
  }

  await page.locator('.is-active').getByLabel('Pin as sticky pane').click();
  await follow('canvas=words');
  await shown('words');
  assert.deepEqual(await panes(), ['words', 'drawn']);

  await page.evaluate(() => { location.hash = 'mappings'; });
  await page.locator('dialog.mapping-overview').waitFor();
  await follow('canvas=missing');
  assert.equal(await page.locator('dialog.mapping-overview').count(), 1);
  await follow('canvas=words');
  await page.locator('dialog.mapping-overview').waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});
