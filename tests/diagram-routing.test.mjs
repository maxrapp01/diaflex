import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const cells = { LR: ['x', 'y', 'width', 'height'], TD: ['y', 'x', 'height', 'width'] };
const nodesOf = diagram => Object.fromEntries(diagram.nodes.map(n => [n.id, n]));

/** Points along the drawn shape, read back from the SVG path. */
function points(d) {
  const out = [];
  const tokens = d.match(/[MLC]|-?\d+(?:\.\d+)?(?:e-?\d+)?/g);
  const next = () => ({ x: Number(tokens.shift()), y: Number(tokens.shift()) });
  let at;
  while (tokens.length) {
    const kind = tokens.shift();
    if (kind === 'M') { at = next(); out.push(at); continue; }
    const b = kind === 'C' ? next() : at, c = kind === 'C' ? next() : undefined, end = next();
    for (let i = 1; i <= 40; i++) {
      const t = i / 40, r = 1 - t;
      const mix = k => c ? r ** 3 * at[k] + 3 * r * r * t * b[k] + 3 * r * t * t * c[k] + t ** 3 * end[k] : at[k] + (end[k] - at[k]) * t;
      out.push({ x: mix('x'), y: mix('y') });
    }
    at = end;
  }
  return out;
}

const inside = (p, n) => p.x > n.x && p.x < n.x + n.width && p.y > n.y && p.y < n.y + n.height;
const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function assertClean({ nodes, edges }, paths) {
  const labels = [];
  for (const edge of edges) {
    const path = paths.get(edge.id);
    const drawn = points(path.d);
    for (const n of nodes) {
      if (n.id === edge.source || n.id === edge.target) continue;
      assert.ok(!drawn.some(p => inside(p, n)), edge.id + ' passes behind ' + n.id);
    }
    if (!edge.label) continue;
    const width = edge.label.length * 6.8 + 14;
    const label = { id: edge.id, x: path.midX - width / 2, y: path.midY - 10, width, height: 20 };
    for (const other of [...nodes, ...labels]) assert.ok(!overlap(label, other), edge.id + ' label covers ' + other.id);
    labels.push(label);
  }
}

