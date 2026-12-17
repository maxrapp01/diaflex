import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
import JSZip from 'jszip';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
}

test(
  '3D tabs, camera, edits, presets, exports and nested links survive a browser session',
  {
    skip: !chromium && 'requires Playwright',
  },
  async (t) => {
    const server = await createServer({
      configFile: false,
      cacheDir: 'node_modules/.vite-scene-test',
      server: { host: '127.0.0.1', port: 0, hmr: false },
    });
    t.after(() => server.close());
    await server.listen();
    const browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH,
      args: ['--enable-unsafe-swiftshader'],
    });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(12000);
    page.setDefaultNavigationTimeout(30000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(server.resolvedUrls.local[0]);
    await page.waitForFunction(() => window.diaflex);
    const scene = JSON.parse(readFileSync(new URL('../src/scene/examples/shards.json', import.meta.url)));
    const markdown = [
      '<!-- diagram: Overview -->',
      '```mermaid',
      'flowchart LR',
      'A --> B',
      '```',
      '<!-- scene-tab: Tensor -->',
      '```scene',
      JSON.stringify(scene),
      '```',
      '<!-- sketch-tab: Canvas -->',
      '```excalidraw',
      '{"elements":[]}',
      '```',
    ].join('\n');
    const { pageId } = await page.evaluate(
      (markdown) => window.diaflex.createPage({ title: 'Sample', markdown, reveal: true }),
      markdown
    );
    const tab = (name) => page.getByRole('tab', { name });
    const button = (name) => page.getByRole('button', { name, exact: true }).last();
    const saved = () => page.evaluate((id) => window.diaflex.getPage(id).blocks[0].tabs[1].scene, pageId);
    await tab('Canvas').click();
    await tab('Tensor').click();
    await page.locator('.scene-stage canvas').waitFor();
    assert.equal(await page.locator('.scene-minimap').count(), 0);
    await button('Full screen').click();
    const map = page.locator('dialog[open] .scene-minimap');
    await map.waitFor();
    const pixels = () => map.evaluate((el) => el.toDataURL());
    await page.waitForFunction(
      () =>
        document.querySelector('dialog[open] .scene-minimap')?.getContext('2d').getImageData(144, 96, 1, 1)
          .data[3] === 255
    );
    const live = () => page.evaluate(() => window.diaflex.getContext(true).primaryBlock.liveScene);
    const before = await live();
    assert.equal(before.objects.length, 2);
    const start = await pixels();
    await map.click({ position: { x: 30, y: 46 } });
    await page.waitForFunction(
      (initial) => document.querySelector('dialog[open] .scene-minimap').toDataURL() !== initial,
      start
    );
    assert.notDeepEqual((await live()).camera, before.camera);
    await map.dblclick({ position: { x: 25, y: 36 } });
    await page.waitForFunction(
      (initial) => document.querySelector('dialog[open] .scene-minimap').toDataURL() === initial,
      start
    );
    await page.locator('dialog[open] .diagram-toolbar').getByRole('button', { name: 'View', exact: true }).click();
    await button('Minimap').click();
    assert.equal(await map.count(), 0);
    await button('Close overlay').click();
    await button('Edit').click();
    await page.locator('.scene-inspector select').selectOption({ index: 1 });
    await button('Rotate').click();
    await page.getByLabel('Rotate Y').fill('45');
    await page.getByLabel('Rotate Y').press('Enter');
    await page.locator('button[title="Save to Objects"]').click();
    await page.locator('.scene-library').getByText('Device A · 24').click();
    assert.equal((await saved()).objects.length, 3);
    await button('Save view').click();
    assert.ok((await saved()).camera.position.length === 3);
    await button('Done').click();
    await tab('Overview').click();
    await page.waitForTimeout(500);
    await page.reload();
    await tab('Tensor').click();
    assert.equal((await saved()).objects[0].rotation[1], 45);
    await button('Export page as Markdown').click();
    const download = page.waitForEvent('download');
    await button('Page + images (.zip)').click();
    const zip = await JSZip.loadAsync(readFileSync(await (await download).path()));
    const text = await zip.file('sample.md').async('text');
    const path = /!\[Tensor\]\(\.\/(assets\/[^)]+\.png)\)/.exec(text)[1];
    const image = await zip.file(path).async('nodebuffer');
    assert.equal(image.readUInt32BE(16), 1280);
    assert.equal(image.readUInt32BE(20), 720);
    await button('Close export dialog').click();
    await button('Edit').click();
    await page.locator('.scene-inspector select').selectOption({ index: 1 });
    await button('Nest').click();
    await page.locator('.nest-options').getByRole('button', { name: 'Diagram', exact: true }).click();
    assert.ok((await saved()).objects[0].drillDownPageId);
    assert.deepEqual(errors, []);
  }
);
