import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

test('actor nodes round-trip with their labels, colors and drill targets', async (t) => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
  t.after(() => server.close());
  const { parseMermaidToDiagram } = await server.ssrLoadModule('/src/mermaid/parser.ts');
  const { serializeDiagramToMermaid } = await server.ssrLoadModule('/src/mermaid/serializer.ts');
  const { renderDiagramToSvgString } = await server.ssrLoadModule('/src/utils/diagramExport.ts');
  const source = 'flowchart LR\nU["Employee"]:::teal --> A["Service"]\n%% @actor U\n%% @drill U pg-example';
  const { diagram, warnings } = parseMermaidToDiagram(source);
  assert.deepEqual(warnings, []);
  assert.deepEqual(diagram.nodes.map(node => node.shape), ['actor', 'rect']);
  const saved = serializeDiagramToMermaid(diagram, { includePositions: true });
  assert.match(saved, /%% @actor U/);
  const actor = parseMermaidToDiagram(saved).diagram.nodes[0];
  assert.equal(actor.shape, 'actor');
  assert.equal(actor.color, 'teal');
  assert.equal(actor.drillDownPageId, 'pg-example');
  assert.equal(actor.label, 'Employee');
  assert.match(renderDiagramToSvgString(diagram).svg, /M17 7a5/);
});
