import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

let parseMermaidToDiagram, serializeDiagramToMermaid, server;
test.before(async () => {
  server = await createServer({
    configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  ({ parseMermaidToDiagram } = await server.ssrLoadModule('/src/mermaid/parser.ts'));
  ({ serializeDiagramToMermaid } = await server.ssrLoadModule('/src/mermaid/serializer.ts'));
});
test.after(() => server.close());

test('Common ways to write arrows, IDs and statements all work', () => {
  const same = (body, edges) => {
    const found = read(body);
    assert.deepEqual(found.warnings, [], body);
    assert.deepEqual(found.edges, edges, body);
    return found.nodes;
  };
  same('A --yes--> B', ['A solid B yes']);
  same('A -- not-yet --> B', ['A solid B not-yet']);
  same('A -. maybe .-> B', ['A dashed B maybe']);
  same('A == must ==> B', ['A thick B must']);
  same('A -->|"a | b"| B', ['A solid B a | b']);
  same('A --> B; B --> C; %% done', ['A solid B', 'B solid C']);
  same('A o--o B\nB x--x C\nC <-.-> D', ['A circle B', 'B cross C', 'C bidirectional D']);
  same('A ~~~ B', []);
  assert.deepEqual(same('api-gateway[Gateway] --> svc.b[a; b]', ['api_gateway solid svc_b']),
    { api_gateway: ['Gateway', 'rect'], svc_b: ['a; b', 'rect'] });
  assert.deepEqual(same('A@{ shape: cyl, label: "Main, DB" } --> B["say #quot;hi#quot; &amp; go"]', ['A solid B']),
    { A: ['Main, DB', 'cylinder'], B: ['say "hi" & go', 'rect'] });
});

test('An arrow to a group reaches the box where the group starts or ends', () => {
  const { nodes, edges, warnings } = read('In --> one\nsubgraph one [Group]\nA --> B\nend\none --> Out');
  assert.deepEqual(Object.keys(nodes).sort(), ['A', 'B', 'In', 'Out']);
  assert.deepEqual(edges, ['In solid A', 'A solid B', 'B solid Out']);
  assert.match(warnings.join(), /group one/);
});

const read = body => {
  const { diagram, warnings } = parseMermaidToDiagram('flowchart LR\n' + body);
  return {
    warnings,
    nodes: Object.fromEntries(diagram.nodes.map(n => [n.id, [n.label, n.shape]])),
    edges: diagram.edges.map(e => [e.source, e.kind, e.target, e.label].filter(Boolean).join(' ')),
  };
};

test('A chain on one line makes every node and arrow', () => {
  const { nodes, edges, warnings } = read('A[Producer] --> Q[(Queue)] -.->|"one at a time"| W{Free?} ==> D');
  assert.deepEqual(warnings, []);
  assert.deepEqual(nodes, { A: ['Producer', 'rect'], Q: ['Queue', 'cylinder'], W: ['Free?', 'diamond'], D: ['D', 'rect'] });
  assert.deepEqual(edges, ['A solid Q', 'Q dashed W one at a time', 'W thick D']);
});

test('& fans arrows out and in, and longer arrows keep their kind', () => {
  assert.deepEqual(read('A & B --> C & D').edges, ['A solid C', 'A solid D', 'B solid C', 'B solid D']);
  assert.deepEqual(read('A ----> B\nB -..-> C\nC ====> D\nD ---- E').edges,
    ['A solid B', 'B dashed C', 'C thick D', 'D open-solid E']);
  assert.deepEqual(read('A -- yes --> B -- no --> C').edges, ['A solid B yes', 'B solid C no']);
});

test('Arrows and & inside a label stay in the label', () => {
  const { nodes, edges } = read('A["x --> y & z"] --> B[read & write]\nC["a --> b"]');
  assert.deepEqual(nodes, { A: ['x --> y & z', 'rect'], B: ['read & write', 'rect'], C: ['a --> b', 'rect'] });
  assert.deepEqual(edges, ['A solid B']);
});

test('An updated source sets the box colours, and a source without any keeps them', () => {
  const colors = (source, before) => Object.fromEntries(parseMermaidToDiagram(source, before).diagram.nodes.map(n => [n.id, n.color]));
  const { diagram } = parseMermaidToDiagram('flowchart LR\n  A["One"]:::orange --> B["Two"]:::green');
  assert.deepEqual(colors('flowchart LR\n  A["One"] --> B["Two"]:::green', diagram), { A: 'gray', B: 'green' });
  assert.deepEqual(colors('flowchart LR\n  A["One"] --> B["Two"]\n  class A blue', diagram), { A: 'blue', B: 'gray' });
  assert.deepEqual(colors('flowchart LR\n  A["One"] --> B["New"]', diagram), { A: 'orange', B: 'green' });
});

test('An arrow label with a line break survives being written and read again', () => {
  const { diagram } = parseMermaidToDiagram('flowchart LR\n  A -->|"first<br/>second"| B');
  assert.equal(diagram.edges[0].label, 'first\nsecond');
  const again = parseMermaidToDiagram(serializeDiagramToMermaid(diagram));
  assert.deepEqual(again.warnings, []);
  assert.equal(again.diagram.edges[0].label, 'first\nsecond');
});
