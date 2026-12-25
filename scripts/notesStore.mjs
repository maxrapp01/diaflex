/**
 * Plain-Node store for Diaflex capture notes, shared by the Vite dev server
 * (`viteBridgePlugin.ts`) and the agent CLI (`scripts/diaflex.mjs`).
 *
 * Layout (all gitignored, inside the repo so every agent and browser sees the same queue):
 *   .diaflex-data/notes/<id>.json          one note (see src/notes/notesTypes.ts)
 *   .diaflex-data/notes/<id>.png           cropped capture with the user's marks burned in
 *   .diaflex-data/notes/claims/<id>        created atomically by the agent that claims a note
 *   .diaflex-data/notes/listeners/<s>.json one per agent running subscribe or wait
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

function readNoteFile(fp) {
  const note = JSON.parse(fs.readFileSync(fp, 'utf8'));
  if (note?.status === 'directed') note.status = 'sent';
  return note;
}

export function readNote(root, id) {
  if (!isSafeNoteId(id)) return null;
  const fp = path.join(notesPaths(root).dir, `${id}.json`);
  try {
    return readNoteFile(fp);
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
      const note = readNoteFile(path.join(dir, entry));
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
  // An older listener that is still running wakes for every "sent" file.
  // Keep another chat's pending requests invisible to that listener until it restarts.
  const target = note.request?.targetSessionId;
  const directed = note.status === 'sent' && target &&
    listListeners(root).some(l => l.alive && !l.supportsTargeting && l.sessionId !== target);
  const stored = directed ? { ...note, status: 'directed' } : note;
  writeFileAtomic(path.join(notesPaths(root).dir, `${note.id}.json`), JSON.stringify(stored, null, 2));
  return note;
}

export function imagePath(root, id) {
  return path.join(notesPaths(root).dir, `${id}.png`);
}

function pngBuffer(dataURL) {
  if (typeof dataURL !== 'string' || !dataURL.startsWith('data:image/png;base64,')) return null;
  return Buffer.from(dataURL.slice('data:image/png;base64,'.length), 'base64');
}

function jpegBuffer(dataURL) {
  if (typeof dataURL !== 'string' || !dataURL.startsWith('data:image/jpeg;base64,')) return null;
  return Buffer.from(dataURL.slice('data:image/jpeg;base64,'.length), 'base64');
}

/** Absolute path of a stored note file name (part images, full-window image). */
export function noteFilePath(root, name) {
  return path.join(notesPaths(root).dir, path.basename(name));
}

function sendRequest(root, noteIds, mode, targetSessionId) {
  const active = listListeners(root).filter(l => l.alive);
  if (targetSessionId == null && active.length > 1) throw new Error('Choose a chat before sending.');
  const target = targetSessionId == null ? active[0] : active.find(l => l.sessionId === targetSessionId);
  if (targetSessionId != null && !target) throw new Error('That chat is no longer listening. Choose another chat.');
  if (target && !target.supportsTargeting && active.some(l => l !== target && !l.supportsTargeting)) {
    throw new Error('Restart the older listeners to send to this chat.');
  }
  return {
    batchId: newBatchId(),
    mode: ['each', 'overview', 'concise'].includes(mode) ? mode : 'each',
    sentAt: Date.now(),
    noteIds,
    ...(target && { targetSessionId: target.sessionId }),
    ...(target?.name && { targetName: target.name }),
  };
}

/**
 * Creates a note from the browser's CreateNoteInput. A capture with 2+ picks sends `parts`
 * (one PNG each, stored as `<id>-<n>.png`); the full window goes to `<id>-full.jpg`.
 */
