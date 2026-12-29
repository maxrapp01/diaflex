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
    configFile: false, cacheDir: 'node_modules/.vite-hover-test',
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  t.after(() => server.close());
  await server.listen();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.setDefaultTimeout(5000);
  page.setDefaultNavigationTimeout(30000);
  return { page, url: server.resolvedUrls.local[0] };
}

test('a nested page highlights its source only over connection targets', {
  skip: !chromium && 'requires Playwright',
}, async (t) => {
  const { page, url } = await openBrowser(t);
  await page.addInitScript(() => {
    const makePage = (id, parentId, content) => ({
      id, title: id, parentId, order: 0, updatedAt: 1,
      blocks: [{ id: 'blk-' + id, type: 'markdown', content }],
    });
    localStorage.setItem('diaflex.workspace.v3', JSON.stringify({
      pages: {
        parent: makePage('parent', null, 'See [[child|details]]'),
        child: makePage('child', 'parent', 'Reading here'),
      },
      panes: [{ id: 'a', pageId: 'parent' }, { id: 'b', pageId: 'child' }],
      shelf: [], layoutMode: 'cols-2',
    }));
  });
  await page.goto(url);
  const child = page.locator('.pane-shell.is-drill-child');
  const outline = child.locator('.pane-link-outline');
  const source = page.locator('a.md-page-link.is-open');
  const body = child.locator('.pane-body');
  async function check(hot) {
    for (const target of [outline, source]) {
      assert.equal(await target.evaluate(el => el.classList.contains('is-hot')), hot, String(target));
    }
  }
  await source.hover();
  await check(true);
  await body.hover();
  await check(false);
  for (const selector of ['.drill-link-badge', '.drill-origin-chip', '.pane-header']) {
    await child.locator(selector).hover();
    await check(true);
    await child.getByText('Reading here').hover();
    await check(false);
  }
  const box = await outline.boundingBox();
  await page.mouse.move(box.x + 6, box.y + 160);
  await check(true);
  await body.click();
  await check(false);
  assert.equal(await child.evaluate(el => el.classList.contains('is-active')), true);
  await child.locator('.drill-origin-chip').click();
  assert.equal(await child.evaluate(el => el.classList.contains('is-active')), false);
});

