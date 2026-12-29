import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

test('disclosures wrap and unwrap blocks, nest, and remember each pane independently', async t => {
  const server = await createServer({
    configFile: false, cacheDir: 'node_modules/.vite-toggle-test',
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  t.after(() => server.close());
  await server.listen();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1400, height: 850 } });
  page.setDefaultTimeout(6000);
  page.setDefaultNavigationTimeout(30000);
  await page.addInitScript(() => {
    if (localStorage.getItem('diaflex.workspace.v3')) return;
    const sample = {
      id: 'sample', title: 'Under uncertainty', parentId: null, order: 0, updatedAt: 1,
      blocks: [
        { id: 'question', type: 'markdown', content: '## Is this coin rigged?\n\nI see heads. How much should I change my mind?' },
        { id: 'clue', type: 'markdown', content: 'One coin has two heads and the other has a head and a tail.' },
        { id: 'next', type: 'markdown', content: '## The second flip\n\nWhat happens if I flip the same coin again?' },
      ],
    };
    localStorage.setItem('diaflex.workspace.v3', JSON.stringify({
      pages: { sample }, panes: [{ id: 'a', pageId: 'sample' }], layoutMode: 'single', shelf: [],
    }));
  });
  await page.goto(server.resolvedUrls.local[0]);
  const edit = page.getByRole('button', { name: 'Edit', exact: true });
  const view = page.getByRole('button', { name: 'View', exact: true });
  const clue = page.locator('[data-block-id="clue"]');
  const title = page.getByLabel('Toggle title');
  const name = async label => {
    await title.fill(label);
    await title.press('Enter');
  };
  await edit.click();
  await clue.hover();
  await clue.getByLabel('Wrap in toggle').click();
  await name('Why does seeing heads matter?');
  const disclosure = page.locator('.toggle-summary').first();
  await clue.getByRole('button', { name: 'Collapse section' }).click();
  assert.equal(await disclosure.getAttribute('aria-expanded'), 'false');
  await disclosure.click();
  assert.equal(await disclosure.getAttribute('aria-expanded'), 'true');
  assert.equal(await page.locator('.toggle-content [data-block-id="clue"]').count(), 1);
  await page.getByLabel('Rename toggle').click();
  await title.fill('Discard this title');
  await title.press('Escape');
  assert.equal(await disclosure.innerText(), 'Why does seeing heads matter?');

  await page.getByLabel('Add inside toggle').click();
  await page.locator('.study-popover').getByText('Add Toggle').click();
  await name('Count the faces');
  await page.locator('.toggle-content').first().getByLabel('Add inside toggle').click();
  await page.locator('.study-popover').getByText('Add Text').click();
  await page.locator('.md-textarea').fill('There are three faces showing heads. Two belong to the trick coin.');
  await page.locator('.md-textarea').press('Escape');
  await view.click();
  await disclosure.press('Space');
  assert.equal(await disclosure.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.locator('.capture-overlay').count(), 0);
  await disclosure.press('Enter');
  await page.locator('.pane-body').getByText('There are three faces', { exact: false }).waitFor();
  const nested = page.getByRole('button', { name: 'Count the faces' });
  await page.locator('.toggle-content .toggle-content .toggle-guide').click();
  assert.equal(await nested.getAttribute('aria-expanded'), 'false');
  assert.equal(await disclosure.getAttribute('aria-expanded'), 'true');
  await nested.click();
  await page.getByLabel('Open this page in a new pane beside').click();
  await page.locator('.pane-body').nth(1).waitFor();
  const state = () => page.locator('.pane-body').evaluateAll(panes =>
    panes.map(p => p.querySelector('.toggle-summary').ariaExpanded).sort());
  assert.deepEqual(await state(), ['false', 'true']);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('diaflex.workspace.v3')).panes.length === 2);
  await page.reload();
  await page.locator('.pane-body').nth(1).locator('.toggle-summary').first().waitFor();
  assert.deepEqual(await state(), ['false', 'true']);

  await edit.click();
  const original = page.locator('[data-pane-id="a"]');
  await original.getByLabel('Unwrap toggle').first().click();
  await original.locator('.pane-body > .block-list > [data-block-id="clue"]').waitFor();
  assert.equal(await original.locator('.toggle-summary').count(), 1);
  await original.locator('.add-block-row').getByText('Add Toggle').click();
  await name('More examples');
  await original.getByRole('button', { name: 'More examples' }).waitFor();
});
