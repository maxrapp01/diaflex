import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
}

test(
  'scene presets pass between the bridge and open Objects panel without touching live data',
  {
    skip: !chromium && 'requires Playwright',
  },
  async (t) => {
    const server = await createServer({
      configFile: false,
      cacheDir: 'node_modules/.vite-preset-test',
      server: { host: '127.0.0.1', port: 0, hmr: false },
    });
    t.after(() => server.close());
    await server.listen();
    const browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH,
      args: ['--enable-unsafe-swiftshader'],
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    page.setDefaultNavigationTimeout(30000);
    await page.addInitScript(() => {
      window.EventSource = class extends EventTarget {
        constructor() {
          super();
          window.bridge = this;
        }
        close() {}
      };
    });
    await page.route('**/__diaflex/reply', (route) => route.fulfill({ json: {} }));
    await page.goto(server.resolvedUrls.local[0]);
    await page.waitForFunction(() => window.diaflex && window.bridge);
    const { pageId } = await page.evaluate(() => {
      const markdown = ['```scene', '{"objects":[]}', '```'].join('\n');
      return window.diaflex.createPage({ title: 'Blank', markdown, reveal: true });
    });
    await page.locator('.scene-studio').waitFor();
    const target = await page.evaluate((id) => {
      return { pageRef: id, blockId: window.diaflex.getPage(id).blocks[0].id };
    }, pageId);
    async function cmd(action, args = {}) {
      const reply = page.waitForRequest('**/__diaflex/reply');
      await page.evaluate(
        (data) => window.bridge.dispatchEvent(new MessageEvent('command', { data })),
        JSON.stringify({ requestId: crypto.randomUUID(), action, args }),
      );
      return (await reply).postDataJSON();
    }
    const object = { id: 'kv', type: 'tensor', label: 'KV cache', shape: [4, 2, 2] };
    const saved = await cmd('saveScenePreset', { object });
    assert.equal(saved.ok, true, saved.error);
    await page.getByText('KV cache', { exact: true }).first().waitFor();
    const id = saved.result.id;
    assert.equal((await cmd('listScenePresets')).result.saved[0].id, id);
    const inserted = await cmd('insertScenePreset', { ...target, id, position: [1, 2, 3] });
    assert.equal(inserted.ok, true, inserted.error);
    const { objectId } = inserted.result;
    assert.notEqual(objectId, id);
    await page.waitForFunction(
      ({ pageRef }) => window.diaflex.getPage(pageRef).blocks[0].scene.objects.length,
      target,
    );
    const copy = await cmd('saveScenePreset', { ...target, objectId });
    assert.equal(copy.result.label, object.label);
    assert.equal(copy.result.position, undefined);
    assert.equal((await cmd('saveScenePreset', { object: { ...object, shape: [0, 0, 0] } })).ok, false);
    assert.equal((await cmd('listScenePresets')).result.saved.length, 2);
    const key = 'diaflex.scene.library.v1';
    await page.evaluate((key) => localStorage.setItem(key, 'invalid'), key);
    assert.equal((await cmd('saveScenePreset', { object })).ok, false);
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), key), 'invalid');
  },
);
