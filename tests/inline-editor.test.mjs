import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { sharedLibrary } from '../scripts/sharedLibrary.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); }
catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }

for (const shared of [false, true]) test('inline preview, editing and library imports survive reload, shared=' + shared, {
  skip: !chromium && 'requires Playwright',
}, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'diaflex-libraries-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const server = await createServer({
    plugins: shared ? [sharedLibrary(dir)] : [],
    configFile: false, cacheDir: 'node_modules/.vite-inline-test',
    optimizeDeps: { include: ['react/jsx-dev-runtime'] },
    server: { host: '127.0.0.1', port: 0, hmr: shared },
  });
  t.after(() => server.close());
  await server.listen();
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1320, height: 850 } });
  const page = await context.newPage();
  const url = server.resolvedUrls.local[0];
  page.setDefaultTimeout(8000);
  page.setDefaultNavigationTimeout(30000);
  await page.addInitScript(() => {
    if (localStorage.getItem('diaflex.workspace.v3')) return;
    const content = '!`sketch [{"type":"rectangle","x":0,"y":0,"width":600,"height":90,"label":"Input"}]`';
    localStorage.setItem('diaflex.workspace.v3', JSON.stringify({
      pages: { sample: {
        id: 'sample', title: 'Sample', parentId: null, order: 0, updatedAt: 1,
        blocks: [{ id: 'code', type: 'markdown', content }],
      } },
      panes: [{ id: 'a', pageId: 'sample' }], shelf: [], layoutMode: 'single',
    }));
  });
  await page.goto(url);
  const preview = page.locator('.inline-sketch img');
  await page.waitForFunction(() => document.querySelector('.inline-sketch img')?.width > 450);
  async function edit() {
    await preview.click();
    await page.getByText('Edit sketch', {exact:true}).click();
    await page.locator('.inline-sketch-tools').waitFor();
  }
  await edit();
  const tools = page.locator('.inline-sketch-tools');
  const snap = tools.getByText('Snap');
  await snap.click();
  await tools.locator('[aria-pressed=true]').waitFor();
  assert.equal(await snap.getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('a');
  await tools.getByText(/bind the arrow/).waitFor();
  await page.keyboard.press('Escape');
  const pack = id => JSON.stringify({ type: 'excalidrawlib', version: 2, libraryItems: [
    { id, status: 'published', elements: [{ type:'rectangle', id, x:0,y:0,width:100,height:100,versionNonce:1 }] },
  ] });
  const importFile = () => tools.locator('input').setInputFiles({
    name: 'shapes.excalidrawlib', mimeType: 'application/json', buffer: Buffer.from(pack('first')),
  });
  const count = tools.getByLabel('Export library');
  await importFile();
  await tools.getByText('1', {exact:true}).waitFor();
  await importFile();
  await tools.getByText(/Already in Library/).waitFor();
  const other = shared ? await browser.newPage() : await page.context().newPage();
  await other.route('https://libraries.excalidraw.com/test.excalidrawlib', route =>
    route.fulfill({ body:pack('second'), headers:{'access-control-allow-origin':'*'} }));
  await other.goto(url + '#addLibrary=https://libraries.excalidraw.com/test.excalidrawlib');
  await other.getByText('Add to library').click();
  await tools.getByText('2',{exact:true}).waitFor();
  if (shared) {
    const file = join(dir, 'libraries', 'shared.excalidrawlib');
    const saved = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(saved.libraryItems.length, 2);
    const stale = await other.request.post(url + '__diaflex/storage/library', {
      data: { revision: 0, libraryItems: [] },
    });
    assert.equal(stale.status(), 409);
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), saved);
  }
  await other.close();
  await tools.locator('input').setInputFiles({
    name: 'bad.excalidrawlib', mimeType: 'application/json', buffer: Buffer.from('{}'),
  });
  await tools.getByText(/Import failed/).waitFor();
  const download = page.waitForEvent('download');
  await count.click();
  const saved = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  assert.deepEqual(saved.libraryItems.map(item => item.id).sort(), ['first', 'second']);
  const canvas = page.locator('.excalidraw__canvas.interactive');
  const box = await canvas.boundingBox();
  await canvas.click({position:{x:250,y:200}});
  await page.keyboard.press('r');
  await page.mouse.move(box.x+250, box.y+200);
  await page.mouse.down();
  await page.mouse.move(box.x+380, box.y+280,{steps:5});
  await page.mouse.up();
  await page.getByText('Save sketch',{exact:true}).click();
  await page.waitForFunction(() => (JSON.parse(localStorage.getItem('diaflex.workspace.v3')).pages.sample.blocks[0].content.match(/rectangle/g)||[]).length === 2);
  await page.reload();
  await edit();
  await tools.getByText('2',{exact:true}).waitFor();
  assert.equal(await count.textContent(), '2');
});