test('diagram links open the nested canvas and trace back to the whole node', {
  skip: !chromium && 'requires Playwright',
}, async (t) => {
  const { page, url } = await openBrowser(t);
  await page.addInitScript(() => {
    const node = (id, x, drillDownPageId) => ({
      id, label: id, x, y: 30, width: 140, height: 60, color: 'blue', shape: 'rect', drillDownPageId,
    });
    const graph = (id, nodes) => ({
      id, title: id, type: 'diagram', diagram: { direction: 'LR', nodes, edges: [], subgraphs: [] },
    });
    const make = (id, blocks) => ({ id, title: id, parentId: id === 'root' ? null : 'root', blocks, order: 0, updatedAt: 1 });
    localStorage.setItem('diaflex.workspace.v3', JSON.stringify({
      pages: {
        root: make('root', [graph('Overview', [node('Storage', 30, 'child'), node('Info', 240, 'notes'), node('Draw', 460, 'drawing')])]),
        child: make('child', [graph('Storage types', [node('Files', 30, 'notes'), node('Data', 680, 'drawing')]), { type: 'markdown', id: 'more', content: 'Further reading' }]),
        drawing: make('drawing', [{ id: 'sk', title: 'Drawing', type: 'sketch', sketch: {
          elements: [{ id: 'rect', type: 'rectangle', link: 'diaflex://child', x: 0, y: 0, width: 900, height: 350, version: 1 }],
        } }]),
        notes: make('notes', [{ type: 'markdown', id: 'text', content: 'Some notes' }]),
      },
      panes: [{ id: 'a', pageId: 'root' }], shelf: [], layoutMode: 'single',
    }));
  });
  await page.goto(url);
  const source = page.locator('[data-node-id="Storage"]');
  await page.locator('[data-drill-kind="diagram"]').click({ modifiers: ['ControlOrMeta'] });
  const child = page.locator('.pane-shell[data-page-id="child"]');
  await child.locator('.pane-header.has-block .diagram-trail').waitFor();
  await child.locator('[data-node-id="Files"]').waitFor();
  await source.hover();
  await child.locator('.pane-link-outline.is-hot').waitFor();
  await child.locator('.pane-header').hover();
  await source.locator('.drill-halo.is-hot').waitFor();
  await child.getByRole('button', { name: 'Context', exact: true }).click();
  await child.locator('.context-tree').waitFor();
  assert.deepEqual(await child.locator('.context-child').allInnerTexts(), ['drawing']);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await page.locator('.pane-shell.is-active[data-page-id="root"]:focus').waitFor();
  await page.keyboard.press('Shift+Tab');
  await page.locator('.pane-shell.is-active[data-page-id="child"]:focus').waitFor();
  await child.evaluate(el => Promise.all(el.getAnimations().map(anim => anim.finished)));
  assert.equal(await child.evaluate(el => getComputedStyle(el).outlineColor), 'rgba(0, 0, 0, 0)');
  await page.keyboard.press('t');
  await page.locator('.pane-shell.is-target[data-page-id="child"]').waitFor();
  await page.keyboard.press('t');
  await page.locator('.pane-shell.is-target').waitFor({ state: 'detached' });
  await page.keyboard.press('f');
  await page.locator('.pane-shell.is-sticky[data-page-id="child"]').waitFor();
  await page.keyboard.press('Alt+p');
  await page.locator('.pane-shell.is-sticky').waitFor({ state: 'detached' });
  const filter = page.getByPlaceholder('Filter pages...');
  await filter.fill('');
  await filter.press('t');
  await filter.press('f');
  assert.equal(await filter.inputValue(), 'tf');
  assert.equal(await page.locator('.pane-shell.is-target').count(), 0);
  await filter.press('Tab');
  assert.equal(await page.locator('.pane-shell.is-sticky').count(), 0);
  assert.equal(await child.evaluate(el => el.classList.contains('is-active')), true);
  const map = child.locator('.canvas-minimap');
  const files = child.locator('[data-node-id="Files"]');
  const before = await files.boundingBox();
  await map.click({ position: { x: 15, y: 40 } });
  assert.ok((await files.boundingBox()).x > before.x + 30);
  await map.dblclick();
  assert.ok(Math.abs((await files.boundingBox()).x - before.x) < 1);
  await child.locator('.crumb-btn.current').click();
  await child.getByText('Further reading').waitFor();
  await child.locator('[data-drill-kind="page"]').click();
  await page.getByText('Some notes').waitFor();
  await page.locator('[data-page-id="root"] [data-drill-kind="sketch"]').click();
  const sketch = page.locator('.sketch-viewport');
  const sketchMap = sketch.locator('.canvas-minimap');
  const image = sketch.locator('.sketch-canvas-img');
  await sketchMap.waitFor();
  const start = await image.boundingBox();
  const rect = await sketchMap.boundingBox();
  await page.mouse.move(rect.x + 68, rect.y + 40);
  await page.mouse.down();
  await page.mouse.move(rect.x + 100, rect.y + 40, { steps: 4 });
  await page.mouse.up();
  assert.ok((await image.boundingBox()).x < start.x - 30);
  await sketchMap.dblclick();
  assert.ok(Math.abs((await image.boundingBox()).x - start.x) < 1);
  await sketch.locator('[data-sketch-id="rect"]').dblclick();
  await child.locator('.pane-header.has-block').waitFor();
  assert.deepEqual(await child.locator('.trail-step').allTextContents(), ['root', 'drawing']);
});

