import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendIndexLine, describeNotes, findLinks, nextNumber, parseIndex, planNote, unresolvedLinks,
} from '../scripts/notesIndex.mjs';

const INDEX = [
  '## Index',
  '',
  '- [[pg-a|1. Rubric grading]] can break accuracy into checks.',
  '- [[pg-b|2. Storage]] · Type, temperature, lifetime.',
  '',
  '## Subpages',
  '',
  '- keep me',
].join('\n');
const pages = [
  { id: 'pg-notes', title: 'Notes', parentId: null },
  { id: 'pg-a', title: '1. How a rubric breaks down into checks', parentId: 'pg-notes' },
  { id: 'pg-b', title: '2. Three ways to classify storage', parentId: 'pg-notes' },
  { id: 'pg-other', title: 'Mappings', parentId: null },
];
const root = { id: 'pg-notes', blocks: [{ id: 'blk-intro', type: 'markdown', content: 'Hi' }, { id: 'blk-ix', type: 'markdown', content: INDEX }] };

test('next number follows the highest child or index label', () => {
  assert.equal(nextNumber(pages.slice(1, 3), parseIndex(INDEX)), 3);
  assert.equal(nextNumber([], [{ label: '9. Ray' }]), 10);
  assert.equal(nextNumber([], []), 1);
});

test('appending to the index adds exactly one line after the last bullet', () => {
  const out = appendIndexLine(INDEX, '- [[pg-c|3. New]] · cue');
  const before = INDEX.split('\n');
  const after = out.split('\n');
  assert.equal(after.length, before.length + 1);
  assert.equal(after[4], '- [[pg-c|3. New]] · cue');
  assert.deepEqual([...after.slice(0, 4), ...after.slice(5)], before);
  assert.equal(appendIndexLine('## Index\n\n## Other', '- x'), '## Index\n\n- x\n\n## Other');
  assert.equal(appendIndexLine('## Index', '- x'), '## Index\n\n- x');
  assert.throws(() => appendIndexLine('No heading', '- x'), /NO_INDEX/);
});

test('links resolve by page ID, title or Mermaid drill', () => {
  const md = 'See [[pg-a|rubric]], [[pg-zz]], [[Mappings]], [[Nowhere]].\n```mermaid\nflowchart LR\n%% @drill A pg-yy\n```';
  assert.deepEqual(findLinks(md), ['pg-a', 'pg-zz', 'Mappings', 'Nowhere', 'pg-yy']);
  assert.deepEqual(unresolvedLinks(md, pages), ['pg-zz', 'Nowhere', 'pg-yy']);
});

test('a plan numbers the title, labels the index line and refuses duplicates or missing parts', () => {
  const plan = planNote({ pages, root, title: 'Leaky abstractions · When details matter', cue: 'Hidden details leak.', body: 'x \u2014 y' });
  assert.equal(plan.title, '3. Leaky abstractions · When details matter');
  assert.equal(plan.label, '3. Leaky abstractions');
  assert.equal(plan.block.id, 'blk-ix');
  assert.ok(plan.warnings.some((w) => w.includes('Em-dash') && w.includes('body')));
  assert.throws(() => planNote({ pages, root, title: 'Storage', body: 'x' }), /DUPLICATE/);
  assert.throws(() => planNote({ pages, root, title: 'New', body: '  ' }), /EMPTY_BODY/);
  assert.throws(() => planNote({ pages, root: null, title: 'New', body: 'x' }), /NO_NOTES_PAGE/);
  assert.throws(() => planNote({ pages, root: { id: 'pg-notes', blocks: [] }, title: 'New', body: 'x' }), /NO_INDEX/);
  assert.ok(planNote({ pages, root, title: 'Rubric checks', body: 'x' }).warnings.some((w) => w.startsWith('Similar notes')));
});

test('notes-index lists each note with its cue', () => {
  const { indexBlockId, next, lines } = describeNotes(pages, root);
  assert.equal(indexBlockId, 'blk-ix');
  assert.equal(next, 3);
  assert.equal(lines[1], '2. Three ways to classify storage [pg-b] · Type, temperature, lifetime.');
});
