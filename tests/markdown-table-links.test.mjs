import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

test('table links stay in one cell during rendering and editing', async t => {
  const server = await createServer({
    configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { markdownToHtml } = await server.ssrLoadModule('/src/utils/markdownRender.ts');
  const { findTables, sanitizeCell, splitTableRow, updateTable } = await server.ssrLoadModule('/src/utils/markdownTable.ts');
  const link = '**[[pg-6132565a|Active inference]]**';
  const source = ['| [[Index|Topic]] | Question |', '| --- | --- |', '| ' + link + ' | Why? |'].join('\n');
  const render = md => markdownToHtml(md, { resolvePage: id => ({ id, title: id }) });
  assert.match(render(source), /<strong><a class="md-page-link" href="#page:pg-6132565a">Active inference<\/a><\/strong><\/td><td>Why\?/);
  const [table] = findTables(source);
  assert.deepEqual(table.header, ['[[Index|Topic]]', 'Question']);
  assert.deepEqual(table.rows, [[link, 'Why?']]);
  const edited = updateTable(source, 0, t => { t.rows[0][1] = sanitizeCell('[[A|One]] and [[B|Two]] | extra'); });
  assert.equal(findTables(edited)[0].rows[0][1], '[[A|One]] and [[B|Two]] \\| extra');
  assert.match(render(edited), /href="#page:B">Two<\/a> \| extra/);
  assert.deepEqual(splitTableRow('| `a|b` | x\\|y | [[unfinished | last |'), ['`a|b`', 'x\\|y', '[[unfinished', 'last']);
  assert.deepEqual(splitTableRow('[A|B](https://example.org) | C'), ['[A|B](https://example.org)', 'C']);
});