test('Context jumps between branches with the destination path and leaves the pinned pane alone', {
  skip: !chromium && 'requires Playwright',
}, async (t) => {
  const { page, url } = await openBrowser(t);
  await page.addInitScript(() => {
    const diagram = (id, parentId, links) => ({
      id, title: id, parentId, order: 0, updatedAt: 1,
      blocks: [{ id: 'blk-' + id, title: id, type: 'diagram', diagram: {
        direction: 'LR', edges: [], subgraphs: [],
        nodes: links.map((target, i) => ({
          id: id + i, label: target, x: i * 180, y: 0, width: 140, height: 60,
          color: 'blue', shape: 'rect', drillDownPageId: target,
        })),
      } }],
    });
    const right = diagram('right', 'root', []);
    right.blocks[0].tabs = [{ id: 'alternate', title: 'Alternate',
      diagram: diagram('more', null, ['detail']).blocks[0].diagram }];
    const text = id => ({ id, title: id, parentId: null, order: 0, updatedAt: 1,
      blocks: [{ id: 'text-' + id, type: 'markdown', content: 'Reading' }] });
    localStorage.setItem('diaflex.workspace.v3', JSON.stringify({
      pages: {
        reading: text('reading'), notes: text('notes'),
        root: diagram('root', null, ['left', 'right', 'right', 'notes']),
        left: { ...diagram('left', 'root', []), blocks: [
          { type: 'sketch', id: 'blk-left', title: 'Sketch 1', sketch: { elements: [] } },
        ] },
        right,
        detail: diagram('detail', 'right', ['right']),
      },
      panes: [{ id: 'a', pageId: 'reading', sticky: true },
        { id: 'b', pageId: 'left' }],
      activePaneId: 'b', shelf: [], layoutMode: 'cols-2',
    }));
  });
  await page.goto(url);
  await page.getByRole('button', { name: 'Full screen', exact: true }).click();
  const viewer = page.locator('dialog.diagram-lightbox[open]');
  const jump = async title => {
    await viewer.getByRole('button', { name: 'Context', exact: true }).click();
    await viewer.locator('.context-tree').getByText(title, { exact: true }).click();
    await page.locator('dialog[open][data-page-id="' + title + '"]').waitFor();
  };
  await jump('detail');
  await jump('right');
  await viewer.locator('[data-node-id="more0"]').waitFor();
  await jump('left');
  await viewer.locator('.sketch-card').waitFor();
  await viewer.getByRole('button', { name: 'Close overlay' }).click();
  await viewer.waitFor({ state: 'hidden' });
  await page.locator('.pane-shell[data-page-id="left"]').waitFor();
  const menu = page.locator('.context-tree');
  const context = page.getByRole('button', { name: 'Context', exact: true });
  await context.click();
  await menu.waitFor();
  assert.deepEqual(await menu.locator('button').allInnerTexts(), ['root', 'right', 'Alternate', 'detail']);
  await menu.getByText('detail', { exact: true }).click();
  await page.locator('[data-page-id="detail"] .pane-header.has-block').waitFor();
  assert.deepEqual(await page.locator('.trail-step').allTextContents(), ['root', 'right']);
  await page.locator('.trail-step').last().click();
  await page.locator('[data-page-id="right"] [data-node-id="more0"]').waitFor();
  await context.click();
  await menu.getByText('left', { exact: true }).click();
  await page.locator('[data-page-id="left"] .pane-header.has-block').waitFor();
  assert.deepEqual(await page.locator('.trail-step').allTextContents(), ['root']);
  await page.locator('.pane-shell.is-sticky[data-page-id="reading"]').waitFor();
  assert.equal(await page.locator('.pane-shell').count(), 2);
});

test('Context lists every tab and puts each page beside the others its nearest parent links to', {
  skip: !chromium && 'requires Playwright',
}, async (t) => {
  const { page, url } = await openBrowser(t);
  await page.addInitScript(() => {
    const drawing = links => ({ direction: 'LR', edges: [], subgraphs: [], nodes: links.map((target, i) => ({
      id: 'n' + i, label: target, x: i * 180, y: 0, width: 140, height: 60, color: 'blue', shape: 'rect', drillDownPageId: target,
    })) });
    const make = (id, links, tabs) => ({ id, title: id, parentId: id === 'root' ? null : 'root', order: 0, updatedAt: 1,
      blocks: [{ id: 'blk-' + id, title: id, type: 'diagram', diagram: drawing(links), tabs }] });
    localStorage.setItem('diaflex.workspace.v3', JSON.stringify({
      // The first page links to the second one too, which still belongs beside it.
      pages: { root: make('root', ['first', 'second']), first: make('first', ['second']),
        second: make('second', [], [{ id: 'history', title: 'History', diagram: drawing([]) }]) },
      panes: [{ id: 'a', pageId: 'root', focusedBlockId: 'blk-root' }], activePaneId: 'a', shelf: [], layoutMode: 'single',
    }));
  });
  await page.goto(url);
  const context = page.getByRole('button', { name: 'Context', exact: true });
  const tree = page.locator('.context-tree');
  await context.click();
  await tree.waitFor();
  const inset = name => tree.getByText(name, { exact: true }).evaluate(el => parseFloat(getComputedStyle(el).paddingLeft));
  assert.deepEqual(await tree.locator('button').allInnerTexts(), ['first', 'second', 'History']);
  assert.equal(await inset('second'), await inset('first'));
  assert.ok(await inset('History') > await inset('second'));
  await tree.getByText('History', { exact: true }).click();
  await page.locator('[data-page-id="second"] .pane-header.has-block').waitFor();
  await context.click();
  await tree.waitFor();
  assert.equal(await tree.locator('[aria-current]').innerText(), 'History');
  await tree.getByText('second', { exact: true }).click();
  await context.click();
  await tree.waitFor();
  assert.equal(await tree.locator('[aria-current]').innerText(), 'second');
});

