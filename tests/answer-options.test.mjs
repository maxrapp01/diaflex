import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claimPending, createNote, describeNote, sendNotes } from '../scripts/notesStore.mjs';
import { answerOptions, changeFormat, choiceLabel } from '../src/notes/answerOptions.ts';

const anchor = blockType => ({ blockId: 'target', blockType });
const variants = (type, mode) => answerOptions(anchor(type), mode).map(item => item.variant);

test('only show choices for the selected format and the captured tab', () => {
  assert.deepEqual(variants('diagram', 'auto'), []);
  assert.deepEqual(variants('diagram', 'draw'), ['overlay', 'new-tab', 'nest', 'toggle']);
  assert.deepEqual(variants('sketch', 'draw'), ['extend', 'new-tab', 'nest', 'toggle']);
  assert.deepEqual(variants('diagram', 'diagram'), ['extend', 'new-tab', 'nest', 'toggle', 'map']);
  assert.deepEqual(variants('sketch', 'diagram'), ['new-tab', 'nest', 'toggle', 'map']);
  assert.deepEqual(variants('sketch', 'write'), ['beside', 'below', 'new-page', 'concise', 'toggle']);
});

test('changing formats keeps compatible placements and depth, never an incompatible edit', () => {
  const page = anchor('diagram');
  for (const variant of ['nest', 'new-tab', 'redraw', 'reframe']) {
    const intent = { mode: 'draw', variant, depth: 'deeper' };
    const next = changeFormat(page, intent, 'diagram');
    assert.deepEqual(next, { ...intent, mode: 'diagram' });
    assert.deepEqual(changeFormat(page, next, 'draw'), intent);
  }
  assert.deepEqual(changeFormat(page, { mode: 'draw', variant: 'overlay', depth: 'simpler' }, 'diagram'),
    { mode: 'diagram', variant: undefined, depth: 'simpler' });
});

test('repeating a setup cannot turn a new tab into a block below text or edit a different canvas type', () => {
  for (const mode of ['diagram', 'draw']) {
    const tab = { mode, variant: 'new-tab' };
    assert.notEqual(choiceLabel(anchor('markdown'), tab), choiceLabel(anchor('diagram'), tab));
    assert.equal(choiceLabel(anchor('sketch'), tab), choiceLabel(anchor('diagram'), tab));
    for (const variant of ['redraw', 'reframe']) {
      assert.match(choiceLabel(anchor('sketch'), { mode, variant }), /New tab/);
      assert.equal(choiceLabel(anchor('markdown'), { mode, variant }), undefined);
    }
  }
  assert.equal(choiceLabel(anchor('sketch'), { mode: 'draw', variant: 'overlay' }), undefined);
  assert.equal(choiceLabel(anchor('diagram'), { mode: 'draw', variant: 'extend' }), undefined);
  assert.equal(choiceLabel({ ...anchor('diagram'), inColumn: true }, { mode: 'write', variant: 'beside' }), undefined);
});

test('text, PDFs and unanchored captures avoid unsupported answers', () => {
  for (const mode of ['draw', 'diagram']) {
    const mapping = mode === 'diagram' ? ['map'] : [];
    assert.deepEqual(answerOptions(null, mode).map(item => item.variant), mapping);
    assert.deepEqual(variants('pdf', mode), mapping);
    assert.deepEqual(variants('markdown', mode), ['new-tab', 'nest', 'toggle', ...mapping]);
    assert.equal(answerOptions(anchor('markdown'), mode)[0].label, 'Below');
  }
  assert.deepEqual(variants('pdf', 'write'), ['new-page', 'concise']);
  assert.deepEqual(variants('markdown', 'write'), ['below', 'new-page', 'concise', 'toggle']);
  assert.deepEqual(answerOptions(null, 'write').map(item => item.variant), ['concise']);
});

test('Mappings supports repeat, direct Send and Queue with only a selected term', t => {
  const root = mkdtempSync(join(tmpdir(), 'diaflex-map-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const intent = { mode: 'diagram', variant: 'map' };
  const target = { ...anchor('markdown'), pageId: 'pg-storage', inColumn: true };
  assert.equal(choiceLabel(target, intent), 'Diagram · Mappings');
  assert.equal(choiceLabel(anchor('sketch'), intent), choiceLabel(target, intent));
  assert.equal(changeFormat(target, intent, 'draw').variant, undefined);
  for (const status of ['sent', 'queued']) {
    const note = createNote(root, { status, question: '', intent, anchor: target, capture: { kind: 'text', text: '3FS' } });
    if (status === 'queued') sendNotes(root, [note.id]);
    const [batch] = claimPending(root, 'test');
    const description = describeNote(root, batch.notes[0]);
    assert.equal(description.intent, 'diagram/map');
    assert.equal(description.question, '');
    assert.equal(description.text, '3FS');
    assert.equal(description.where.pageId, 'pg-storage');
    assert.match(description.mapping, /pnpm diaflex mappings/);
    assert.match(description.mapping, /pnpm diaflex done/);
  }
});

test('Toggle stays available across answer formats, including inside columns and nested content', t => {
  const root = mkdtempSync(join(tmpdir(), 'diaflex-toggle-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const target = { ...anchor('markdown'), pageId: 'pg-study', textOffset: 43, inColumn: true };
  let intent = { mode: 'write', variant: 'toggle', depth: 'deeper' };
  for (const mode of ['write', 'draw', 'diagram']) {
    intent = changeFormat(target, intent, mode);
    assert.equal(intent.variant, 'toggle');
    assert.equal(intent.depth, 'deeper');
    assert.match(choiceLabel(target, intent), / · Toggle$/);
    assert.equal(choiceLabel(anchor('pdf'), intent), undefined);
    assert.equal(choiceLabel(null, intent), undefined);
    const note = createNote(root, { status: 'queued', question: 'How?', intent, anchor: target,
      capture: { kind: 'text', text: 'transition' } });
    sendNotes(root, [note.id]);
    const [batch] = claimPending(root, 'test');
    const saved = batch.notes[0];
    assert.equal(describeNote(root, saved).intent, mode + '/toggle');
    assert.equal(saved.anchor.textOffset, 43);
  }
});
