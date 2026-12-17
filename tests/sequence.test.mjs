import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

test('sequence order, lifelines, repeated calls, drill targets and export', async (t) => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
  t.after(() => server.close());
  const { parseMermaidToDiagram } = await server.ssrLoadModule('/src/mermaid/parser.ts');
  const { serializeDiagramToMermaid } = await server.ssrLoadModule('/src/mermaid/serializer.ts');
  const { renderDiagramToSvgString } = await server.ssrLoadModule('/src/utils/diagramExport.ts');
  const { importMarkdownToBlocks } = await server.ssrLoadModule('/src/mermaid/markdown.ts');
  const { sequenceGeometry } = await server.ssrLoadModule('/src/mermaid/sequence.ts');
  const source = `sequenceDiagram
    autonumber
    actor A as Ada
    participant B as Assistant
    A->>B: Where?
    B->>B: Read
    B-->>A: Here
    A->>B: Why?#59;
    %% @drill B pg-lookup
    %% @participantColor B teal`;
  const { diagram, warnings } = parseMermaidToDiagram(source);
  assert.deepEqual(warnings, []);
  assert.equal(diagram.nodes[0].shape, 'actor');
  assert.equal(diagram.nodes[1].color, 'teal');
  assert.equal(diagram.nodes[1].drillDownPageId, 'pg-lookup');
  const geom = sequenceGeometry(diagram);
  assert.equal(geom.messages.size, 4);
  const paths = [...geom.messages.values()];
  assert.match(paths[1].d, /v 28/);
  assert.ok(paths[1].midY < paths[2].midY);
  assert.equal(paths[3].label, '4. Why?;');
  assert.equal(paths[2].label, '3. Here');
  diagram.nodes[0].x = 100;
  const svg = renderDiagramToSvgString(diagram).svg;
  assert.ok(svg.includes('3. Here'));
  assert.ok(svg.includes(sequenceGeometry(diagram).lifelines));
  const saved = serializeDiagramToMermaid(diagram, { includePositions: true });
  const restored = importMarkdownToBlocks('```mermaid\n' + saved + '\n```', 'Example').blocks[0].diagram;
  assert.deepEqual(restored.nodes, diagram.nodes);
  assert.deepEqual(restored.edges, diagram.edges);
  assert.equal(restored.sequence.autonumber, true);
  const unsupported = 'sequenceDiagram\nA->>B: Hey\nloop repeat\nend';
  assert.equal(importMarkdownToBlocks(unsupported, 'Example').blocks[0].content, unsupported);
});