test('A live update keeps the open tab, inline and in full screen', {
  skip: !chromium && 'requires Playwright',
}, async (t) => {
  const { page, url } = await openBrowser(t);
  await page.addInitScript(() => {
    if (localStorage.getItem('diaflex.workspace.v3')) return;
    const drawing = label => ({ direction: 'LR', edges: [], subgraphs: [],
      nodes: [{ id: 'n', label, x: 0, y: 0, width: 140, height: 60, color: 'orange', shape: 'rect' }] });
    const tabs = ['second', 'third', 'fourth'].map(id => ({ id, title: id, diagram: drawing(id) }));
    localStorage.setItem('diaflex.workspace.v3', JSON.stringify({
      pages: { root: { id: 'root', title: 'root', parentId: null, order: 0, updatedAt: 1,
        blocks: [{ id: 'blk', title: 'first', type: 'diagram', diagram: drawing('first'), tabs }] } },
      panes: [{ id: 'a', pageId: 'root' }], activePaneId: 'a', shelf: [], layoutMode: 'single',
    }));
  });
  await page.goto(url);
  const open = scope => scope.locator('[role="tab"][aria-selected="true"]').first().innerText();
  const call = (name, ...args) => page.evaluate(([name, args]) => window.diaflex[name](...args), [name, args]);
  await page.getByRole('tab', { name: 'third' }).click();
  await call('upsertDiagram', 'root', { blockId: 'blk', tab: 'third', mermaid: 'flowchart LR\n  n["changed"]:::green' });
  await page.locator('[data-node-id="n"]').getByText('changed').waitFor();
  assert.equal(await open(page), 'third');
  await page.getByRole('button', { name: 'Full screen', exact: true }).first().click();
  const viewer = page.locator('dialog.diagram-lightbox[open]');
  await viewer.waitFor();
  await call('deleteSketchTab', 'root', 'blk', 'main');
  await viewer.getByRole('tab', { name: 'first' }).waitFor({ state: 'detached' });
  assert.equal(await open(viewer), 'third');
  await call('upsertDiagram', 'root', { blockId: 'blk', tab: 'fourth', mermaid: 'flowchart LR\n  n["other"]' });
  assert.equal(await open(viewer), 'third');
  await page.waitForTimeout(600);
  await page.reload();
  await page.getByRole('tab', { name: 'third' }).first().waitFor();
  assert.equal(await open(page), 'third');
  await page.getByRole('button', { name: 'Delete tab third' }).click();
  assert.equal(await open(page), 'fourth');
  await page.keyboard.press('Control+z');
  await page.getByRole('tab', { name: 'third' }).waitFor();
  assert.equal(await open(page), 'fourth');
  await page.getByRole('button', { name: 'Delete tab fourth' }).click();
  assert.equal(await open(page), 'third');
});

