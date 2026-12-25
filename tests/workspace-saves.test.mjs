import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { diaflexAiBridgePlugin } from '../viteBridgePlugin.ts';
import { SavedWorkspace, workspaceChange } from '../src/store/workspaceSaves.ts';
import { detachPages } from '../src/store/undoPages.ts';

const page = (id, content, parentId = null) => ({
  id, title: 'Page ' + id, parentId, order: 0, createdAt: 1, updatedAt: 1,
  blocks: [{ id: id + '-text', type: 'markdown', content }],
});
const wire = value => JSON.parse(JSON.stringify(value));

test('A change carries only edited pages and rebuilds the full document', () => {
  const first = {
    pages: { a: page('a', 'one'), b: page('b', 'two “quoted”\n'), c: page('c', 'three') },
    panes: [{ id: 'p', pageId: 'a' }], shelf: [], pinnedPageIds: ['a'], targetPaneId: 'p',
  };
  const { c, ...kept } = first.pages;
  const second = {
    ...first, targetPaneId: undefined, shelf: [{ id: 'c', pages: { c } }],
    pages: { ...kept, b: page('b', 'changed'), d: page('d', 'new') },
  };
  const change = workspaceChange(first, second, 'r1');
  assert.deepEqual(Object.keys(change.pages), ['b', 'd']);
  assert.deepEqual(change.removedPages, ['c']);
  assert.deepEqual(Object.keys(change.fields), ['shelf']);
  assert.deepEqual(change.removedFields, ['targetPaneId']);

  const saved = new SavedWorkspace(wire(first), 'r1');
  const next = saved.apply(wire(change), 'r2');
  assert.equal(next.revision, 'r2');
  const doc = JSON.parse(next.text(7, 'tab'));
  assert.deepEqual(doc, { version: 1, updatedAt: 7, clientId: 'tab', state: wire(second) });
  // The previous save is untouched, in case the write fails.
  assert.deepEqual(JSON.parse(saved.text(1, '')).state, wire(first));
  const view = workspaceChange(second, { ...second, panes: [] }, 'r2');
  assert.deepEqual([view.pages, view.removedPages, view.fields], [{}, [], { panes: [] }]);
});

test('Undo steps share hidden pages and copy the ones a canvas can edit', () => {
  const pages = { a: page('a', 'one'), b: page('b', 'two') };
  const step = detachPages(pages, ['a', null, undefined, 'gone']);
  assert.equal(step.b, pages.b);
  assert.notEqual(step.a, pages.a);
  assert.deepEqual(step, pages);
});

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); }
catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }

test('Autosave sends changes, keeps the file whole, and recovers from other writers', {
  skip: !chromium && 'requires Playwright', timeout: 120_000,
}, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'diaflex-saves-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, '.diaflex-data', 'workspace.json');
  fs.mkdirSync(path.dirname(file));
  const filler = 'A long page that the browser should not send again. '.repeat(4000);
  const pages = { root: page('root', 'Start'), big: page('big', filler), other: page('other', 'Other') };
  fs.writeFileSync(file, JSON.stringify({ version: 1, updatedAt: 1, clientId: '', state: {
    pages, panes: [{ id: 'a', pageId: 'root' }], activePaneId: 'a', shelf: [], layoutMode: 'single',
    colorKey: {}, colorKeyVersion: 1,
  } }));

  const sent = [];
  const bridge = diaflexAiBridgePlugin();
  const server = await createServer({
    configFile: false, cacheDir: 'node_modules/.vite-saves-test', server: { host: '127.0.0.1', port: 0, hmr: false },
    plugins: [{ ...bridge, configureServer(real) {
      real.middlewares.use((req, _res, next) => {
        if (['PUT', 'PATCH'].includes(req.method) && req.url === '/__diaflex/storage/workspace') {
          sent.push({ method: req.method, bytes: Number(req.headers['content-length']) });
        }
        next();
      });
      return bridge.configureServer(Object.create(real, { config: { value: { ...real.config, root } } }));
    } }],
  });
  t.after(() => server.close());
  await server.listen();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const url = server.resolvedUrls.local[0];
  const context = await browser.newContext();
  const open = async () => {
    const tab = await context.newPage();
    await tab.goto(url);
    await tab.locator('[data-page-id="root"]').first().waitFor();
    await tab.waitForFunction(() => window.diaflex?.listPages().pages.some(p => p.id === 'big'));
    return tab;
  };
  const disk = () => JSON.parse(fs.readFileSync(file, 'utf8')).state;
  const until = async (check, label) => {
    for (let i = 0; i < 200; i++) {
      if (check()) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.fail('Never saved: ' + label);
  };
  const add = (tab, title, parent = 'root') =>
    tab.evaluate(args => window.diaflex.createPage({ ...args, markdown: 'Text' }).then(r => r.pageId), { title, parent });

  const p = await open();
  const one = await add(p, 'One');
  await until(() => disk().pages[one], 'first edit');
  assert.equal(sent.at(-1).method, 'PUT');
  const two = await add(p, 'Two');
  await until(() => disk().pages[two], 'second edit');
  assert.equal(sent.at(-1).method, 'PATCH');
  assert.ok(sent.at(-1).bytes < 5000, sent.at(-1).bytes + ' bytes');
  assert.equal(disk().pages.big.blocks[0].content, filler);
  assert.ok(disk().pages[one]);

  // An edit made right before the tab goes away still lands.
  const last = await p.evaluate(() => {
    const made = window.diaflex.createPage({ title: 'Last words', parent: 'root', markdown: 'Text' });
    return made.then(r => { setTimeout(() => { location.href = 'about:blank'; }, 60); return r.pageId; });
  });
  await until(() => disk().pages[last], 'edit before leaving');
  await p.close();

  // Two tabs take turns. Each refused change falls back to a full save.
  const a = await open(), b = await open();
  const fromA = await add(a, 'From A');
  await until(() => disk().pages[fromA], 'tab A');
  await b.waitForFunction(id => window.diaflex.listPages().pages.some(p => p.id === id), fromA);
  const fromB = await add(b, 'From B');
  await until(() => disk().pages[fromB], 'tab B');
  await a.waitForFunction(id => window.diaflex.listPages().pages.some(p => p.id === id), fromB);
  const again = await add(a, 'A again');
  await until(() => disk().pages[again], 'tab A again');
  assert.ok(disk().pages[fromB] && disk().pages[fromA]);

  // A file replaced by hand is never patched from memory.
  const restored = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify(restored, null, 1));
  const reply = await fetch(url + '__diaflex/storage/workspace', {
    method: 'PATCH', body: JSON.stringify({ base: 'guess', revision: 'x', pages: {}, removedPages: ['big'], fields: {}, removedFields: [] }),
  });
  assert.equal(reply.status, 409);
  assert.ok(disk().pages.big);
  assert.equal((await (await fetch(url + '__diaflex/storage/workspace')).json()).state.pages.big.id, 'big');
  const after = await add(a, 'After restore');
  await until(() => disk().pages[after], 'edit after a restore');
  assert.equal(sent.at(-1).method, 'PUT');

  // A failed save says so, keeps the edit and lands once saving works again.
  const saves = '**/__diaflex/storage/workspace';
  await a.route(saves, route => route.request().method() === 'GET' ? route.continue() : route.abort());
  const offline = await add(a, 'While offline');
  await a.locator('.save-warning').waitFor();
  assert.ok(!disk().pages[offline]);
  await a.unroute(saves);
  await until(() => disk().pages[offline], 'edit made while saving failed');
  await a.locator('.save-warning').waitFor({ state: 'detached' });
  await a.evaluate(() => { document.activeElement?.blur(); });
  await a.keyboard.press('ControlOrMeta+z');
  await until(() => !disk().pages[offline], 'undo of the offline edit');

  // Undo and redo leave the browser and the file with the same workspace.
  await a.evaluate(() => { document.activeElement?.blur(); });
  await a.keyboard.press('ControlOrMeta+z');
  await until(() => !disk().pages[after], 'undo');
  await a.keyboard.press('ControlOrMeta+Shift+z');
  await until(() => disk().pages[after], 'redo');
  assert.equal(disk().pages.big.blocks[0].content, filler);
});
