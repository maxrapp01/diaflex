import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

test('prose fits each pane independently while tables and canvases can use extra space', async t => {
  const server = await createServer({
    configFile: false, cacheDir: 'node_modules/.vite-reading-test',
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  t.after(() => server.close());
  await server.listen();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1560, height: 1050 } });
  await page.addInitScript(() => {
    if (localStorage.getItem('diaflex.workspace.v3')) return;
    const text = (id, content) => ({ id, type: 'markdown', content });
    const sample = {
      id: 'sample', title: 'Sample page', parentId: null, order: 0, updatedAt: 1,
      blocks: [
        text('intro', [
          '## First section', '### Related question', 'Some text to wrap across several lines. '.repeat(8),
          'Second paragraph.', '## Next section', 'Here are two options.', '- First\n- Second',
        ].join('\n\n')),
        { id: 'graph', type: 'diagram', title: 'The bet', height: 260, diagram: {
          direction: 'LR', edges: [], subgraphs: [],
          nodes: ['Fold', 'Call'].map((label, i) => ({
            id: label, label, x: i * 280, y: 20, width: 150, height: 70, color: 'blue', shape: 'rect',
          })),
        } },
        { id: 'draw', type: 'sketch', title: 'The chips', height: 260, sketch: {
          elements: [0, 1, 2].map(i => ({
            id: 'chip' + i, type: 'ellipse', x: i * 140, y: 0, width: 95, height: 95, version: 1,
            backgroundColor: i ? '#a5d8ff' : '#ffec99', strokeColor: '#1864ab', fillStyle: 'solid',
          })),
        } },
        text('data', 'Below the drawing\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n| A | B |\n| --- | --- |\n| ' + 'Q'.repeat(120) + ' | 2 |\n\n- ' + 'a'.repeat(260)),
        { id: 'cols', type: 'columns', columns: [[text('left', 'a'.repeat(200))], [text('right', 'Right')]] },
        { id: 'trio', type: 'columns', columns: ['First', 'Second', 'Third'].map(id => [text(id, id)]) },
      ],
    };
    localStorage.setItem('diaflex.workspace.v3', JSON.stringify({
      pages: { sample }, panes: [{ id: 'a', pageId: 'sample' }], layoutMode: 'single', shelf: [],
    }));
  });
  await page.goto(server.resolvedUrls.local[0]);
  const toggle = page.getByRole('button', { name: 'Full width text' });
  const measure = () => page.locator('.pane-body').evaluateAll(panes => panes.map(pane => {
    const box = selector => pane.querySelector(selector).getBoundingClientRect();
    const prose = box('.md-prose p');
    const columns = [...pane.querySelectorAll('.columns-grid')].map(grid => {
      const cells = [...grid.querySelectorAll('.column-cell')].map(el => el.getBoundingClientRect());
      return {
        count: cells.length,
        width: grid.getBoundingClientRect().width,
        rows: new Set(cells.map(cell => cell.top)).size,
        cellSpan: cells.at(-1).right - cells[0].left,
      };
    });
    const table = pane.querySelectorAll('.md-table-wrap');
    return {
      width: pane.clientWidth,
      overflow: pane.scrollWidth - pane.clientWidth,
      prose: prose.width,
      left: prose.left - pane.getBoundingClientRect().left,
      aligned: ['.page-title-static', '.md-prose h2', '[data-block-id=data] p', '.md-prose ul']
        .every(selector => Math.abs(box(selector).left - prose.left) < 1),
      titleGap: box('.md-prose h2').top - box('.page-title-static').bottom,
      subtitleGap: box('.md-prose h3').top - box('.md-prose h2').bottom,
      bodyGap: prose.top - box('.md-prose h3').bottom,
      paragraphGap: box('.md-prose p + p').top - prose.bottom,
      sectionGap: box('.md-prose p + h2').top - box('.md-prose p + p').bottom,
      listGap: box('.md-prose ul').top - box('.md-prose h2 + p').bottom,
      itemGap: box('.md-prose li + li').top - box('.md-prose li').bottom,
      columns,
      cards: ['.diagram-card', '.sketch-card'].map(selector => box(selector).width),
      tables: [...table].map(el => el.clientWidth),
    };
  }));
  await page.locator('.sketch-canvas-img').waitFor();
  const [wide] = await measure();
  assert.ok(wide.prose >= 530 && wide.prose <= 550);
  assert.ok(wide.paragraphGap >= 10);
  // A list belongs to the paragraph above it, so it sits closer than the next paragraph would.
  assert.ok(wide.listGap < wide.paragraphGap && wide.itemGap >= 0);
  assert.ok(wide.columns[0].width > 2 * wide.prose);
  assert.equal(wide.tables[0], wide.prose);
  assert.ok(wide.tables[1] > wide.prose);
  await toggle.click();
  const [full] = await measure();
  assert.ok(full.prose >= full.width - 40);
  assert.deepEqual(full.cards, wide.cards);
  await page.reload();
  await page.locator('.md-prose p').first().waitFor();
  assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
  await toggle.click();
  await page.getByLabel('Open this page in a new pane beside').click();
  await page.locator('.pane-body').nth(1).waitFor();
  const [left, right] = await measure();
  await page.setViewportSize({ width: 1880, height: 1050 });
  const resized = await measure();
  await page.setViewportSize({ width: 1170, height: 1050 });
  const narrow = await measure();
  // The two-column row stacks only on the narrower side of the same window.
  assert.deepEqual(narrow.map(pane => pane.columns[0].rows).sort(), [1, 2]);
  for (const pane of [wide, full, left, right, ...resized, ...narrow]) {
    assert.equal(pane.overflow, 0);
    assert.ok(pane.aligned);
    for (const gap of [pane.titleGap, pane.subtitleGap, pane.bodyGap]) {
      assert.ok(gap >= 0 && gap < pane.paragraphGap);
    }
    assert.ok(pane.sectionGap > pane.paragraphGap);
    assert.ok(Math.abs(pane.prose + 2 * pane.left - pane.width) < 1);
    assert.ok(pane.cards.every(width => Math.abs(width - (pane.width - 24)) < 1));
    for (const grid of pane.columns) {
      assert.ok(Math.abs(grid.width - (pane.width - 24)) < 1);
      assert.ok(Math.abs(grid.cellSpan - grid.width) < 1);
      const stackAt = grid.count === 2 ? 440 : 580;
      assert.equal(grid.rows, pane.width <= stackAt ? grid.count : 1);
    }
  }
  for (const pane of [left, right, ...resized, ...narrow]) {
    assert.ok(Math.abs(pane.prose - Math.min(pane.width - 38, wide.prose)) < 1);
  }
});