export function createNote(root, input) {
  const now = Date.now();
  const id = newNoteId();
  const request = input.status === 'sent' ? sendRequest(root, [id], 'each', input.targetSessionId) : null;
  const capture = { ...(input.capture ?? { kind: 'region' }) };
  delete capture.image;
  delete capture.parts;
  delete capture.fullImage;
  const parts = Array.isArray(input.parts) ? input.parts : [];
  if (parts.length >= 2) {
    capture.parts = parts.map((p, i) => {
      const n = Number.isInteger(p?.n) ? p.n : i + 1;
      const out = { n };
      if (p?.rect) out.rect = p.rect;
      if (typeof p?.text === 'string' && p.text) out.text = p.text;
      if (typeof p?.pickedId === 'string' && p.pickedId) out.pickedId = p.pickedId;
      if (typeof p?.label === 'string' && p.label) out.label = p.label;
      if (p?.anchor) out.anchor = p.anchor;
      const buf = pngBuffer(p?.imageDataURL);
      if (buf) {
        writeFileAtomic(path.join(notesPaths(root).dir, `${id}-${n}.png`), buf);
        out.image = `${id}-${n}.png`;
      }
      return out;
    });
    const first = capture.parts.find((p) => p.image);
    if (first) capture.image = first.image;
  } else {
    const buf = pngBuffer(input.imageDataURL ?? parts[0]?.imageDataURL);
    if (buf) {
      writeFileAtomic(imagePath(root, id), buf);
      capture.image = `${id}.png`;
    }
  }
  const full = jpegBuffer(input.fullImageDataURL);
  if (full) {
    writeFileAtomic(path.join(notesPaths(root).dir, `${id}-full.jpg`), full);
    capture.fullImage = `${id}-full.jpg`;
  }
  const note = {
    id,
    createdAt: now,
    updatedAt: now,
    status: request ? 'sent' : 'queued',
    ...(request && { request }),
    question: typeof input.question === 'string' ? input.question : '',
    intent: normalizeIntent(input.intent),
    capture,
    anchor: input.anchor ?? null,
  };
  return writeNote(root, note);
}

