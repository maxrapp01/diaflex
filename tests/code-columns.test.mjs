import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';

// Run with Playwright and its Chromium browser installed, or point NODE_PATH at their node_modules.
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); }
catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }

test('code colors and editable column widths survive rendering', {
  skip: !chromium && 'requires Playwright',
}, async (t) => {
  // No bridge plugin, so the browser uses only its private localStorage.
  const server = await createServer({
    configFile: false, cacheDir: 'node_modules/.vite-code-test',
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  t.after(() => server.close());
  await server.listen();
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.addInitScript(() => {
    if (localStorage.getItem('diaflex.workspace.v3')) return;
    const content = '```python\nimport os\nif x < 42: print("hello")\n```\n\n```unknown\n<img src=x>\n```';
    localStorage.setItem('diaflex.workspace.v3', JSON.stringify({
      pages: { sample: {
        id: 'sample', title: 'Sample', parentId: null, order: 0, updatedAt: 1,
        blocks: [{ id: 'code', type: 'markdown', content }],
      } },
      panes: [{ id: 'a', pageId: 'sample' }], shelf: [], layoutMode: 'single',
    }));
  });
  page.setDefaultTimeout(6000);
  page.setDefaultNavigationTimeout(30000);
  await page.goto(server.resolvedUrls.local[0]);
  const python = page.locator('code.lang-python');
  assert.equal(await python.textContent(), 'import os\nif x < 42: print("hello")');
  assert.equal(await page.locator('code.lang-unknown').textContent(), '<img src=x>');
  for (const theme of ['light', 'dark']) {
    await page.evaluate(t => document.documentElement.dataset.theme = t, theme);
    const colors = await python.evaluate(el => [el, ...el.querySelectorAll('span')].map(n => getComputedStyle(n).color));
    assert.ok(new Set(colors).size >= 4);
  }
  await page.getByTitle('Edit mode (Cmd+E)').click();
  await page.getByTitle('Split into 2 side-by-side columns').evaluate(el => el.click());
  const widths = page.getByLabel('Column widths');
  assert.equal(await widths.inputValue(), '50');
  await widths.selectOption('70');
  const ratio = () => page.locator('.column-cell').evaluateAll(cells => cells[0].offsetWidth / cells[1].offsetWidth);
  assert.ok(Math.abs(await ratio() - 7 / 3) < 0.02);
  await page.waitForFunction(() => {
    const saved = JSON.parse(localStorage.getItem('diaflex.workspace.v3'));
    return saved.pages.sample.blocks[0].ratios?.[0] === 0.7;
  });
  await page.reload();
  await page.getByTitle('Edit mode (Cmd+E)').click();
  assert.equal(await widths.inputValue(), '70');
  await page.locator('.columns-divider').dblclick();
  assert.equal(await widths.inputValue(), '50');
  assert.ok(Math.abs(await ratio() - 1) < 0.01);
});