for (const method of ['pane', 'keyboard', 'mouse', 'browser']) {
  test('nested diagram history via ' + method, { skip: !chromium && 'requires Playwright' }, async t => {
    const { page, url } = await openBrowser(t);
    const inline = method === 'mouse';
    await page.addInitScript(() => {
      if (localStorage.getItem('diaflex.workspace.v3')) return;
      const drawing = (label, drillDownPageId) => ({
        direction: 'LR', edges: [], subgraphs: [], nodes: [{
          id: label, label, drillDownPageId, x: 30, y: 30, width: 140, height: 60, color: 'blue', shape: 'rect',
        }],
      });
      const make = (id, parentId, diagram, tabs) => ({
        id, title: id, order: 0, updatedAt: 1, parentId,
        blocks: [{ type: 'diagram', title: id, id: 'blk-' + id, diagram, tabs }],
      });
      localStorage.setItem('diaflex.workspace.v3', JSON.stringify({
        pages: {
          root: make('root', null, drawing('Overview'), [
            { id: 'second', title: 'Second', diagram: drawing('Storage', 'child') },
            { id: 'third', title: 'Third', diagram: drawing('Other') },
          ]),
          child: make('child', 'root', drawing('Files', 'leaf')),
          leaf: make('leaf', 'child', drawing('Bytes')),
        },
        panes: [{ id: 'a', pageId: 'root' }], activePaneId: 'a', shelf: [], layoutMode: 'single',
      }));
    });
    await page.goto(url);
    const pane = page.locator('.pane-shell');
    const dialog = page.locator('dialog.diagram-lightbox[open]');
    const travel = async direction => {
      const forward = direction === 'forward';
      if (method === 'browser') return forward ? page.goForward() : page.goBack();
      if (method === 'keyboard') return page.keyboard.press(forward ? 'Control+]' : 'Control+[');
      if (method === 'mouse') {
        for (const event of ['mousedown', 'mouseup']) await pane.dispatchEvent(event, { button: forward ? 4 : 3 });
        return;
      }
      const scope = await dialog.count() ? dialog : pane.locator('.pane-breadcrumbs');
      await scope.getByRole('button', { name: 'Go ' + direction + ' in pane history' }).click();
    };
    const focused = async (id, steps) => {
      await page.locator('.pane-shell[data-page-id="' + id + '"] .pane-header.has-block').waitFor();
      assert.equal(await dialog.count(), 0);
      assert.deepEqual(await pane.locator('.trail-step').allInnerTexts(), steps);
    };
    await page.getByRole('tab', { name: 'Second' }).click();
    if (!inline) await page.getByRole('button', { name: 'Full screen' }).click();
    const root = inline ? pane : dialog;
    await root.locator('[data-drill-kind="diagram"]').click();
    await focused('child', ['root']);
    await pane.locator('[data-drill-kind="diagram"]').click();
    await focused('leaf', ['root', 'child']);
    // A different selection for this block must not overwrite the earlier visit.
    await page.evaluate(() => window.diaflex.setSketchTab('root', 'blk-root', 'third'));
    if (method === 'browser') {
      await page.reload();
      await focused('leaf', ['root', 'child']);
    }
    await travel('back');
    await focused('child', ['root']);
    await travel('back');
    await root.locator('[data-node-id="Storage"]').waitFor();
    assert.equal(await root.locator('.sketch-tab.active').innerText(), 'Second');
    assert.equal(await pane.locator('.pane-header.has-block').count(), 0);
    assert.equal(await dialog.count(), inline ? 0 : 1);
    await travel('forward');
    await focused('child', ['root']);
    await travel('forward');
    await focused('leaf', ['root', 'child']);
    if (method === 'pane') {
      await travel('back');
      await travel('back');
      await dialog.waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await pane.locator('[data-node-id="Storage"]').waitFor();
      await page.getByRole('button', { name: 'Full screen' }).click();
      await dialog.getByRole('button', { name: 'Close overlay' }).click();
      await dialog.waitFor({ state: 'hidden' });
      await travel('forward');
      await focused('child', ['root']);
      await travel('back');
      await pane.locator('[data-node-id="Storage"]').waitFor();
      assert.equal(await dialog.count(), 0);
    }
  });
}

test('page-only history still goes Back and Forward after loading an old workspace', {
  skip: !chromium && 'requires Playwright',
}, async t => {
  const { page, url } = await openBrowser(t);
  await page.addInitScript(() => {
    const make = id => ({ id, title: id, order: 0, parentId: null, updatedAt: 1,
      blocks: [{ id: 'blk-' + id, type: 'markdown', content: 'Reading ' + id }] });
    localStorage.setItem('diaflex.workspace.v3', JSON.stringify({
      pages: { one: make('one'), two: make('two') },
      panes: [{ id: 'a', pageId: 'two', history: ['one', 'two'] }], layoutMode: 'single',
    }));
  });
  await page.goto(url);
  await page.getByText('Reading two').waitFor();
  await page.getByRole('button', { name: 'Go back in pane history' }).click();
  await page.getByText('Reading one').waitFor();
  await page.keyboard.press('Control+]');
  await page.getByText('Reading two').waitFor();
});
