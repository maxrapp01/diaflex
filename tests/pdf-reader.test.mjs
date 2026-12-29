import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

test('split PDF reader paints revisited pages and selects text at the printed position', async t => {
  const server = await createServer({
    configFile: false, cacheDir: 'node_modules/.vite-pdf-test',
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  t.after(() => server.close());
  await server.listen();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1434, height: 900 }, deviceScaleFactor: 2.4 });
  page.setDefaultTimeout(8000);
  page.setDefaultNavigationTimeout(30000);
  // One line of real text per sheet makes the bounds of the printed ink unambiguous.
  const lines = Array.from({ length: 12 }, (_, i) => 'Measure the gap on page ' + (i + 1));
  await page.setContent('<style>body{margin:0}div{font:32px monospace;break-before:page;padding:60px}</style>' +
    lines.map(line => '<div>' + line + '</div>').join(''));
  const pdf = await page.pdf({ format: 'Letter' });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => window.diaflex?.openPdf !== undefined);
  await page.evaluate(dataBase64 => window.diaflex.openPdf({ dataBase64, fileName: 'test.pdf' }), pdf.toString('base64'));
  await page.locator('.pdf-notes-btn').click();
  await page.locator('.pane-shell').nth(1).waitFor();
  const sheet = n => page.locator('[data-pdf-page="' + n + '"]');
  const visit = async n => {
    await sheet(n).evaluate(el => el.scrollIntoView({ block: 'start' }));
    await sheet(n).locator('.pdf-text-layer').getByText(lines[n - 1], { exact: true }).waitFor();
  };
  await visit(9);
  const fitWidth = (await sheet(9).boundingBox()).width;
  await visit(2);
  await page.locator('.pdf-pane-root').getByLabel('Zoom in', { exact: true }).click();
  await t.waitFor(async () => assert.ok((await sheet(9).boundingBox()).width > fitWidth));
  // Fractional browser zoom must not stretch a rounded bitmap across the page.
  await t.waitFor(async () => {
    const sizes = await sheet(2).locator('.pdf-page-canvas').evaluate(canvas => {
      const { width, height } = canvas.getBoundingClientRect();
      return [[canvas.width, canvas.height], [Math.round(width * devicePixelRatio), Math.round(height * devicePixelRatio)]];
    });
    assert.deepEqual(sizes[0], sizes[1]);
  });
  await page.locator('.pdf-zoom-pill').click();
  await t.waitFor(async () => assert.equal((await sheet(9).boundingBox()).width, fitWidth));
  await visit(9);

  // Drag over the ink itself, independent of the invisible selection spans.
  const ink = await sheet(9).locator('canvas.pdf-page-canvas').evaluate(canvas => {
    const { width, height } = canvas;
    const rect = canvas.getBoundingClientRect();
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
    let left = width, right = 0, top = height, bottom = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] < 128 || pixels[i] > 100) continue;
      const x = (i / 4) % width, y = Math.floor(i / 4 / width);
      left = Math.min(x, left);
      right = Math.max(x, right);
      top = Math.min(y, top);
      bottom = Math.max(y, bottom);
    }
    return {
      left: rect.left + left * rect.width / width,
      right: rect.left + right * rect.width / width,
      y: rect.top + (top + bottom) / 2 * rect.height / height,
    };
  });
  assert.ok(ink.right > ink.left, 'page 9 should have visible ink after returning to fit width');
  await page.mouse.move(ink.left, ink.y);
  await page.mouse.down();
  const word = 'Measure';
  const wordWidth = (ink.right - ink.left) * word.length / lines[8].length;
  await page.mouse.move(ink.left + wordWidth, ink.y, { steps: 12 });
  await page.mouse.up();
  assert.equal(await page.evaluate(() => getSelection().toString().trim()), word);
  await page.waitForFunction(expected =>
    window.diaflex.getContext().openPanes.find(pane => pane.pdf)?.pdf.selectedText === expected, word);
  // Inspect the copy payload without changing the reader's system clipboard.
  const copied = await page.evaluate(() => {
    const clipboardData = new DataTransfer();
    const event = new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData });
    getSelection().anchorNode.parentElement.dispatchEvent(event);
    return { plain: clipboardData.getData('text/plain'), html: clipboardData.getData('text/html') };
  });
  assert.deepEqual(copied, { plain: word, html: '' });
});
