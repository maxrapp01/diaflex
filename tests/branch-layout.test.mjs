import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';

test('a shortcut past a review step has room for its edge and label', async t => {
  const server = await createServer({
    configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { parseMermaidToDiagram } = await server.ssrLoadModule('/src/mermaid/parser.ts');
  const lesson = await readFile(new URL('../examples/checkout.md', import.meta.url), 'utf8');
  const source = lesson.split('```mermaid')[1].split('```')[0];
  for (const dir of ['LR', 'RL', 'TD', 'BT']) {
    const { diagram, warnings } = parseMermaidToDiagram(source.replace('flowchart LR', 'flowchart ' + dir));
    assert.deepEqual(warnings, []);
    const { Test, Pay, Review } = Object.fromEntries(diagram.nodes.map(n => [n.id, n]));
    const horizontal = dir === 'LR' || dir === 'RL';
    const cross = horizontal ? 'y' : 'x';
    const center = n => n[cross] + (horizontal ? n.height : n.width) / 2;
    assert.equal(center(Test), center(Pay));
    assert.ok(Review[cross] > center(Test) + 24, dir);
  }
});
