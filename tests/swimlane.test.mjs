import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

test('swimlanes align handoffs and round-trip ownership and positions', async (t) => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
  t.after(() => server.close());
  const { parseMermaidToDiagram } = await server.ssrLoadModule('/src/mermaid/parser.ts');
  const { serializeDiagramToMermaid } = await server.ssrLoadModule('/src/mermaid/serializer.ts');
  const { renderDiagramToSvgString } = await server.ssrLoadModule('/src/utils/diagramExport.ts');
  const source = `flowchart LR
subgraph user ["Employee"]
 ask["Ask"]
 read["Read"]
end
subgraph bot ["Bot"]
 reply["Reply"]
end
ask --> reply
reply --> read
%% @lane user
%% @lane bot
%% @drill bot pg-bot`;
  for (const direction of ['LR', 'TD', 'BT', 'RL']) {
    const { diagram, warnings } = parseMermaidToDiagram(source.replace('LR', direction));
    assert.deepEqual(warnings, []);
    const [user, bot] = diagram.subgraphs;
    assert.ok(user.lane && bot.lane);
    if (direction === 'LR' || direction === 'RL') {
      assert.equal(user.width, bot.width);
      assert.ok(user.y + user.height < bot.y);
    } else {
      assert.equal(user.height, bot.height);
      assert.ok(user.x + user.width < bot.x);
    }
    for (const node of diagram.nodes) {
      const lane = node.id === 'reply' ? bot : user;
      assert.equal(node.subgraphId, lane.id);
      assert.ok(node.x >= lane.x && node.x + node.width <= lane.x + lane.width);
      assert.ok(node.y > lane.y + 34 && node.y + node.height <= lane.y + lane.height);
    }
    const saved = serializeDiagramToMermaid(diagram, { includePositions: true });
    const restored = parseMermaidToDiagram(saved).diagram;
    assert.ok(restored.subgraphs.every(s => s.lane));
    assert.equal(restored.subgraphs[1].drillDownPageId, 'pg-bot');
    assert.equal(restored.subgraphs[1].y, bot.y);
    assert.equal(restored.edges.length, 2);
    assert.match(renderDiagramToSvgString(restored).svg, /M0 34 H/);
  }
  const empty = parseMermaidToDiagram(source.replace(/ (ask|read|reply)\[.*|^.*-->.*$/gm, '')).diagram;
  assert.equal(empty.nodes.length, 0);
  assert.ok(empty.subgraphs[1].y > empty.subgraphs[0].y + empty.subgraphs[0].height);
  const nested = parseMermaidToDiagram(source.replace(' reply["Reply"]', ' subgraph nested ["Review"]\n reply["Reply"]\n end')).diagram;
  const [, outer, inner] = nested.subgraphs;
  assert.ok(inner.y > outer.y + 34 && inner.y + inner.height < outer.y + outer.height);
  assert.match(parseMermaidToDiagram(source + '\n%% @lane missing').warnings.join(' '), /top-level/);
});
