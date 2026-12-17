import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { checkPage } from '../scripts/pageTools.mjs';

test('a fresh checkout connects, answers a capture and reopens it from disk', { timeout: 90000 }, async t => {
  // Exercise the real plugins and CLI without sharing the reader's data, tabs or inbox.
  const root = await realpath(await mkdtemp(join(tmpdir(), 'diaflex test ')));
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
  const cli = (args, { input = '', url = '' } = {}) => new Promise((accept, reject) => {
    const child = execFile(process.execPath, ['scripts/diaflex.mjs', ...args], {
      cwd: root, timeout: 25000,
      env: { ...process.env, DIAFLEX_URL: url, CLAUDE_CODE_SESSION_ID: '', CODEX_SESSION_ID: '',
        CODEX_THREAD_ID: '', DIAFLEX_SESSION_ID: 'first-run' },
    }, (error, stdout) => {
      if (error) return reject(new Error(stdout || error.message));
      try { accept(JSON.parse(stdout)); } catch (e) { reject(e); }
    });
    child.stdin.end(input);
  });
  await assert.rejects(cli(['health']), /pnpm dev/);
  server = await createServer({
    root, cacheDir: join(root, '.vite'), configFile: join(root, 'vite.config.ts'),
    server: { host: '127.0.0.1', port: 0, fs: { allow: [root, resolve('node_modules')] } },
  });
  await server.listen();
  const url = server.resolvedUrls.local[0];
  assert.deepEqual((await cli(['health'])).result, { connectedTabs: 0, url });
  await assert.rejects(cli(['tree']), /No Diaflex tab connected/);
  for (const endpoint of ['health', 'storage/library']) {
    const res = await fetch(url + '__diaflex/' + endpoint, { headers: { Origin: 'http://localhost:9000' } });
    assert.equal(res.status, 403);
  }

  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url);
  await page.locator('.ai-link-pill.is-here').waitFor();
  assert.equal((await cli(['health'], { url })).result.connectedTabs, 1);
  const pages = (await cli(['pages'])).result.pages;
  const full = await page.evaluate(ids => ids.map(id => window.diaflex.getPage(id)), pages.map(p => p.id));
  for (const p of full) assert.deepEqual(checkPage(p, pages).problems, [], p.title);
  assert.match(full.find(p => p.id === 'pg-order').blocks[1].mermaid, /Orders team/);
  await assert.rejects(cli(['create', '--title', 'Empty']), /nonempty Markdown/);
  const sample = (await cli(['create', '--title', 'Checkout', '--file', 'examples/checkout.md'])).result;
  const example = (await cli(['page', sample.pageId])).result.blocks;
  assert.deepEqual(example.map(b => b.type), ['markdown', 'diagram', 'markdown']);
  assert.match(example[1].mermaid, /@legend orange Needs approval/);
  assert.equal((await cli(['mappings'])).result[0].title, 'Mappings');
  assert.equal((await cli(['notes-index'])).next, 1);
  const note = await cli(['add-note', '--title', 'Risk score', '--cue', 'When is review required?'],
    { input: 'In this example, a score of 70 needs review.' });
  assert.deepEqual(note.warnings, []);
  assert.equal((await cli(['notes-index'])).next, 2);
  assert.equal((await cli(['context', '--brief'])).result.activePage.title, 'Order Platform');

  // A text selection and Send should work without any agent-specific listener.
  await page.getByText('Try three branches.', { exact: true }).evaluate(el => {
    window.getSelection().selectAllChildren(el);
  });
  await page.keyboard.press('Space');
  const question = 'Which order needs review?';
  await page.locator('.ask-popup textarea').fill(question);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await page.locator('.ask-popup').waitFor({ state: 'detached' });
  await page.keyboard.press('n');
  await page.getByText('No chat listening.', { exact: true }).waitFor();
  const [capture] = (await cli(['inbox'])).batches[0].notes;
  assert.equal(capture.question, question);
  assert.equal(capture.text, 'Try three branches.');
  assert.equal(capture.where.pageId, 'pg-order');
  assert.deepEqual((await cli(['inbox'])).batches, []);

  const title = 'Review threshold';
  const markdown = ['```mermaid', 'flowchart LR', 'A[Score 70] --> B[Fraud review]:::blue', '```',
    '', 'The automatic path requires a score below 70.'].join('\n');
  const { pageId, blockIds } = (await cli(['create', '--title', title, '--parent', capture.where.pageId],
    { input: markdown })).result;
  assert.doesNotMatch((await cli(['page', pageId])).result.blocks[0].mermaid, /Orders team/);
  assert.deepEqual((await cli(['check', pageId, '--parent', capture.where.pageId])).problems, []);
  const png = join(root, 'answer.png');
  const target = ['--page', pageId, '--block', blockIds[0], '--tab', 'main'];
  assert.equal((await cli(['render', png, ...target])).blockType, 'diagram');
  assert.equal((await readFile(png)).toString('ascii', 1, 4), 'PNG');
  assert.equal((await cli(['context', '--brief'], { url })).result.activePage.title, 'Order Platform');
  await cli(['done', capture.id, '--page-id', pageId, '--block', blockIds[0], '--tab', 'main']);
  await page.getByRole('button', { name: 'History (1)' }).click();
  await page.getByRole('button', { name: 'Open answer · ' + title }).click();
  await page.locator('[data-node-id="B"]').waitFor();
  await t.waitFor(async () => {
    const saved = await (await fetch(url + '__diaflex/storage/workspace')).json();
    assert.equal(saved.state.pages[pageId]?.title, title);
  });
  await page.close();
  const fresh = await browser.newPage();
  await fresh.goto(url);
  await fresh.locator('.ai-link-pill.is-here').waitFor();
  assert.equal((await cli(['page', pageId])).result.title, title);
  assert.equal((await cli(['notes-index'])).next, 2);
  // A chat without a shell can supply the same Markdown for the reader to paste.
  await fresh.getByRole('button', { name: 'Create new root page' }).click();
  await fresh.locator('.md-textarea').fill(markdown);
  await fresh.locator('.md-textarea').press('Escape');
  await fresh.locator('.pane-shell.is-active [data-node-id="B"]').waitFor();
  assert.deepEqual(errors, []);
});
