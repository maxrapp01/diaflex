import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

test('diagram view survives edits, tab remounts and reloads without sharing navigation', { timeout: 90000 }, async t => {
  // Real bridge and disk sync, in an isolated checkout with no personal pages.
  const root = await realpath(await mkdtemp(join(tmpdir(), 'diaflex-camera-')));
  let server, browser;
  t.after(async () => {
    await browser?.close();
    await server?.close();
    await rm(root, { recursive: true, force: true });
  });
  for (const file of ['index.html', 'package.json', 'tsconfig.json', 'vite.config.ts', 'viteBridgePlugin.ts', 'scripts', 'src', 'examples']) {
    await cp(file, join(root, file), { recursive: true });
  }
  await symlink(resolve('node_modules'), join(root, 'node_modules'), 'junction');
  server = await createServer({
    root, cacheDir: join(root, '.vite'), configFile: join(root, 'vite.config.ts'),
    server: { host: '127.0.0.1', port: 0, fs: { allow: [root, resolve('node_modules')] } },
  });
  await server.listen();
  const url = server.resolvedUrls.local[0];
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(url);
  await page.locator('.ai-link-pill.is-here').waitFor();
  const mermaid = 'flowchart LR\nA:::blue -->|Request| B\n%% @pos A 50,50 160x80\n%% @pos B 660,300 160x80\n' +
    '%% @legend blue Client\n%% @edgeLegend solid Sends request';
  const { pageId, blockIds: [blockId] } = await page.evaluate(source => window.diaflex.createPage({
    title: 'Camera', markdown: '```mermaid\n' + source + '\n```', reveal: true,
  }), mermaid);
  const card = page.locator('[data-block-id="' + blockId + '"] .diagram-card');
  const camera = () => card.locator('svg > g[transform]').first().getAttribute('transform');
  const host = card.locator('.diagram-canvas-host');
  const initial = await camera();
  const pane = await page.locator('.pane-shell.is-active').getAttribute('data-pane-id');
  const { x, y, width, height } = await host.boundingBox();
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 - 80, y + height / 2 + 60, { steps: 5 });
  await page.mouse.up();
  const panned = await camera();
  assert.notEqual(panned, initial);
  await page.mouse.wheel(0, -95);
  await t.waitFor(async () => assert.notEqual(await camera(), panned));
  const moved = await camera();

  const toggle = card.locator('.canvas-legend-toggle');
  assert.equal(await card.locator('.canvas-legend-row').count(), 2);
  await toggle.click();
  assert.equal(await card.locator('.canvas-legend-row').count(), 0);
  await toggle.press('Enter');
  assert.equal(await card.locator('.canvas-legend-row').count(), 2);
  await toggle.click();
  const update = (tab, source) => page.evaluate(({ pageId, ...args }) =>
    window.diaflex.upsertDiagram(pageId, args), { pageId, blockId, tab, mermaid: source });
  await update('main', mermaid.replace('Request', 'Updated').replace('660', '840'));
  await card.getByText('Updated', { exact: true }).waitFor();
  assert.equal(await camera(), moved);
  await update('Second', mermaid);
  await card.getByRole('tab', { name: /Second/ }).click();
  await card.getByText('Request', { exact: true }).waitFor();
  assert.notEqual(await camera(), moved);
  await card.getByRole('tab').first().click();
  await card.getByText('Updated', { exact: true }).waitFor();
  assert.equal(await camera(), moved);

  // The other tab's workspace save includes a different page and pane selection.
  const saved = async () => (await (await fetch(url + '__diaflex/storage/workspace')).json()).state;
  await t.waitFor(async () => assert.ok((await saved()).pages[pageId]));
  const other = await context.newPage();
  await other.goto(url);
  await other.locator('.ai-link-pill.is-here').waitFor();
  const next = await other.evaluate(() => window.diaflex.createPage({ title: 'Other', markdown: 'Elsewhere', reveal: true }));
  await t.waitFor(async () => assert.ok((await saved()).panes.some(p => p.pageId === next.pageId)));
  await page.reload();
  await page.locator('.ai-link-pill').waitFor();
  await card.getByText('Updated', { exact: true }).waitFor();
  assert.equal(await page.locator('.pane-shell.is-active').getAttribute('data-pane-id'), pane);
  assert.equal(await camera(), moved);
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  await card.press('0');
  await t.waitFor(async () => assert.notEqual(await camera(), moved));

  // The flowchart inspector distinguishes a dependency from an async event.
  await card.getByRole('button', { name: 'Edit', exact: true }).click();
  const edge = card.locator('[data-edge-id]').first();
  await edge.locator('path').first().click({ force: true });
  const choice = card.getByRole('button', { name: 'Dependency', exact: true });
  await choice.click();
  assert.equal(await choice.locator('svg path').getAttribute('fill'), 'none');
  assert.match(await edge.locator('path').last().getAttribute('marker-end'), /#dependency-sel-/);
  const source = () => page.evaluate(id => window.diaflex.getPage(id).blocks[0].tabs[0].mermaid, pageId);
  assert.match(await source(), /%% @dependency/);
  await card.getByRole('button', { name: /Async \/ Event/ }).click();
  assert.doesNotMatch(await source(), /%% @dependency/);
  assert.match(await edge.locator('path').last().getAttribute('marker-end'), /#arrow-sel-/);
});
