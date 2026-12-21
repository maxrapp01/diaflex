import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const node = (id, x, y, width = 180, shape = 'rect') => ({ id, x, y, width, height: 86, shape });
const edge = (source, target, kind = 'solid') => ({ id: source + target, source, target, kind });

test('native edge placement and legends', async (t) => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
  t.after(() => server.close());
  const { routeEdges } = await server.ssrLoadModule('/src/utils/edgeRouting.ts');
  const { parseMermaidToDiagram } = await server.ssrLoadModule('/src/mermaid/parser.ts');
  const { serializeDiagramToMermaid } = await server.ssrLoadModule('/src/mermaid/serializer.ts');
  const { renderDiagramToSvgString } = await server.ssrLoadModule('/src/utils/diagramExport.ts');

  await t.test('a diagonal approaching a wide node keeps both straight connections centered', () => {
    const nodes = [node('A', 0, 0, 225), node('B', 0, 242, 225), node('C', 403, 0), node('D', 403, 242)];
    const paths = routeEdges(nodes, [edge('A', 'B', 'bidirectional'), edge('B', 'D'), edge('C', 'B', 'dashed')]);
    assert.equal(paths.get('AB').d, 'M 112.5 86 L 112.5 242');
    assert.equal(paths.get('BD').d, 'M 225 285 L 403 285');
    const { p2 } = paths.get('CB');
    assert.equal(p2.y, 242);
    assert.ok(p2.x > 112.5 && p2.x < 225);
  });

  await t.test('wide nodes in a column use their facing side for a horizontal fan', () => {
    const nodes = [node('A', 28, 128, 156), node('B', 280, 66, 184), node('C', 280, 140, 184), node('D', 280, 214, 184)];
    const paths = routeEdges(nodes.map(n => ({ ...n, height: 50 })), [edge('A', 'D'), edge('A', 'C'), edge('A', 'B')]);
    for (const { sp, tp } of paths.values()) assert.deepEqual([sp, tp], ['e', 'w']);
    assert.ok(paths.get('AB').p1.y < paths.get('AC').p1.y);
    assert.ok(paths.get('AC').p1.y < paths.get('AD').p1.y);
  });

  await t.test('incoming and outgoing contacts sort by the other node and update on movement', () => {
    const nodes = [node('A', 0, 0), node('B', 400, 120), node('C', 0, 240)];
    const edges = [edge('B', 'C'), edge('A', 'B')];
    const before = routeEdges(nodes, edges);
    assert.ok(before.get('AB').p2.y < before.get('BC').p1.y);
    nodes[0].y = 290;
    const after = routeEdges(nodes, edges);
    assert.ok(after.get('AB').p2.y > after.get('BC').p1.y);
    assert.deepEqual(after, routeEdges(nodes, edges.reverse()));
  });

  await t.test('same-direction, reciprocal and explicit contacts stay on the outline', () => {
    const nodes = [node('A', 0, 0, 180, 'circle'), node('B', 400, 0)];
    const paths = routeEdges(nodes, [edge('A', 'B'), edge('B', 'A')]);
    const { p1, p2 } = paths.get('AB');
    assert.ok(p1.y < paths.get('BA').p2.y);
    assert.equal(p1.y, p2.y);
    assert.ok(Math.abs(((p1.x - 90) / 90) ** 2 + ((p1.y - 43) / 43) ** 2 - 1) < 1e-8);
    const explicit = { ...edge('A', 'B'), sourcePort: 's', targetPort: 's' };
    const parallel = routeEdges(nodes, [explicit, { ...explicit, id: 'other' }]);
    assert.ok(parallel.get('AB').p1.x < parallel.get('other').p1.x);
    assert.equal(parallel.get('AB').p2.y, 86);
    assert.equal(routeEdges(nodes, [explicit]).get('AB').p1.y, 86);
  });

  await t.test('dependency is scoped to one dashed edge and has a plain Mermaid fallback', () => {
    const source = `flowchart LR
      A -.->|"event"| B
      %% @dependency
      A -.->|"needs search"| B
      B -->|"passage"| A
      B -.-> A`;
    const { diagram, warnings } = parseMermaidToDiagram(source);
    assert.deepEqual(warnings, []);
    assert.deepEqual(diagram.edges.map(e => e.kind), ['dashed', 'dependency', 'solid', 'dashed']);
    const saved = serializeDiagramToMermaid(diagram);
    assert.match(saved, /%% @dependency\n  A -\.->\|"needs search"\| B/);
    assert.deepEqual(parseMermaidToDiagram(saved).diagram.edges, diagram.edges);
    const plain = parseMermaidToDiagram(saved.replace('%% @dependency', '')).diagram;
    assert.equal(plain.edges[1].kind, 'dashed');
    const invalid = parseMermaidToDiagram('flowchart LR\n%% @dependency\nA --> B\nA -.-> C');
    assert.equal(invalid.warnings.length, 1);
    assert.deepEqual(invalid.diagram.edges.map(e => e.kind), ['solid', 'dashed']);
    const { svg } = renderDiagramToSvgString(diagram);
    assert.match(svg, /id="dg-dependency"[^>]*>\s*<path d="M [^"]+ L [^"]+ L [^"]+" fill="none"/);
    assert.equal(svg.match(/marker-end="url\(#dg-dependency\)"/g).length, 1);
    assert.equal(svg.match(/marker-end="url\(#dg-arrow\)"/g).length, 3);
  });

  await t.test('arrow meanings round-trip, use native markers and only appear where applicable', () => {
    const source = `flowchart LR
      A:::blue <-->|Sync| B
      C -.-> B
      %% @legend blue Client
      %% @edgeLegend bidirectional Send & receive
      %% @edgeLegend dashed Optional request
      %% @edgeLegend thick Unused style`;
    const { diagram, warnings } = parseMermaidToDiagram(source);
    assert.deepEqual(warnings, []);
    const saved = serializeDiagramToMermaid(diagram);
    assert.deepEqual(parseMermaidToDiagram(saved).diagram.edgeLegend, diagram.edgeLegend);
    const { svg } = renderDiagramToSvgString(diagram);
    assert.match(svg, /Client/);
    assert.match(svg, /Send &amp; receive/);
    assert.match(svg, /Optional request/);
    assert.doesNotMatch(svg, /Unused style|Collapse legend/);
    assert.equal(svg.match(/marker-start="url\(#dg-arrow\)"/g).length, 2);
    assert.equal(svg.match(/stroke-dasharray="5 4.5"/g).length, 2);
    for (const { d } of routeEdges(diagram.nodes, diagram.edges).values()) assert.ok(svg.includes('d="' + d + '"'));
    const other = parseMermaidToDiagram('flowchart LR\nC -.-> B').diagram;
    assert.doesNotMatch(renderDiagramToSvgString(other).svg, /Optional request/);
  });
});