test('arrows and new nodes stay clean as a diagram grows', async t => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
  t.after(() => server.close());
  const { routeEdges } = await server.ssrLoadModule('/src/utils/edgeRouting.ts');
  const { parseMermaidToDiagram } = await server.ssrLoadModule('/src/mermaid/parser.ts');
  const parse = (source, existing) => {
    const { diagram, warnings } = parseMermaidToDiagram(source, existing);
    assert.deepEqual(warnings, []);
    return diagram;
  };

  await t.test('nodes appended to a hub join the column of its targets and use the facing sides', () => {
    for (const [dir, sp, tp] of [['LR', 'e', 'w'], ['RL', 'w', 'e'], ['TD', 's', 'n'], ['BT', 'n', 's']]) {
      const source = `flowchart ${dir}\nA --> B\nB -->|"example"| C\n`;
      const first = parse(source);
      const grown = parse(source + 'B -->|"example"| D\nB -->|"example"| E\n', first);
      const { B, C, D, E } = nodesOf(grown);
      for (const old of first.nodes) assert.deepEqual(nodesOf(grown)[old.id], old);
      const [main, side, length, breadth] = cells[dir === 'LR' || dir === 'RL' ? 'LR' : 'TD'];
      const center = n => n[main] + n[length] / 2;
      assert.equal(center(D), center(C), dir);
      assert.equal(center(E), center(C), dir);
      assert.ok(D[side] >= C[side] + C[breadth] && E[side] >= D[side] + D[breadth]);
      const paths = routeEdges(grown.nodes, grown.edges, grown);
      const fan = grown.edges.filter(e => e.source === B.id).map(e => paths.get(e.id));
      for (const path of fan) assert.deepEqual([path.sp, path.tp], [sp, tp]);
      assert.ok(fan[0].p1[side] < fan[1].p1[side] && fan[1].p1[side] < fan[2].p1[side]);
      assertClean(grown, paths);
    }
  });

  await t.test('each label in a fan of siblings touches only its own arrow', () => {
    for (const dir of ['LR', 'RL', 'TD', 'BT']) {
      const source = `flowchart ${dir}\nA -->|"example"| B\n`;
      const diagram = parse(source + 'A -->|"example"| C\nA -->|"example"| D\n', parse(source));
      const paths = routeEdges(diagram.nodes, diagram.edges, diagram);
      assertClean(diagram, paths);
      for (const edge of diagram.edges) {
        const { midX, midY } = paths.get(edge.id), width = 7 * 6.8 + 14;
        const label = { x: midX - width / 2, y: midY - 10, width, height: 20 };
        const touched = diagram.edges.filter(e => points(paths.get(e.id).d).some(p => inside(p, label)));
        assert.deepEqual(touched.map(e => e.id), [edge.id], dir);
      }
    }
  });

  await t.test('a new member stays in its subgraph, which grows without moving or taking in outsiders', () => {
    const source = member => `flowchart LR\nsubgraph S["Group"]\nA --> B\n${member}end\nB --> Out\n` +
      '%% @pos A 40,60 148x58\n%% @pos B 300,60 148x58\n%% @pos Out 300,240 148x58\n%% @sg S 12,16 464x128\n';
    const before = parse(source(''));
    const after = parse(source('A --> C\n'), before);
    const { A, B, C, Out } = nodesOf(after), [box] = after.subgraphs;
    assert.deepEqual([A, B, Out], ['A', 'B', 'Out'].map(id => nodesOf(before)[id]));
    assert.deepEqual([box.x, box.y], [12, 16]);
    assert.ok(C.x >= box.x && C.y >= box.y && C.x + C.width <= box.x + box.width && C.y + C.height <= box.y + box.height);
    assert.ok(!overlap(box, Out));
    assert.ok(![A, B, Out].some(n => overlap(C, n)));
  });

  await t.test('chains, orphans and whole new subgraphs all land clear of the arrangement', () => {
    const source = 'flowchart LR\nA --> B\nB --> C\n';
    const first = parse(source);
    const grown = parse(source + 'Z --> Y\nY --> X\nX --> A\nLone\nsubgraph G["New"]\nP --> Q\nend\nB --> P\n', first);
    assert.ok([...grown.nodes, ...grown.subgraphs].every(n => Number.isFinite(n.x) && Number.isFinite(n.y)));
    const [group] = grown.subgraphs;
    grown.nodes.forEach((a, i) => {
      assert.ok(!grown.nodes.slice(i + 1).some(b => overlap(a, b)), a.id);
      assert.equal(overlap(a, group), a.subgraphId === 'G', a.id);
    });
  });

  await t.test('a skip in one column goes around the node between, and a loop stays off its own node', () => {
    const diagram = parse('flowchart LR\nA --> B\nB --> C\nA --> C\nC --> A\nB -->|"retry"| B\n' +
      '%% @pos A 40,40\n%% @pos B 40,220\n%% @pos C 40,400\n');
    const paths = routeEdges(diagram.nodes, diagram.edges, diagram);
    assertClean(diagram, paths);
    const { B } = nodesOf(diagram);
    const loop = diagram.edges.find(e => e.source === e.target);
    assert.ok(!points(paths.get(loop.id).d).some(p => inside(p, { ...B, x: B.x + 1, y: B.y + 1, width: B.width - 2, height: B.height - 2 })));
  });

  await t.test('a subgraph title does not divert a straight arrow', () => {
    const diagram = parse('flowchart LR\nA --> C\nsubgraph S["A long title in the way"]\nB\nend\n' +
      '%% @pos A 0,100 100x60\n%% @pos B 330,140 100x60\n%% @pos C 700,100 100x60\n%% @sg S 300,111 300x120\n');
    const drawn = points(routeEdges(diagram.nodes, diagram.edges, diagram).get(diagram.edges[0].id).d);
    assert.ok(drawn.every(p => Math.abs(p.y - 130) < 0.001));
  });

  await t.test('incoming arrows stay symmetric when a named group surrounds their target', () => {
    const diagram = parse('flowchart TD\nsubgraph Gateway["API gateway"]\nAPI\nend\nH -->|Interactive| API\nR -->|Batch| API\n' +
      '%% @pos H 64,64 164x54\n%% @pos R 284,64 164x54\n%% @pos API 174,222 164x54\n%% @sg Gateway 146,176 220x309\n');
    const { nodes, edges } = diagram;
    const paths = routeEdges(nodes, edges, diagram);
    const ungrouped = routeEdges(nodes, edges, { direction: 'TD' });
    for (const { id } of edges) assert.equal(paths.get(id).d, ungrouped.get(id).d);
    const [left, right] = edges.map(e => points(paths.get(e.id).d));
    assert.equal(left.length, right.length);
    left.forEach((p, i) => {
      assert.ok(Math.abs(p.x + right[i].x - 512) < 0.001);
      assert.ok(Math.abs(p.y - right[i].y) < 0.001);
    });
  });

  await t.test('a blocked diagonal approaches the target from the open side without a final hook', () => {
    const diagram = parse('flowchart TD\nH --> API\nR --> API\nAPI --> AuthN\nKeys -.->|"Cached by gateway"| AuthN\n' +
      '%% @pos Keys 608,206 200x48\n%% @pos H 78,541 176x54\n%% @pos R 346,541 176x54\n' +
      '%% @pos API 205,798 190x48\n%% @pos AuthN 205,898 190x48\n');
    const { edges } = diagram;
    const dependency = edges.find(e => e.source === 'Keys');
    for (const mirrored of [false, true]) {
      const nodes = diagram.nodes.map(n => mirrored ? { ...n, x: 900 - n.x - n.width } : n);
      const paths = routeEdges(nodes, edges, diagram);
      assertClean({ nodes, edges }, paths);
      const { sp, tp, p1, p2, d } = paths.get(dependency.id);
      assert.deepEqual([sp, tp], ['s', mirrored ? 'w' : 'e']);
      assert.equal(p2.y, 922);
      const drawn = points(d);
      assert.ok(drawn.filter(p => p.y < 600).every(p => Math.abs(p.x - p1.x) < 0.01));
      assert.ok(drawn.filter(p => Math.abs(p.x - p2.x) < 100).every(p => Math.abs(p.y - p2.y) < 0.01));
    }

    const pinned = edges.map(e => e === dependency ? { ...e, targetPort: 'n' } : e);
    assert.equal(routeEdges(diagram.nodes, pinned, diagram).get(dependency.id).tp, 'n');
    const blocked = [...diagram.nodes, { ...nodesOf(diagram).AuthN, x: 480, id: 'Other' }];
    assertClean({ nodes: blocked, edges }, routeEdges(blocked, edges, diagram));
    const horizontal = diagram.nodes.map(n => ({ ...n, x: n.y, y: n.x, width: n.height, height: n.width }));
    const rotated = routeEdges(horizontal, edges, { direction: 'LR' }).get(dependency.id);
    assert.deepEqual([rotated.sp, rotated.tp], ['e', 's']);
  });

  await t.test('subgraphs laid out from scratch do not overlap', () => {
    for (const dir of ['LR', 'TD']) {
      const { subgraphs: [a, b] } = parse(`flowchart ${dir}\nsubgraph One\nA --> B\nB --> C\nend\nsubgraph Two\nD --> E\nend\nA --> D\nB --> E\n`);
      assert.ok(!overlap(a, b), dir);
    }
  });

  await t.test('500 nodes and a 100-way hub stay clean, and a drag only routes nearby arrows again', () => {
    let source = 'flowchart LR\n', seed = 7;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let i = 1; i < 500; i++) {
      source += `N${Math.max(0, Math.floor(i / 3 - random() * 3))} -->${i % 3 ? '' : '|"example"|'} N${i}\n`;
      if (random() < 0.5) source += `N${i} -.-> N${Math.min(499, Math.floor(i * 0.9 + random() * 40))}\n`;
    }
    const large = parse(source);
    const previous = routeEdges(large.nodes, large.edges, large);
    assertClean(large, previous);
    const nodes = large.nodes.map(n => n.id === 'N200' ? { ...n, x: n.x + 20, y: n.y + 12 } : n);
    const dragged = routeEdges(nodes, large.edges, { ...large, previous });
    assertClean({ nodes, edges: large.edges }, dragged);
    const kept = large.edges.filter(e => dragged.get(e.id) === previous.get(e.id)).length;
    assert.ok(kept > large.edges.length * 0.8, 'most arrows are reused, not ' + kept);

    const hub = parse('flowchart LR\n' + Array.from({ length: 100 }, (_, i) => `H -->|"example"| T${i}`).join('\n'));
    assertClean(hub, routeEdges(hub.nodes, hub.edges, hub));
  });
});
