/**
 * Plain-Node store for Diaflex capture notes, shared by the Vite dev server
 * (`viteBridgePlugin.ts`) and the agent CLI (`scripts/diaflex.mjs`).
 *
 * Layout (all gitignored, inside the repo so every agent and browser sees the same queue):
 *   .diaflex-data/notes/<id>.json          one note (see src/notes/notesTypes.ts)
 *   .diaflex-data/notes/<id>.png           cropped capture with the user's marks burned in
 *   .diaflex-data/notes/claims/<id>        created atomically by the agent that claims a note
 *   .diaflex-data/notes/listeners/<s>.json one per agent session running `pnpm diaflex wait`
 *
 * Works without the dev server running: agents in sandboxed shells read and write these
 * files directly, and the dev server watches the folder to refresh open tabs.
 */

import fs from 'node:fs';
import path from 'node:path';

export function notesPaths(root) {
  const dir = path.join(root, '.diaflex-data', 'notes');
  return {
    dir,
    claims: path.join(dir, 'claims'),
    listeners: path.join(dir, 'listeners'),
  };
}

function writeFileAtomic(targetPath, data) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmp = `${targetPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, targetPath);
}

export function isSafeNoteId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id);
}

export function newNoteId() {
  const t = Date.now().toString(36).slice(-5);
  const r = Math.random().toString(36).slice(2, 6);
  return `n-${t}${r}`;
}

export function newBatchId() {
  return `b-${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`;
}

export function readNote(root, id) {
  if (!isSafeNoteId(id)) return null;
  const fp = path.join(notesPaths(root).dir, `${id}.json`);
  try {
    return JSON.parse(fs.readFileSync(fp, 'utf8'));
  } catch {
    return null;
  }
}

/** All notes, newest first. */
export function listNotes(root) {
  const { dir } = notesPaths(root);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir)) {
    if (!entry.endsWith('.json') || entry.includes('.tmp-')) continue;
    try {
      const note = JSON.parse(fs.readFileSync(path.join(dir, entry), 'utf8'));
      if (note && isSafeNoteId(note.id)) out.push(note);
    } catch {
      // skip half-written or corrupt files
    }
  }
  out.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  return out;
}

export function writeNote(root, note) {
  if (!isSafeNoteId(note.id)) throw new Error(`Invalid note id: ${note.id}`);
  writeFileAtomic(path.join(notesPaths(root).dir, `${note.id}.json`), JSON.stringify(note, null, 2));
  return note;
}

export function imagePath(root, id) {
  return path.join(notesPaths(root).dir, `${id}.png`);
}

/** Creates a note from the browser's CreateNoteInput. */
export function createNote(root, input) {
  const now = Date.now();
  const id = newNoteId();
  const capture = { ...(input.capture ?? { kind: 'region' }) };
  delete capture.image;
  if (typeof input.imageDataURL === 'string' && input.imageDataURL.startsWith('data:image/png;base64,')) {
    const buf = Buffer.from(input.imageDataURL.slice('data:image/png;base64,'.length), 'base64');
    writeFileAtomic(imagePath(root, id), buf);
    capture.image = `${id}.png`;
  }
  const status = input.status === 'sent' ? 'sent' : 'queued';
  const note = {
    id,
    createdAt: now,
    updatedAt: now,
    status,
    question: typeof input.question === 'string' ? input.question : '',
    intent: normalizeIntent(input.intent),
    capture,
    anchor: input.anchor ?? null,
  };
  if (status === 'sent') {
    note.request = { batchId: newBatchId(), mode: 'each', sentAt: now, noteIds: [id] };
  }
  return writeNote(root, note);
}

function normalizeIntent(intent) {
  const mode = intent?.mode === 'draw' || intent?.mode === 'write' ? intent.mode : 'auto';
  const out = { mode };
  if (mode !== 'auto' && typeof intent?.variant === 'string' && intent.variant) out.variant = intent.variant;
  return out;
}

export function updateNote(root, id, patch) {
  const note = readNote(root, id);
  if (!note) throw new Error(`Note not found: ${id}`);
  const next = { ...note, updatedAt: Date.now() };
  if (typeof patch.question === 'string') next.question = patch.question;
  if (patch.intent) next.intent = normalizeIntent(patch.intent);
  if (patch.status && ['queued', 'sent', 'working', 'done'].includes(patch.status)) {
    next.status = patch.status;
    if (patch.status === 'queued') {
      delete next.request;
      delete next.claimedBy;
      releaseClaim(root, id);
    }
    if (patch.status === 'sent' && !next.request) {
      next.request = { batchId: newBatchId(), mode: 'each', sentAt: Date.now(), noteIds: [id] };
    }
    if (patch.status === 'sent') {
      delete next.claimedBy;
      releaseClaim(root, id);
    }
    if (patch.status === 'done' && !next.answer) {
      next.answer = { answeredAt: Date.now() };
    }
  }
  if (patch.answer && typeof patch.answer === 'object') {
    next.answer = { ...(next.answer ?? {}), ...patch.answer, answeredAt: Date.now() };
  }
  return writeNote(root, next);
}

export function deleteNote(root, id) {
  if (!isSafeNoteId(id)) return;
  const { dir } = notesPaths(root);
  for (const fp of [path.join(dir, `${id}.json`), path.join(dir, `${id}.png`)]) {
    try {
      fs.unlinkSync(fp);
    } catch {
      // already gone
    }
  }
  releaseClaim(root, id);
}

/** Marks several notes as one request to AI. */
export function sendNotes(root, noteIds, mode = 'each') {
  const ids = noteIds.filter((id) => readNote(root, id));
  if (ids.length === 0) throw new Error('No matching notes to send');
  const batchMode = ['each', 'overview', 'concise'].includes(mode) ? mode : 'each';
  const request = { batchId: newBatchId(), mode: batchMode, sentAt: Date.now(), noteIds: ids };
  for (const id of ids) {
    const note = readNote(root, id);
    releaseClaim(root, id);
    const next = { ...note, status: 'sent', request, updatedAt: Date.now() };
    delete next.claimedBy;
    writeNote(root, next);
  }
  return request;
}

// --- Claiming (so two listening agents never answer the same note) ---

function releaseClaim(root, id) {
  try {
    fs.rmSync(path.join(notesPaths(root).claims, id), { force: true, recursive: true });
  } catch {
    // ignore
  }
}

function tryClaim(root, id) {
  const { claims } = notesPaths(root);
  fs.mkdirSync(claims, { recursive: true });
  try {
    fs.mkdirSync(path.join(claims, id));
    return true;
  } catch {
    return false;
  }
}

/** Unclaimed notes waiting for AI, grouped into their send batches (oldest batch first). */
export function pendingBatches(root) {
  const sent = listNotes(root).filter((n) => n.status === 'sent');
  const byBatch = new Map();
  for (const n of sent.reverse()) {
    const key = n.request?.batchId ?? `single-${n.id}`;
    if (!byBatch.has(key)) {
      byBatch.set(key, { batchId: key, mode: n.request?.mode ?? 'each', sentAt: n.request?.sentAt ?? n.updatedAt, notes: [] });
    }
    byBatch.get(key).notes.push(n);
  }
  return [...byBatch.values()].sort((a, b) => a.sentAt - b.sentAt);
}

/** Claims every pending batch for `sessionId`; returns what this caller won. */
export function claimPending(root, sessionId) {
  const won = [];
  for (const batch of pendingBatches(root)) {
    const notes = [];
    for (const n of batch.notes) {
      if (!tryClaim(root, n.id)) continue;
      notes.push(writeNote(root, { ...n, status: 'working', claimedBy: sessionId, updatedAt: Date.now() }));
    }
    if (notes.length) won.push({ ...batch, notes });
  }
  return won;
}

// --- Listener registry (shows "AI listening" in the UI; drives the Claude Code Stop hook) ---

export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err && err.code === 'EPERM';
  }
}

function safeSessionFile(root, sessionId) {
  const clean = String(sessionId || 'shell').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80) || 'shell';
  return path.join(notesPaths(root).listeners, `${clean}.json`);
}

export function registerListener(root, sessionId, pid) {
  const rec = { sessionId, pid, startedAt: Date.now(), armed: true };
  writeFileAtomic(safeSessionFile(root, sessionId), JSON.stringify(rec));
  return rec;
}

export function readListener(root, sessionId) {
  try {
    return JSON.parse(fs.readFileSync(safeSessionFile(root, sessionId), 'utf8'));
  } catch {
    return null;
  }
}

export function removeListener(root, sessionId) {
  try {
    fs.unlinkSync(safeSessionFile(root, sessionId));
  } catch {
    // ignore
  }
}

export function listListeners(root) {
  const { listeners } = notesPaths(root);
  if (!fs.existsSync(listeners)) return [];
  const out = [];
  for (const entry of fs.readdirSync(listeners)) {
    if (!entry.endsWith('.json') || entry.includes('.tmp-')) continue;
    try {
      const fp = path.join(listeners, entry);
      const rec = JSON.parse(fs.readFileSync(fp, 'utf8'));
      const alive = isPidAlive(rec.pid);
      // A dead listener marks a session that opted in (the Stop hook re-arms it); forget it after a week.
      if (!alive && Date.now() - (rec.startedAt ?? 0) > 7 * 24 * 3600 * 1000) {
        fs.rmSync(fp, { force: true });
        continue;
      }
      out.push({ sessionId: rec.sessionId, pid: rec.pid, startedAt: rec.startedAt, alive });
    } catch {
      // ignore
    }
  }
  return out;
}

/** Compact, agent-friendly view of a note (absolute image path so any agent can open it). */
export function describeNote(root, n) {
  const a = n.anchor ?? {};
  return {
    id: n.id,
    question: n.question,
    intent: n.intent?.variant ? `${n.intent.mode}/${n.intent.variant}` : n.intent?.mode ?? 'auto',
    capture: n.capture?.kind,
    ...(n.capture?.image ? { image: path.join(notesPaths(root).dir, n.capture.image) } : {}),
    ...(n.capture?.marked ? { marked: true } : {}),
    ...(n.capture?.text ? { text: n.capture.text.length > 1500 ? `${n.capture.text.slice(0, 1500)}...` : n.capture.text } : {}),
    where: {
      page: a.pageTitle,
      pageId: a.pageId,
      ...(a.blockId ? { blockId: a.blockId, blockType: a.blockType, blockTitle: a.blockTitle } : {}),
      ...(a.sketchTabId ? { sketchTab: a.sketchTabTitle || a.sketchTabId } : {}),
      ...(a.pdfPage ? { pdfPage: a.pdfPage } : {}),
      ...(a.selectedIds?.length ? { selectedIds: a.selectedIds } : {}),
      ...(a.hits && a.hits.length > 1
        ? { alsoCovers: a.hits.slice(1, 4).map((h) => `${h.blockId} (${h.blockType}, ${Math.round(h.coverage * 100)}%)`) }
        : {}),
    },
    status: n.status,
    createdAt: new Date(n.createdAt).toISOString(),
    ...(n.answer ? { answer: n.answer } : {}),
  };
}
