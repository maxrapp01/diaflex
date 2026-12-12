import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { subscribe } from '../scripts/subscribe.mjs';
import {
  claimPending, createNote, listListeners, notesPaths, pendingBatches,
  readNote, registerListener, removeListener, sendNotes, updateNote,
} from '../scripts/notesStore.mjs';

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'diaflex-routing-'));
  const calls = [];
  const stops = [];
  t.after(() => {
    for (const stop of stops) stop();
    rmSync(root, { recursive: true, force: true });
  });
  const listen = (id, name) => stops.push(subscribe(root, id, async target => { calls.push(target); }, name));
  return { root, calls, listen };
}

test('direct capture and batched sends wake and belong to the chosen chat only', async t => {
  const { root, calls, listen } = workspace(t);
  listen('quick', 'Quick questions');
  listen('drawing', 'Drawings');
  assert.equal(listListeners(root).find(l => l.sessionId === 'quick').name, 'Quick questions');
  const first = createNote(root, { status: 'sent', targetSessionId: 'drawing' });
  assert.equal(first.request.targetName, 'Drawings');
  assert.equal(first.request.targetSessionId, 'drawing');
  await t.waitFor(() => assert.equal(calls.length, 1));
  assert.deepEqual(calls, ['drawing']);
  assert.deepEqual(pendingBatches(root, 'quick'), []);
  assert.deepEqual(claimPending(root, 'quick'), []);
  assert.equal(claimPending(root, 'drawing')[0].notes[0].id, first.id);

  const ids = ['one', 'two'].map(question => createNote(root, { status: 'queued', question }).id);
  assert.throws(() => sendNotes(root, ids), /Choose a chat/);
  assert.throws(() => createNote(root, { status: 'sent' }), /Choose a chat/);
  const batch = sendNotes(root, ids, 'overview', 'quick');
  assert.equal(batch.targetSessionId, 'quick');
  assert.equal(batch.targetName, 'Quick questions');
  await t.waitFor(() => assert.equal(calls.length, 2));
  await delay(150);
  assert.deepEqual(calls, ['drawing', 'quick']);
  assert.deepEqual(claimPending(root, 'drawing'), []);
  const [picked] = claimPending(root, 'quick');
  assert.equal(picked.mode, 'overview');
  assert.deepEqual(picked.notes.map(n => n.id).sort(), ids.sort());
});

test('a stale chat never silently reroutes a send or writes partial capture files', t => {
  const { root } = workspace(t);
  registerListener(root, 'alive', process.pid);
  registerListener(root, 'stale', -1);
  assert.throws(() => createNote(root, {
    status: 'sent', targetSessionId: 'stale', imageDataURL: 'data:image/png;base64,QQ==',
  }), /no longer listening/);
  assert.deepEqual(readdirSync(notesPaths(root).dir), ['listeners']);
  const a = createNote(root, { status: 'queued', targetSessionId: 'stale' });
  assert.equal(a.request, undefined);
  assert.throws(() => sendNotes(root, [a.id], 'each', 'missing'), /no longer listening/);
  assert.equal(readNote(root, a.id).status, 'queued');
  assert.equal(sendNotes(root, [a.id]).targetSessionId, 'alive');
  removeListener(root, 'alive');
  assert.deepEqual(claimPending(root, 'another'), []);
  const waiting = createNote(root, { status: 'sent' });
  assert.equal(waiting.request.targetSessionId, undefined);
  assert.deepEqual(claimPending(root, 'another')[0].notes.map(n => n.id), [waiting.id]);
});

test('an already-running older watcher sees only sends for it during an upgrade', async t => {
  const { root, calls, listen } = workspace(t);
  listen('new', 'Quick');
  const { dir, listeners } = notesPaths(root);
  writeFileSync(join(listeners, 'old.json'), JSON.stringify({
    sessionId: 'old', name: 'Previous', pid: process.pid, startedAt: Date.now(), armed: true,
  }));
  const wireStatus = id => JSON.parse(readFileSync(join(dir, id + '.json'), 'utf8')).status;
  const a = createNote(root, { status: 'sent', targetSessionId: 'new' });
  updateNote(root, a.id, { question: 'Still for the new chat' });
  assert.equal(readNote(root, a.id).status, 'sent');
  assert.notEqual(wireStatus(a.id), 'sent');
  const b = createNote(root, { status: 'sent', targetSessionId: 'old' });
  assert.equal(wireStatus(b.id), 'sent');
  await t.waitFor(() => assert.equal(calls.length, 1));
  assert.deepEqual(calls, ['new']);
  assert.deepEqual(claimPending(root, 'old')[0].notes.map(n => n.id), [b.id]);
  assert.deepEqual(claimPending(root, 'new')[0].notes.map(n => n.id), [a.id]);
  assert.equal(wireStatus(a.id), 'working');
  updateNote(root, a.id, { status: 'queued' });
  assert.equal(readNote(root, a.id).request, undefined);
  sendNotes(root, [a.id], 'each', 'old');
  assert.equal(wireStatus(a.id), 'sent');
});
