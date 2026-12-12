import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claimPending, createNote, describeNote, readNote, sendNotes, updateNote } from '../scripts/notesStore.mjs';

test('relative depth survives queue, send, inbox and history independently of format', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'diaflex-depth-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [mode, variant] of [['auto'], ['draw', 'nest'], ['diagram', 'new-tab'], ['write', 'below']]) {
    for (const depth of [undefined, 'deeper', 'simpler']) {
      const note = createNote(root, { status: 'queued', intent: { mode, variant, depth } });
      sendNotes(root, [note.id]);
      const claimed = claimPending(root, 'test')[0].notes[0];
      const shown = describeNote(root, claimed);
      assert.equal(shown.intent, variant ? mode + '/' + variant : mode);
      assert.equal(shown.depth, depth);
      updateNote(root, note.id, { status: 'done' });
      assert.equal(readNote(root, note.id).intent.depth, depth);
    }
  }
});