function normalizeIntent(intent) {
  const mode = ['draw', 'diagram', 'write'].includes(intent?.mode) ? intent.mode : 'auto';
  const out = { mode };
  if (intent?.depth === 'deeper' || intent?.depth === 'simpler') out.depth = intent.depth;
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
    if (patch.status === 'sent') {
      next.request = sendRequest(root, [id], 'each', patch.targetSessionId ?? note.request?.targetSessionId);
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
  let names = [];
  try {
    names = fs.readdirSync(dir).filter((f) => f === `${id}.json` || f === `${id}.png` || f.startsWith(`${id}-`));
  } catch {
    // no notes dir
  }
  for (const f of names) {
    try {
      fs.unlinkSync(path.join(dir, f));
    } catch {
      // already gone
    }
  }
  releaseClaim(root, id);
}

/** Marks several notes as one request to AI. */
export function sendNotes(root, noteIds, mode = 'each', targetSessionId) {
  const ids = noteIds.filter((id) => readNote(root, id));
  if (ids.length === 0) throw new Error('No matching notes to send');
  const request = sendRequest(root, ids, mode, targetSessionId);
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
export function pendingBatches(root, sessionId) {
  const sent = listNotes(root).filter((n) => n.status === 'sent' &&
    (!n.request?.targetSessionId || n.request.targetSessionId === sessionId));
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
  for (const batch of pendingBatches(root, sessionId)) {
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

export function registerListener(root, sessionId, pid, name) {
  const rec = { sessionId, pid, startedAt: Date.now(), armed: true, supportsTargeting: true };
  if (typeof name === 'string' && name.trim()) rec.name = name.trim().slice(0, 80);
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
      out.push({
        sessionId: rec.sessionId, pid: rec.pid, startedAt: rec.startedAt, alive,
        supportsTargeting: rec.supportsTargeting === true,
        ...(typeof rec.name === 'string' && rec.name && { name: rec.name }),
      });
    } catch {
      // ignore
    }
  }
  return out;
}

/** Compact, agent-friendly view of a note (absolute image path so any agent can open it). */
function clip(text) {
  return text.length > 1500 ? `${text.slice(0, 1500)}...` : text;
}

/** Block ids a note touches: the primary anchor plus each part's anchor, deduped. */
export function noteBlockIds(n) {
  const ids = [];
  const add = (id) => {
    if (id && !ids.includes(id)) ids.push(id);
  };
  add(n.anchor?.blockId);
  for (const p of n.capture?.parts ?? []) add(p.anchor?.blockId);
  // Asked with nothing selected: the blocks that were on screen.
  if (n.capture?.kind === 'page') for (const h of n.anchor?.hits ?? []) add(h.blockId);
  return ids;
}

export function describeNote(root, n) {
  const a = n.anchor ?? {};
  return {
    id: n.id,
    question: n.question,
    intent: n.intent?.variant ? `${n.intent.mode}/${n.intent.variant}` : n.intent?.mode ?? 'auto',
    ...(n.intent?.variant === 'map' && {
      mapping: 'Run pnpm diaflex mappings to locate the closest existing diagram. Keep one overview. Extend the closest diagram with cmd upsertDiagram. For depth, put the child diagram first and use %% @drill <node_or_subgraph_id> <page_id> on the parent. Preserve existing links and edits. Verify the target and inspect renders without moving the reader. Use pnpm diaflex done with page, block and tab IDs.',
    }),
    ...(n.intent?.depth ? { depth: n.intent.depth } : {}),
    capture: n.capture?.kind,
    ...(n.capture?.image ? { image: path.join(notesPaths(root).dir, n.capture.image) } : {}),
    ...(n.capture?.marked ? { marked: true } : {}),
    ...(n.capture?.text ? { text: clip(n.capture.text) } : {}),
    ...(n.capture?.pickedId ? { pickedId: n.capture.pickedId } : {}),
    ...(n.capture?.parts?.length > 1
      ? {
          parts: n.capture.parts.map((p) => ({
            n: p.n,
            ...(p.label ? { picked: p.label } : {}),
            ...(p.pickedId ? { pickedId: p.pickedId } : {}),
            ...(p.text ? { text: clip(p.text) } : {}),
            ...(p.image ? { image: path.join(notesPaths(root).dir, p.image) } : {}),
            ...(p.anchor?.blockId && p.anchor.blockId !== a.blockId
              ? { blockId: p.anchor.blockId, blockType: p.anchor.blockType, blockTitle: p.anchor.blockTitle }
              : {}),
          })),
        }
      : {}),
    where: {
      page: a.pageTitle,
      pageId: a.pageId,
      ...(a.blockId ? { blockId: a.blockId, blockType: a.blockType, blockTitle: a.blockTitle } : {}),
      ...(a.sketchTabId ? { sketchTabId: a.sketchTabId, sketchTab: a.sketchTabTitle || a.sketchTabId } : {}),
      ...(a.pdfPage ? { pdfPage: a.pdfPage } : {}),
      ...(a.selectedIds?.length ? { selectedIds: a.selectedIds } : {}),
      ...(n.capture?.kind === 'page' && a.hits?.length
        ? {
            onScreen: a.hits.map((h) => ({
              blockId: h.blockId, blockType: h.blockType, ...(h.title ? { title: h.title } : {}), ...(h.tabId ? { tabId: h.tabId } : {}),
              ...(h.text ? { text: h.text } : {}),
            })),
          }
        : a.hits && a.hits.length > 1
        ? { alsoCovers: a.hits.slice(1, 4).map((h) => `${h.blockId} (${h.blockType}, ${Math.round(h.coverage * 100)}%)`) }
        : {}),
    },
    ...(n.capture?.fullImage || a.pageId
      ? {
          layers: {
            ...(n.capture?.fullImage ? { fullScreen: path.join(notesPaths(root).dir, n.capture.fullImage) } : {}),
            ...(a.pageId ? { source: `pnpm diaflex note ${n.id} --source` } : {}),
          },
        }
      : {}),
    status: n.status,
    ...(n.request?.targetSessionId && { targetSessionId: n.request.targetSessionId, targetName: n.request.targetName }),
    createdAt: new Date(n.createdAt).toISOString(),
    ...(n.answer ? { answer: n.answer } : {}),
  };
}
