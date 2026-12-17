import test from 'node:test';
import assert from 'node:assert/strict';
import { appendText, checkPage, mermaidHasId, pageTree, replaceOnce } from '../scripts/pageTools.mjs';

const pages = [
  { id: 'pg-root', title: 'Study', parentId: null, blocks: [{ type: 'markdown' }] },
  { id: 'pg-a', title: '1. Alpha', parentId: 'pg-root', blocks: [{ type: 'diagram' }] },
  { id: 'pg-b', title: '2. Beta', parentId: 'pg-root', blocks: [{ type: 'markdown' }] },
  { id: 'pg-c', title: 'Gamma', parentId: 'pg-a', blocks: [] },
  { id: 'pg-x', title: 'Other', parentId: null, blocks: [] },
];

test('tree prints one indented line per page and folds below --depth', () => {
  assert.deepEqual(pageTree(pages, 'pg-root'), ['1. Alpha [pg-a]', '  Gamma [pg-c]', '2. Beta [pg-b]']);
  assert.deepEqual(pageTree(pages, null, 0), ['Study [pg-root] (+2)', 'Other [pg-x]']);
});

test('replaceOnce refuses missing or repeated text and keeps the rest byte for byte', () => {
  assert.equal(replaceOnce('A --> B\nB --> C', 'A --> B', 'A -.-> B'), 'A -.-> B\nB --> C');
  assert.equal(replaceOnce('keep [x] keep', ' [x]', ''), 'keep keep');
  assert.throws(() => replaceOnce('B B', 'B', 'C'), /AMBIGUOUS/);
  assert.throws(() => replaceOnce('A', 'Z', 'C'), /NOT_FOUND/);
  assert.throws(() => replaceOnce('A', '', 'C'), /NO_OLD/);
  assert.equal(appendText('flowchart LR\n  A\n\n', '%% @drill A pg-a'), 'flowchart LR\n  A\n%% @drill A pg-a');
});

test('mermaid IDs ignore labels, comments and class lines', () => {
  const m = 'flowchart LR\n  Client("Worker A") -->|"Store"| DB[(x)]\n  subgraph Grp["G"]\n  end\n  class Ghost blue\n  %% @drill Hidden pg-a';
  assert.ok(mermaidHasId(m, 'Client'));
  assert.ok(mermaidHasId(m, 'DB'));
  assert.ok(mermaidHasId(m, 'Grp'));
  assert.ok(!mermaidHasId(m, 'Store'));
  assert.ok(!mermaidHasId(m, 'Ghost'));
  assert.ok(!mermaidHasId(m, 'Hidden'));
});

test('check distinguishes inline diagram symbols from page links', () => {
  const content = '[[shape:actor]] [[arrow:solid]] [[color:gray]] [[subgraph:blue]] `id[["Label"]]` [[pg-gone|Missing]]';
  const out = checkPage({ ...pages[2], blocks: [{ id: 'ref', type: 'markdown', content }] }, pages);
  assert.deepEqual(out.problems, ['ref: link -> pg-gone does not resolve.']);
});

test('check reports unresolved links, bad drills, em-dashes, parent and unindexed children', () => {
  const page = {
    id: 'pg-root', title: 'Study', parentId: null,
    blocks: [
      { id: 'blk-ix', type: 'markdown', content: '## Index\n\n- [[pg-a|1. Alpha]]\n- [[pg-gone|old]] \u2014 cue' },
      { id: 'blk-d', type: 'diagram', title: 'D', mermaid: 'flowchart LR\n  A --> B\n  %% @drill A pg-a\n  %% @drill Z pg-b' },
      { id: 'blk-col', type: 'columns', columns: [[{
        id: 'blk-s', type: 'sketch', title: 'S', tabs: [
          { id: 'main', title: 'S', type: 'sketch', compact: { elements: [{ id: 'box', link: 'diaflex://pg-nope' }] } },
          { id: 'tab-3d', title: '3D', type: 'scene', scene: { objects: [{ id: 'o', drillDownPageId: 'pg-b' }] } },
        ],
      }]] },
    ],
  };
  const out = checkPage(page, pages, { parent: 'pg-x' });
  assert.equal(out.next, 3);
  assert.deepEqual(out.drills, [
    'blk-d/main A -> 1. Alpha [pg-a] opens diagram in focus',
    'blk-d/main Z -> 2. Beta [pg-b] opens full page',
    'blk-s/tab-3d o -> 2. Beta [pg-b] opens full page',
  ]);
  assert.deepEqual(out.problems, [
    'Parent is none (top level), expected Other [pg-x].',
    'blk-ix: 1 em-dash (U+2014).',
    'blk-ix: link -> pg-gone does not resolve.',
    'blk-d/main: @drill Z names no node or subgraph.',
    'blk-s/main: shape box -> pg-nope does not resolve.',
  ]);
  const clean = checkPage({ id: 'pg-b', title: '2. Beta', parentId: 'pg-root', blocks: [] }, pages, { parent: 'Study' });
  assert.deepEqual(clean.problems, []);
  assert.equal(clean.parent, 'Study [pg-root]');
});
