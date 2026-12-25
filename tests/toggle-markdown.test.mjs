import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import JSZip from 'jszip';

test('toggle Markdown keeps nested layouts, tabs and literal code through export', async t => {
  const server = await createServer({
    configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { splitMarkdownIntoBlocks: split, importMarkdownToBlocks, exportPageToMarkdown, exportPortablePage } =
    await server.ssrLoadModule('/src/mermaid/markdown.ts');
  const source = [
    'Before', '<!-- toggle: Check your answer -->', 'Why?',
    '<!-- columns: 40,60 -->', 'Left', '<!-- col -->',
    '<!-- toggle: Animation -->', '<!-- columns -->', 'A', '<!-- col -->', 'B', '<!-- /columns -->',
    '```mermaid', 'flowchart LR', 'A[Observe] --> B[Act]', '```',
    '<!-- sketch-tab: Photograph -->', '```excalidraw',
    '{"elements":[{"id":"sky","type":"image","fileId":"photo","width":64,"height":64}]}', '```',
    '<!-- scene-tab: A cube -->', '```scene', '{"objects":[{"id":"cube","type":"box"}]}', '```',
    '<!-- /toggle -->', '<!-- /columns -->', 'After the columns', '<!-- /toggle -->', 'After',
  ].join('\n');
  const page = { id: 'lesson', title: 'Lesson', blocks: split(source) };
  page.blocks[1].title = 'Look A --> B & C';
  const md = exportPageToMarkdown(page, {}, { includeStyles: false, includeLayoutComments: true });
  for (const blocks of [page.blocks, importMarkdownToBlocks(md, 'Fallback').blocks]) {
    assert.equal(blocks.length, 3);
    assert.equal(blocks[0].content, 'Before');
    assert.equal(blocks[2].content, 'After');
    const toggle = blocks[1];
    assert.equal(toggle.title, 'Look A --> B & C');
    const [why, row, after] = toggle.blocks;
    assert.equal(why.content, 'Why?');
    assert.equal(after.content, 'After the columns');
    assert.deepEqual(row.ratios, [.4, .6]);
    assert.equal(row.columns[0][0].content, 'Left');
    const nested = row.columns[1][0];
    assert.equal(nested.title, 'Animation');
    assert.equal(nested.blocks[0].columns[1][0].content, 'B');
    const canvas = nested.blocks[1];
    assert.equal(canvas.diagram.edges.length, 1);
    assert.deepEqual(canvas.tabs[0].sketch.fileIds, ['photo']);
    assert.equal(canvas.tabs[1].scene.objects[0].id, 'cube');
  }

  for (const text of [
    'A\n<!-- toggle: Unfinished -->\nB',
    '<!-- /toggle -->',
    '`<!-- toggle: Example -->` and `<!-- /toggle -->`',
    '````markdown\n<!-- toggle: Example -->\n```mermaid\nflowchart LR\nA --> B\n```\n<!-- /toggle -->\n````',
    '~~~\n<!-- toggle: Example -->\n<!-- /toggle -->\n~~~',
    '<!-- columns -->A<!-- col -->B<!-- col -->C<!-- col -->D<!-- /columns -->',
  ]) {
    assert.deepEqual(split(text).map(b => b.content), [text]);
  }
  assert.equal(split('<!-- columns -->A<!-- col -->B<!-- /columns -->')[0].columns[1][0].content, 'B');
  const portable = await exportPortablePage({
    ...page, blocks: split('<!-- toggle: A < B & C -->\nRead this\n<!-- /toggle -->'),
  }, {}, { includeStyles: false });
  const zip = await JSZip.loadAsync(await portable.arrayBuffer());
  assert.match(await zip.file('lesson.md').async('string'),
    /<details><summary>A &lt; B &amp; C<\/summary>\n\nRead this\n\n<\/details>/);
});

test('toggle placement uses the selected paragraph without splitting lists, tables or code', async t => {
  const server = await createServer({
    configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { insertToggleIntoBlocks } = await server.ssrLoadModule('/src/utils/insertToggle.ts');
  const answer = { id: 'why', type: 'toggle', title: 'Why?', blocks: [] };
  const place = (content, afterText, textOffset) => insertToggleIntoBlocks(
    [{ id: 'text', type: 'markdown', content }], answer, { afterBlockId: 'text', afterText, textOffset }
  );
  for (const [paragraph, phrase] of [
    ['A **fair** coin.\nTry again.', 'A fair coin.'],
    ['- First\n- Second', 'First'],
    ['| Day | Price |\n| --- | --- |\n| Monday | 5 |', 'Price'],
    ['```js\nconst a = 1;\n\nreturn a;\n```', 'const a'],
  ]) {
    const [before, inserted, after] = place(paragraph + '\n\nContinue.', phrase);
    assert.equal(before.id, 'text');
    assert.equal(before.content, paragraph);
    assert.equal(inserted, answer);
    assert.equal(after.content, 'Continue.');
  }
  assert.throws(() => place('a **fair coin**\n\na fair coin', 'a fair coin'), /unique paragraph/);
  assert.throws(() => place('other words', 'a fair coin'), /unique paragraph/);
  const repeated = 'Twice.\n\nTwice.';
  assert.deepEqual(place(repeated, 'Twice', 8).map(b => b.id), ['text', 'why']);

  // A second answer still lands after its own paragraph, wherever the first one moved it.
  const source = 'One.\n\nTwo.\n\nThree.';
  const next = { ...answer, id: 'next' };
  for (const [phrase, order] of [['Two', ['text', 'why', 'why-tail', 'next', 'next-tail']], ['One', ['text', 'next', 'why', 'why-tail']]]) {
    const blocks = insertToggleIntoBlocks(place(source, 'One'), next,
      { afterBlockId: 'text', afterText: phrase, textOffset: source.indexOf(phrase) });
    assert.deepEqual(blocks.map(b => b.id), order);
  }
  assert.throws(() => insertToggleIntoBlocks(place('One.\n\nTwice.\n\nTwice.', 'One'), next,
    { afterBlockId: 'text', afterText: 'Twice' }), /unique paragraph/);
});
