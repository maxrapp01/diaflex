import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, cp, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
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
  const map = (await cli(['mappings'])).result;
  assert.match(map.lines[0], /^Mappings \[pg-/);
  const { hits } = (await cli(['find', 'api gateway'])).result;
  assert.equal(hits[0].pageId, 'pg-api-gw');
  assert.ok(hits.some(h => h.kind === 'concept' && h.pageId === 'pg-order' && h.nodeId));
  const begin = await cli(['start']);
  const reading = begin.reader.panes.find(p => p.active);
  assert.equal(reading.page, 'Order Platform');
  assert.ok(reading.onScreen.length);
  for (const guide of Object.values(begin.guides)) for (const file of guide.match(/[\w./-]+\.md/g)) {
    await access(new URL('../' + file, import.meta.url));
  }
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

  // A formatted selection can receive a collapsed answer in the middle of its Markdown block.
  const intro = 'A **fair coin** can land either way.';
  const tail = 'What happens on the next flip?';
  const lesson = (await cli(['create', '--title', 'Coins', '--reveal'], { input: intro + '\n\n' + tail })).result;
  await page.locator('.md-prose p').filter({ hasText: 'fair coin' }).evaluate(el => {
    window.getSelection().selectAllChildren(el);
  });
  await page.keyboard.press('Space');
  const ask = page.locator('.ask-popup');
  await ask.getByRole('button', { name: 'Write', exact: true }).click();
  await ask.getByRole('button', { name: 'Toggle', exact: true }).click();
  await ask.getByRole('button', { name: 'Send', exact: true }).click();
  await ask.waitFor({ state: 'detached' });
  const [picked] = (await cli(['inbox'])).batches[0].notes;
  assert.equal(picked.intent, 'write/toggle');
  assert.equal(picked.text, 'A fair coin can land either way.');
  const explanation = 'Both outcomes have the same probability.';
  const toggle = (await cli(['toggle', picked.id, '--title', 'What if?'], { input: explanation })).result;
  const blocks = (await cli(['page', lesson.pageId])).result.blocks;
  assert.deepEqual(blocks.map(b => b.type), ['markdown', 'toggle', 'markdown']);
  assert.equal(blocks[0].id, lesson.blockIds[0]);
  assert.equal(blocks[0].content, intro);
  assert.equal(blocks[1].id, toggle.blockId);
  assert.equal(blocks[2].content, tail);
  const summary = page.locator('.toggle-summary').filter({ hasText: 'What if?' });
  assert.equal(await summary.getAttribute('aria-expanded'), 'false');
  await cli(['done', picked.id, '--page-id', lesson.pageId, '--block', toggle.blockId]);
  await page.keyboard.press('n');
  await page.getByRole('button', { name: 'History (2)' }).click();
  await page.getByRole('button', { name: 'Open answer · Coins' }).click();
  await page.getByText(explanation, { exact: true }).waitFor();
  assert.equal(await summary.getAttribute('aria-expanded'), 'true');

  // Space twice asks with nothing selected. What was on screen travels along as context.
  await page.keyboard.press('Space');
  await page.locator('.capture-overlay').waitFor();
  await page.keyboard.press('Space');
  await page.locator('.capture-overlay').waitFor({ state: 'detached' });
  const free = page.getByRole('dialog', { name: 'Ask anything' });
  const input = free.locator('textarea');
  assert.equal(await input.inputValue(), '');
  assert.equal(await free.getByRole('button', { name: 'Send', exact: true }).isDisabled(), true);
  await input.press('Enter');
  assert.equal(await free.isVisible(), true);
  await free.getByRole('button', { name: 'Sketch', exact: true }).click();
  assert.equal(await free.getByRole('button', { name: 'Nest', exact: true }).count(), 0);
  await free.getByRole('button', { name: 'Auto', exact: true }).click();
  await input.fill('I am lost, try another way');
  await input.press('Enter');
  await free.waitFor({ state: 'detached' });
  const [followUp] = (await cli(['inbox'])).batches[0].notes;
  assert.equal(followUp.capture, 'page');
  assert.equal(followUp.question, 'I am lost, try another way');
  assert.equal(followUp.where.pageId, lesson.pageId);
  assert.equal(followUp.where.blockId, undefined);
  assert.equal(followUp.image, undefined);
  assert.ok(followUp.where.onScreen.some(b => b.blockId === lesson.blockIds[0]));
  const seen = (await cli(['note', followUp.id, '--source'])).blocks;
  assert.ok(seen.some(b => b.content === intro));
  await cli(['done', followUp.id, '--page-id', lesson.pageId]);

  // On a long page the agent learns which part was on screen, including closed toggles.
  const filler = n => 'Filler ' + n + '. ' + 'More words to read. '.repeat(40);
  const long = [1, 2, 3, 4].flatMap(n => ['## Section ' + n, ...Array.from({ length: 6 }, (_, i) => filler(n + '.' + i))]).join('\n\n')
    + '\n\n<!-- toggle: Why? -->\n\nHidden reason.\n\n<!-- /toggle -->';
  await cli(['create', '--title', 'Long lesson', '--reveal'], { input: long });
  const askAt = async heading => {
    await page.getByRole('heading', { name: heading, exact: true }).evaluate(el => el.scrollIntoView({ block: 'start' }));
    await page.keyboard.press('Space');
    await page.keyboard.press('Space');
    await input.fill('Lost here');
    await input.press('Enter');
    await free.waitFor({ state: 'detached' });
    return (await cli(['inbox'])).batches[0].notes[0].where.onScreen;
  };
  const third = await askAt('Section 3');
  assert.equal(third[0].title, 'Section 3');
  assert.match(third[0].text, /Filler 3\.0/);
  assert.doesNotMatch(third[0].text, /Filler 1\./);
  const toggleRow = page.locator('.toggle-summary').filter({ hasText: 'Why?' });
  await toggleRow.evaluate(el => el.scrollIntoView({ block: 'end' }));
  await page.keyboard.press('Space');
  await page.keyboard.press('Space');
  await input.fill('What is in there?');
  await input.press('Enter');
  await free.waitFor({ state: 'detached' });
  const end = (await cli(['inbox'])).batches[0].notes[0].where.onScreen;
  assert.deepEqual(end.map(b => [b.blockType, b.title]), [['markdown', 'Section 4'], ['toggle', 'Why?']]);
  await cli(['cmd', 'openPage', JSON.stringify({ ref: lesson.pageId })]);
  await page.getByText(tail, { exact: true }).waitFor();

  // Space after clicking a toggle starts a capture, and a closed toggle can be what the question is about.
  if (await summary.getAttribute('aria-expanded') === 'false') await summary.click();
  await summary.click();
  assert.equal(await summary.getAttribute('aria-expanded'), 'false');
  await page.keyboard.press('Space');
  await page.locator('.capture-overlay').waitFor();
  const row = await summary.boundingBox();
  await page.mouse.click(row.x + 30, row.y + row.height / 2);
  await page.getByRole('button', { name: 'Remove pick 1' }).waitFor();
  await page.keyboard.press('Space');
  const about = page.getByRole('dialog', { name: 'Ask about this capture' });
  await about.locator('textarea').fill('Why?');
  await about.getByRole('button', { name: 'Send', exact: true }).click();
  await about.waitFor({ state: 'detached' });
  const [folded] = (await cli(['inbox'])).batches[0].notes;
  assert.equal(folded.where.blockId, toggle.blockId);
  await cli(['toggle', folded.id, '--title', 'And then?'], { input: 'After it.' });
  assert.deepEqual((await cli(['page', lesson.pageId])).result.blocks.map(b => b.title), [undefined, 'What if?', 'And then?', undefined]);

  // A highlight across blocks belongs to the last one it touches, and a toggle answer lands there.
  await page.evaluate(([from, to]) => {
    const p = text => [...document.querySelectorAll('.pane-shell.is-active .md-prose p')].find(el => el.textContent.includes(text));
    window.getSelection().setBaseAndExtent(p(from), 0, p(to), p(to).childNodes.length);
  }, ['fair coin', tail]);
  await page.keyboard.press('Space');
  await ask.locator('textarea').fill('How do these connect?');
  await ask.getByRole('button', { name: 'Send', exact: true }).click();
  await ask.waitFor({ state: 'detached' });
  const [across] = (await cli(['inbox'])).batches[0].notes;
  assert.equal(across.where.blockId, blocks[2].id);
  assert.match(across.where.alsoCovers.join(), new RegExp(lesson.blockIds[0]));
  await cli(['toggle', across.id, '--title', 'The link'], { input: 'They are the same coin.' });
  assert.equal((await cli(['page', lesson.pageId])).result.blocks.at(-1).title, 'The link');

  // An agent never replaces words the reader is typing, and changing one phrase keeps them.
  await page.evaluate(() => window.getSelection().removeAllRanges());
  await page.locator('.mode-btn[title^="Edit"]').click();
  await page.locator('.md-prose p').filter({ hasText: 'fair coin' }).click();
  const editor = page.locator('.md-textarea');
  await editor.press('End');
  await page.keyboard.type(' Mine.');
  const typing = { pageRef: lesson.pageId, blockId: lesson.blockIds[0], content: 'Replaced' };
  await assert.rejects(cli(['cmd', 'updateMarkdown', JSON.stringify(typing)]), /reader is typing/);
  await cli(['edit', '--page', lesson.pageId, '--block', lesson.blockIds[0], '--old', 'either way', '--new', 'both ways']);
  assert.match(await editor.inputValue(), /both ways.*Mine\./);
  await cli(['edit', '--page', lesson.pageId, '--block', lesson.blockIds[0], '--old', ' Mine.', '--new', '']);
  await cli(['edit', '--page', lesson.pageId, '--block', lesson.blockIds[0], '--old', 'both ways', '--new', 'either way']);
  await editor.press('Escape');
  await page.locator('.mode-btn[title^="View"]').click();

  // Escape closes the notes panel straight after it opens.
  await page.keyboard.press('n');
  await page.locator('.notes-panel').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.notes-panel').waitFor({ state: 'detached' });

  // Agent writes that used to lose work: a guessed delete, stale positions and repeated element IDs.
  const before = (await cli(['pages'])).result.pages.length;
  await assert.rejects(cli(['cmd', 'deletePage', '{"ref":""}']), /Supply ref/);
  await assert.rejects(cli(['cmd', 'deletePage', '{}']), /Supply ref/);
  assert.equal((await cli(['pages'])).result.pages.length, before);
  const draw = args => cli(['cmd', 'upsertDiagram', JSON.stringify({ pageRef: lesson.pageId, ...args })]);
  await assert.rejects(draw({}), /Supply mermaid/);
  const misnamed = { pageRef: lesson.pageId, blockId: lesson.blockIds[0], markdown: 'New' };
  for (const action of ['updateMarkdown', 'addMarkdown']) {
    await assert.rejects(cli(['cmd', action, JSON.stringify(misnamed)]), /Supply the Markdown/);
  }
  assert.equal((await cli(['page', lesson.pageId])).result.blocks[0].content, intro);
  const chain = 'A[One] --> B[Two]\nB --> C[Three]';
  const { blockId: flow } = (await draw({ mermaid: 'flowchart LR\n' + chain })).result;
  const spots = () => page.evaluate(([id, block]) => window.diaflex.getPage(id).blocks
    .find(b => b.id === block).mermaid.match(/@pos .+/g).map(l => l.match(/(-?[\d.]+),(-?[\d.]+)/).slice(1).map(Number)), [lesson.pageId, flow]);
  const wide = await spots();
  assert.ok(wide[2][0] - wide[0][0] > Math.abs(wide[2][1] - wide[0][1]));
  await draw({ blockId: flow, mermaid: 'flowchart TD\n' + chain });
  const tall = await spots();
  assert.ok(tall[2][1] - tall[0][1] > Math.abs(tall[2][0] - tall[0][0]));
  const box = { type: 'rectangle', width: 40, height: 40, y: 0 };
  const sketch = (await cli(['cmd', 'upsertSketch', JSON.stringify({ pageRef: lesson.pageId,
    elements: [{ ...box, id: 'same', x: 0 }, { ...box, id: 'same', x: 90 }] })])).result;
  assert.match(sketch.warnings.join(), /Repeated element IDs.*same/);

  // Ready-made pictures: a version 1 pack, one call to place two, arrows by readable ID.
  const shape = (id, extra) => ({ id, type: 'rectangle', x: 10, y: 10, width: 300, height: 150, angle: 0, strokeColor: '#000000',
    backgroundColor: 'transparent', fillStyle: 'hachure', strokeWidth: 1, strokeStyle: 'solid', roughness: 1, opacity: 100,
    seed: 1, version: 1, versionNonce: id.length, isDeleted: false, groupIds: [], ...extra });
  await writeFile(join(root, 'pack.excalidrawlib'), JSON.stringify({ type: 'excalidrawlib', version: 1,
    library: [[shape('one')], [shape('three', { type: 'ellipse' })]] }));
  assert.deepEqual((await cli(['import-library', './pack.excalidrawlib', '--list'])).result, ['1 pack 1', '2 pack 2']);
  await assert.rejects(cli(['import-library', './pack.excalidrawlib', '--items', 'nope']), /No item called nope|Command failed/);
  assert.equal((await cli(['import-library', './pack.excalidrawlib'])).result.added, 2);
  assert.equal((await cli(['import-library', './pack.excalidrawlib'])).result.added, 0);
  await assert.rejects(cli(['cmd', 'insertLibrary', JSON.stringify({ id: 'nope', pageRef: lesson.pageId })]), /pnpm diaflex library/);
  const placed = (await cli(['insert', 'pack 1=Web app', 'pack 2', '--page', lesson.pageId, '--title', 'Pictures'])).result;
  assert.deepEqual(placed.items.map(i => i.id), ['web-app', 'pack-2']);
  assert.equal(placed.items[1].width, 120);
  assert.ok(placed.items[1].x >= placed.items[0].x + placed.items[0].width + 100);
  const into = { pageRef: lesson.pageId, blockId: placed.blockId };
  await cli(['cmd', 'patchSketch', JSON.stringify({ ...into, add: [{ id: 'calls', type: 'arrow', start: 'web-app', end: 'pack-2' }] })]);
  // An agent can keep its own drawing and place it again by name.
  const own = (await cli(['cmd', 'upsertSketch', JSON.stringify({ pageRef: lesson.pageId, elements: [
    { ...box, id: 'chip', x: 0, width: 120, label: 'GPU' }, { ...box, id: 'stray', x: 300 }] })])).result;
  const save = ['save-item', 'gpu node', '--page', lesson.pageId, '--block', own.blockId, '--ids', 'chip'];
  assert.equal((await cli(save)).result.count, 2);
  await assert.rejects(cli(save), /already saved/);
  assert.equal((await cli([...save, '--replace'])).result.replaced, true);
  await assert.rejects(cli([...save.slice(0, -1), 'nope']), /No shape with ID nope/);
  const reused = (await cli(['insert', 'gpu node=Node 1', '--page', lesson.pageId])).result;
  assert.equal(reused.items[0].id, 'node-1');

  const again = (await cli(['insert', 'pack 2', '--page', lesson.pageId, '--block', placed.blockId])).result;
  assert.equal(again.items[0].id, 'pack-2-2');
  const drawn = (await cli(['page', lesson.pageId])).result.blocks.find(b => b.id === placed.blockId);
  assert.match(JSON.stringify(drawn), /"start":\{"id":"web-app"\},"end":\{"id":"pack-2"\}/);

  // Picking first still captures the picks, and Space then moves on to the question.
  await page.keyboard.press('Space');
  await page.locator('.capture-overlay').waitFor();
  const spot = await page.locator('.md-prose p').filter({ hasText: tail }).boundingBox();
  await page.mouse.click(spot.x + 20, spot.y + spot.height / 2);
  await page.getByRole('button', { name: 'Remove pick 1' }).waitFor();
  assert.equal(await page.getByRole('button', { name: /Just ask/ }).count(), 0);
  await page.keyboard.press('Space');
  await page.getByRole('dialog', { name: 'Ask about this capture' }).waitFor();
  await page.keyboard.press('Escape');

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
