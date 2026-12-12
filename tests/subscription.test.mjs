import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { subscribe } from '../scripts/subscribe.mjs';
import { claimPending, createNote, readListener, readNote, sendNotes, updateNote } from '../scripts/notesStore.mjs';

test('a live subscription wakes for sends, leaves claims to the agent and survives successive batches', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'diaflex-subscribe-'));
  const calls = [];
  const stop = subscribe(root, 'test-thread', async id => { calls.push(id); });
  t.after(() => {
    stop();
    rmSync(root, { recursive: true, force: true });
  });
  const a = createNote(root, { question: 'first', status: 'queued' });
  const b = createNote(root, { question: 'second', status: 'queued' });
  await delay(200);
  assert.deepEqual(calls, []);
  assert.throws(() => subscribe(root, 'test-thread'), /already has a listener/);
  sendNotes(root, [a.id, b.id]);
  await t.waitFor(() => assert.equal(calls.length, 1));
  assert.equal(readNote(root, a.id).status, 'sent');
  updateNote(root, a.id, { question: 'updated' });
  await delay(200);
  assert.deepEqual(calls, ['test-thread']);
  assert.equal(claimPending(root, 'test-thread')[0].notes.length, 2);
  sendNotes(root, [a.id]);
  await t.waitFor(() => assert.equal(calls.length, 2));
  assert.deepEqual(calls, ['test-thread', 'test-thread']);
  stop();
  assert.equal(readListener(root, 'test-thread'), null);
});
