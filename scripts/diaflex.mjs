#!/usr/bin/env node
/**
 * Universal CLI bridge for Diaflex (works across Antigravity, Claude Code, Codex, and local shells).
 *
 * Uses this checkout's file bridge by default. Set DIAFLEX_URL to use HTTP explicitly.
 *
 * Usage:
 *   pnpm diaflex health
 *   pnpm diaflex context
 *   pnpm diaflex pages
 *   pnpm diaflex page [pageIdOrTitle]
 *   pnpm diaflex markdown [pageIdOrTitle]
 *   pnpm diaflex library [query]
 *   pnpm diaflex preview <itemId> [out.png]
 *   pnpm diaflex render [outPath] [--page <ref>] [--block <id>] [--tab <title|id>] [--pdf-page <N>] [--inline <N>] [--theme light|dark] [--clean] [--frame <N,N>] [--view <saved|iso|top|front|side|all>] [--set <id=value>] [--live]
 *   pnpm diaflex cmd <action> [jsonArgs]
 *
 * Capture notes (what the user grabbed with Space in the app; works without the dev server):
 *   pnpm diaflex inbox                 claim + print notes the user sent to AI
 *   pnpm diaflex wait                  block (zero cost) until the user sends a note, then print it
 *   pnpm diaflex notes [--all]         list the queue
 *   pnpm diaflex done <id...> [--page <ref>] [--block <id>] [--tab <t>] [--summary <text>]
 */

import fs from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { catalog, catalogItems, loadItems, itemText, loadPack, rankItems, rankPacks, wordy } from './libraryCatalog.mjs';
import * as notes from './notesStore.mjs';
import * as noteIndex from './notesIndex.mjs';
import * as tools from './pageTools.mjs';
import { installSkill } from './globalSkill.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BRIDGE_DIR = path.join(ROOT, '.diaflex-bridge');
const BASE_URL = process.env.DIAFLEX_URL?.replace(/\/+$/, '');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sendViaFileDrop(action, args, timeoutMs = 20000) {
  if (!fs.existsSync(BRIDGE_DIR)) {
    return { ok: false, error: 'Start `pnpm dev` in this checkout and open its local URL in a browser.' };
  }
  const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const reqPath = path.join(BRIDGE_DIR, `req-${id}.json`);
  const tmpPath = path.join(BRIDGE_DIR, `.req-tmp-${id}.json`);
  const resPath = path.join(BRIDGE_DIR, `res-${id}.json`);

  fs.writeFileSync(tmpPath, JSON.stringify({ action, args }), 'utf8');
  fs.renameSync(tmpPath, reqPath);

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(resPath)) {
      const raw = fs.readFileSync(resPath, 'utf8');
      try {
        fs.unlinkSync(resPath);
      } catch {
        // ignore
      }
      return JSON.parse(raw);
    }
    await sleep(60);
  }

  // Clean up unanswered request file so stale requests do not pile up
  try {
    fs.unlinkSync(reqPath);
  } catch {
    // ignore
  }
  return {
    ok: false,
    error: 'No response from this checkout. Check `pnpm dev` and the page before retrying a write.',
  };
}

async function sendViaHttp(action, args) {
  const url = new URL(BASE_URL);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error('DIAFLEX_URL must point to a local Diaflex server.');
  }
  const options = { signal: AbortSignal.timeout(action === 'health' ? 3000 : 20000), redirect: 'error' };
  if (action === 'health') {
    const res = await fetch(`${BASE_URL}/__diaflex/health`, options);
    const data = await res.json();
    return { ok: Boolean(data.ok), result: { connectedTabs: data.connectedTabs ?? 0, url: data.url } };
  }
  const res = await fetch(`${BASE_URL}/__diaflex/command`, {
    ...options,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, args }),
  });
  return res.json();
}

async function dispatch(action, args = {}) {
  // Never resend an uncertain write or guess a port that could belong to a different clone.
  if (!BASE_URL) return sendViaFileDrop(action, args, action === 'health' ? 3000 : undefined);
  try {
    return await sendViaHttp(action, args);
  } catch (err) {
    return {
      ok: false,
      error: `Could not reach Diaflex dev server (${err instanceof Error ? err.message : String(err)}). Run \`pnpm dev\` and open the page in a browser.`,
    };
  }
}

async function readStdin() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** `values` names flags that always take the next argument, even "" or text starting with "--" (Mermaid edges). */
function parseFlags(argv, values = new Set()) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok.startsWith('--')) {
      const key = tok.slice(2);
      const next = argv[i + 1];
      if (values.has(key) && next !== undefined) {
        flags[key] = next;
        i++;
      } else if (next && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(tok);
    }
  }
  return { positional, flags };
}


// ---------------------------------------------------------------------------
// Capture notes
// ---------------------------------------------------------------------------

function sessionId() {
  return (
    process.env.CLAUDE_CODE_SESSION_ID ||
    process.env.CODEX_THREAD_ID ||
    process.env.CODEX_SESSION_ID ||
    process.env.DIAFLEX_SESSION_ID ||
    `shell-${process.ppid}`
  );
}

const GUIDE_DIR = '.agents/skills/diaflex';
/** Read only what the task needs. */
const GUIDES = {
  always: `${GUIDE_DIR}/SKILL.md (what a page can hold, how to write, edit and check it)`,
  diagrams: `${GUIDE_DIR}/references/diagrams.md`,
  sketches: '.agents/skills/diaflex-drawing/SKILL.md (taste), then ' + `${GUIDE_DIR}/references/canvases.md (format)`,
  '3D': 'src/scene/README.md',
  'mappings and linked pages': `${GUIDE_DIR}/references/mappings.md`,
  'answering captured questions': `${GUIDE_DIR}/references/captures.md`,
  'every live action, toggles, export, no server': `${GUIDE_DIR}/references/actions.md`,
};

const HOW_TO_ANSWER = [
  'Answer each note in Diaflex (details: .agents/skills/diaflex/references/captures.md).',
  'Open `image` (if present) to see exactly what the user framed and marked; `where` says which page/block/tab it is.',
  'A note with `parts` holds several picks (numbered 1..N, each with its own image, text and pickedId); the question may refer to them by number.',
  'Start from the picks and text; open `layers.fullScreen` only when the surroundings matter; run `layers.source` when you will edit or extend that block.',
  'capture: page = asked with nothing selected. The question is the whole request; where.onScreen is context, not a target; its text and title are what was visible, not the whole block. Follow-ups (lost, next, deeper, why) are answered on that page, new topics get a new page. write/concise = 2-5 sentences near the visible part. You choose the form and size.',
  'Depth is relative to the selection. For deeper, unpack the mechanism with evidence, worked steps and edge cases. For simpler, explain the same idea in plain words with a familiar example. Keep the requested format and placement.',
  'diagram/map or legacy write/map = update the pinned Mappings diagrams per the note instructions, even without a question.',
  'write/toggle, draw/toggle or diagram/toggle = pipe mixed Markdown into pnpm diaflex toggle <noteId> --title "<question>". Use the returned blockId for done. For an ambiguous selection, inspect note --source and pass --after-text "<unique quote>".',
  'write/beside = splitBlockIntoColumns with pageRef, blockId and content. Put a short explanation beside the visual. For follow-ups reuse the example and edit the existing explanation.',
  'draw/overlay = read the diagram tab, then cmd setOverlay with pageRef, blockId, tab, anchor node ID and compact elements relative to its top left. Render and inspect. Keep the underlying diagram intact.',
  'draw/nest or diagram/nest = create a linked child page. Pipe the answer Markdown into pnpm diaflex nest <id> --title "<title>". Put the requested visual fence first to open the result in focus from a linked canvas. Check the saved link on the captured tab.',
  'Keep the reader in place. Use page and block ids and render with --tab. Use setTab only when asked to switch.',
  'intent: auto = you pick form and place; draw/extend = patchSketch the same tab; draw/redraw = cleaner version in a new sketch tab;',
  'diagram = answer with a Mermaid diagram (diagram/extend updates the same diagram, nest creates a child, other variants add a diagram tab);',
  'draw/reframe = same idea from another angle in a new tab; draw/new-tab = follow-up tab; write/below = markdown right after the block',
  '(addMarkdown with afterBlockId); write/concise = 2-5 sentence markdown below the block; write/new-page = child page of the note page.',
  'Batch mode each = answer every note as above; overview = ONE new top-level page that explains all notes together (sections per note,',
  'linking back with [[Page]]); concise = one short page or section with a few sentences per note so the user can pick what to expand.',
  'When a note is answered run: pnpm diaflex done <id> --page-id <pageId> --page "<page>" --block <blockId> [--tab <tabId>] --summary "<one line>".',
].join(' ');

function printBatches(batches, { listening }) {
  const out = {
    ok: true,
    batches: batches.map((b) => ({
      batchId: b.batchId,
      mode: b.mode,
      notes: b.notes.map((n) => notes.describeNote(ROOT, n)),
    })),
    howTo: HOW_TO_ANSWER,
    ...(listening
      ? {
          next: process.env.CODEX_THREAD_ID
            ? 'Keep the Codex subscription running across sends. Do not start a second listener.'
            : 'After answering, run `pnpm diaflex wait` in the background again (it keeps this chat\'s name).',
        }
      : {}),
  };
  console.log(JSON.stringify(out, null, 2));
}

async function readHookInput() {
  try {
    const raw = await readStdin();
    return raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

async function runNotesCommand(sub, rest) {
  const { positional, flags } = parseFlags(rest);

  if (sub === 'listeners') {
    const sid = sessionId();
    const listeners = notes.listListeners(ROOT)
      .filter(l => l.alive)
      .map(({ sessionId, name, startedAt }) => ({
        sessionId, name, current: sessionId === sid, startedAt: new Date(startedAt).toISOString(),
      }));
    console.log(JSON.stringify({ ok: true, listeners }, null, 2));
    return;
  }

  if (sub === 'notes') {
    const all = notes.listNotes(ROOT);
    const status = typeof flags.status === 'string' ? flags.status : null;
    const shown = all.filter((n) => (status ? n.status === status : flags.all ? true : n.status !== 'done'));
    console.log(
      JSON.stringify(
        { ok: true, count: shown.length, total: all.length, notes: shown.map((n) => notes.describeNote(ROOT, n)) },
        null,
        2
      )
    );
    return;
  }

  if (sub === 'note') {
    const n = notes.readNote(ROOT, positional[0] ?? '');
    if (!n) throw new Error(`Note not found: ${positional[0] ?? ''}`);
    if (flags.source) {
      if (!n.anchor?.pageId) throw new Error('This note has no page to read source from');
      const out = await dispatch('getPage', { ref: n.anchor.pageId });
      if (!out?.ok) {
        console.log(JSON.stringify({ ok: false, error: `Dev server not reachable or page missing: ${out?.error ?? 'no response'}` }));
        process.exitCode = 1;
        return;
      }
      const page = out.result;
      const wanted = notes.noteBlockIds(n);
      const found = [];
      const walk = (blocks) => {
        for (const b of blocks ?? []) {
          if (wanted.includes(b.id)) found.push(b);
          else if (b.type === 'toggle') walk(b.blocks);
          else if (b.type === 'columns') for (const col of b.columns ?? []) walk(col);
        }
      };
      walk(page.blocks);
      const tabFor = new Map([[n.anchor.blockId, n.anchor.sketchTabId]]);
      for (const p of n.capture?.parts ?? []) if (p.anchor?.blockId && p.anchor.sketchTabId) tabFor.set(p.anchor.blockId, p.anchor.sketchTabId);
      for (const h of n.anchor.hits ?? []) if (h.tabId) tabFor.set(h.blockId, h.tabId);
      const blocks = found.map((b) => {
        // Mixed canvas: only the tab the note was captured on
        const tab = tabFor.get(b.id);
        if (Array.isArray(b.tabs) && tab) {
          const t = b.tabs.find((x) => x.id === tab);
          if (t) return { ...b, tabs: [t] };
        }
        return b;
      });
      console.log(
        JSON.stringify(
          {
            ok: true,
            page: { id: page.id, title: page.title, kind: page.kind },
            ...(page.kind === 'pdf' ? { pdf: page.pdf } : {}),
            blocks,
            ...(wanted.length === 0 && page.kind !== 'pdf' ? { note: 'Note is not tied to a block; showing none. Use `pnpm diaflex page` for the whole page.' } : {}),
          },
          null,
          2
        )
      );
      return;
    }
    console.log(JSON.stringify({ ok: true, note: notes.describeNote(ROOT, n), raw: n }, null, 2));
    return;
  }

  if (sub === 'inbox') {
    if (flags.peek) {
      const pending = notes.pendingBatches(ROOT, sessionId());
      printBatches(pending, { listening: false });
      return;
    }
    const won = notes.claimPending(ROOT, sessionId());
    if (won.length === 0) {
      console.log(JSON.stringify({ ok: true, batches: [], message: 'No notes waiting for AI.' }));
      return;
    }
    printBatches(won, { listening: Boolean(notes.readListener(ROOT, sessionId())) });
    return;
  }

  if (sub === 'subscribe') {
    const { subscribe } = await import('./subscribe.mjs');
    const stop = subscribe(ROOT, process.env.CODEX_THREAD_ID, undefined, flags.name);
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, stop);
    console.log('Subscribed to Diaflex Send events for this Codex thread.');
    return;
  }

  if (sub === 'wait') {
    const sid = sessionId();
    const timeoutSec = flags.timeout ? Number(flags.timeout) : 0;
    // A restart without --name keeps the name this session listened under before.
    const name = typeof flags.name === 'string' ? flags.name : notes.readListener(ROOT, sid)?.name;
    notes.registerListener(ROOT, sid, process.pid, name);
    const stopListening = () => {
      notes.removeListener(ROOT, sid);
      process.exit(0);
    };
    process.on('SIGTERM', stopListening);
    process.on('SIGINT', stopListening);
    process.on('SIGHUP', stopListening);

    const { dir } = notes.notesPaths(ROOT);
    fs.mkdirSync(dir, { recursive: true });
    const started = Date.now();
    await new Promise((resolve) => {
      let busy = false;
      let watcher = null;
      let poll = null;
      const check = () => {
        if (busy) return;
        busy = true;
        try {
          const won = notes.claimPending(ROOT, sid);
          if (won.length > 0) {
            watcher?.close();
            clearInterval(poll);
            printBatches(won, { listening: true });
            resolve();
            return;
          }
          if (timeoutSec > 0 && Date.now() - started > timeoutSec * 1000) {
            watcher?.close();
            clearInterval(poll);
            console.log(JSON.stringify({ ok: true, batches: [], message: 'Timed out, no notes sent.' }));
            resolve();
          }
        } finally {
          busy = false;
        }
      };
      try {
        watcher = fs.watch(dir, () => setTimeout(check, 80));
      } catch {
        watcher = null;
      }
      // Local file check only (no network, no tokens): a fallback in case fs events are missed.
      poll = setInterval(check, 3000);
      check();
    });
    return;
  }

  if (sub === 'unlisten') {
    const rec = notes.readListener(ROOT, sessionId());
    if (rec && notes.isPidAlive(rec.pid)) {
      try {
        process.kill(rec.pid, 'SIGTERM');
      } catch {
        // ignore
      }
    }
    notes.removeListener(ROOT, sessionId());
    console.log(JSON.stringify({ ok: true, message: 'Stopped listening for Diaflex notes in this session.' }));
    return;
  }

  if (sub === 'done' || sub === 'requeue' || sub === 'send') {
    if (positional.length === 0) throw new Error(`Usage: pnpm diaflex ${sub} <noteId...>`);
    if (sub === 'send') {
      const req = notes.sendNotes(ROOT, positional, flags.mode, flags.to);
      console.log(JSON.stringify({ ok: true, ...req }, null, 2));
      return;
    }
    const updated = [];
    for (const id of positional) {
      if (sub === 'requeue') {
        updated.push(notes.updateNote(ROOT, id, { status: 'queued' }));
        continue;
      }
      const answer = {
        ...(flags.page ? { pageTitle: String(flags.page) } : {}),
        ...(flags['page-id'] ? { pageId: String(flags['page-id']) } : {}),
        ...(flags.block ? { blockId: String(flags.block) } : {}),
        ...(flags.tab ? { sketchTabId: String(flags.tab) } : {}),
        ...(flags.summary ? { summary: String(flags.summary) } : {}),
      };
      updated.push(notes.updateNote(ROOT, id, { status: 'done', answer }));
    }
    console.log(JSON.stringify({ ok: true, notes: updated.map((n) => ({ id: n.id, status: n.status })) }, null, 2));
    return;
  }

  if (sub === 'hook') {
    // Claude Code hooks (see .claude/settings.json). Never fail loudly: a hook error must not block the user.
    const kind = positional[0];
    const input = await readHookInput();
    const sid = input.session_id || sessionId();
    const pending = notes.pendingBatches(ROOT, sid);
    const pendingCount = pending.reduce((sum, b) => sum + b.notes.length, 0);

    if (kind === 'prompt') {
      // Only nudge sessions that opted in with /listen (a listener record exists, even if its process ended)
      if (pendingCount === 0 || !notes.readListener(ROOT, sid)) return;
      console.log(
        `Diaflex: the user sent ${pendingCount} capture note(s) to AI from the app that no session has claimed yet. ` +
          'If this session is working with the user in Diaflex, run `pnpm diaflex inbox` to claim and answer them.'
      );
      return;
    }

    if (kind === 'stop') {
      if (input.stop_hook_active) return;
      const rec = notes.readListener(ROOT, sid);
      if (!rec || notes.isPidAlive(rec.pid)) return;
      const reason =
        'This session listens for Diaflex notes, but the listener is not running. ' +
        'Before ending the turn, run `pnpm diaflex wait` with run_in_background: true (it keeps this chat\'s name)' +
        (pendingCount > 0 ? ` (${pendingCount} note(s) are already waiting, it will return them at once).` : '.') +
        ' To stop listening instead, run `pnpm diaflex unlisten`.';
      console.log(JSON.stringify({ decision: 'block', reason }));
      return;
    }
    return;
  }

  throw new Error(`Unknown notes command: ${sub}`);
}

const NOTES_COMMANDS = new Set(['notes', 'note', 'inbox', 'listeners', 'subscribe', 'wait', 'unlisten', 'done', 'requeue', 'send', 'hook']);

const HELP = `Diaflex Live CLI

Start pnpm dev in this checkout, then open its local URL in a browser.
Run pnpm diaflex start to see what the reader has open and which guide covers what.
For raw JSON use node scripts/diaflex.mjs or pnpm --silent diaflex.
See .agents/skills/diaflex/SKILL.md for examples and the capture workflow.

Commands:
  pnpm diaflex start                    what the reader is looking at, waiting questions and which guide covers what (begin here)
  pnpm diaflex install-skill [--remove]   let agents in other repositories find Diaflex, with one small skill in your home folder
  pnpm diaflex health                  server URL and number of connected tabs
  pnpm diaflex context [--brief]       visible tab source and sibling tab index, or just the index
  pnpm diaflex tabs [--page <ref> --block <id>]
  pnpm diaflex tab [title|id] [--page <ref> --block <id>]   read one tab without switching
  pnpm diaflex pages                    every page with block summaries (large: prefer tree)
  pnpm diaflex create --title "<title>" [--parent <page>] [--file path.md] [--reveal]   Markdown from a file or stdin, opens only with --reveal
  pnpm diaflex toggle <noteId> --title "<question>" [--file path.md]    insert a collapsed answer after a capture, from file or stdin
  pnpm diaflex toggle --page <id> --title "<question>" [--block <id> [--after-text "<quote>"] | --inside <toggleId>] [--file path.md]
  pnpm diaflex tree [pageIdOrTitle] [--depth N]   one line per page "title [id]"; with a page: its subtree, parentId and next number
  pnpm diaflex check <pageIdOrTitle> [--parent <id>]   unresolved links, bad @drill nodes, em-dashes, wrong parent, children missing from the index
  pnpm diaflex edit --page <id> --block <id> [--tab <id>] (--old "<exact>" --new "<text>" | --append "<text>") [--dry-run]   change a Markdown block or diagram tab (default main) in place; "-" reads the text from stdin
  pnpm diaflex add-page --parent <id> --title "<title>" [--short ..] [--cue ..] [--dry-run]   add-note for any page with an "## Index" heading
  pnpm diaflex mappings [term] [--page <id>]   concepts and relations on every Mappings diagram, or where one term is mapped
  pnpm diaflex find "<words>" [--in <page>] [--limit N]   search titles, diagram concepts, headings and text, with IDs
  pnpm diaflex notes-index [--parent <id>]   Notes page ID, next number, one line per note (title, ID, index cue)
  pnpm diaflex add-note --title "<title>" [--short "<index label>"] [--cue "<one line>"] [--parent <id>] [--dry-run]   Markdown on stdin: numbered child of Notes plus one index bullet, in the background
  pnpm diaflex cmd moveBlock '{"pageRef":"pg-...","blockId":"blk-...","direction":"up"}'  move a block among its siblings
  pnpm diaflex page [pageIdOrTitle]
  pnpm diaflex markdown [pageIdOrTitle] [--json]   raw Markdown, or {ok, markdown} with --json
  pnpm diaflex library "<words>" [--png out.png]   ready-made pictures (server, person, cloud) from saved items and the official Excalidraw catalog, with IDs; --png draws them on one numbered sheet
  pnpm diaflex library --pack <source> --png out.png   every picture in one pack, for packs that do not name their items
  pnpm diaflex insert "<words or id>[=label]" ["<another>" ...] --page <id> [--block <id> [--tab <title|id>]] [--size 120] [--x N --y N] [--title "<new sketch>"]   place pictures in a sketch, left to right; returns readable IDs for arrows and links; without --block it adds a sketch
  pnpm diaflex preview <itemId> [out.png]   one item at its own size
  pnpm diaflex save-item "<name>" --page <id> --block <id> [--tab <title|id>] [--ids "a,b"] [--replace]   keep a sketch, or some of its shapes, as a picture to insert again
  pnpm diaflex catalog [query]         packs in the official catalog
  pnpm diaflex import-library <source|./file.excalidrawlib> [--list | --items "name,name"]   save a whole pack or named items; --list shows names and numbers
  pnpm diaflex render [outPath] [--page <ref>] [--block <id>] [--tab <title|id>] [--pdf-page <N>] [--inline <N>] [--theme light|dark] [--clean] [--frame <N,N>] [--view <saved|iso|top|front|side|all>] [--set <id=value>] [--live]
  pnpm diaflex screenshot [outPath] [--pane active|<paneId|pageTitle>] [--no-sidebar]
  pnpm diaflex cmd <action> [jsonArgs]   (or pipe JSON args on stdin)
  pnpm diaflex cmd createPage '{"title":"First lesson","markdown":"Hello from Diaflex.","reveal":true}'

Diagrams, sketches and 3D scenes accept mixed tabs. Get blockId from context --brief.
  pnpm diaflex cmd addTab '{"blockId":"blk-...","type":"scene","title":"Volume","scene":{"objects":[{"id":"a","type":"tensor"}]}}'
  pnpm diaflex cmd upsertScene '{"pageRef":"pg-...","blockId":"blk-...","tab":"main","scene":{"objects":[]}}'
  pnpm diaflex cmd patchScene '{"pageRef":"pg-...","blockId":"blk-...","tab":"main","patch":{"update":[{"id":"a","color":"#ff702a"}],"add":[],"remove":[],"sliders":{"rate":0.5}}}'
  pnpm diaflex render out.png --block blk-... --frame 0,4,9 --view all --set rate=0.5   3D: a sheet of steps and views
  pnpm diaflex render out.png --block blk-... --live                                  3D: the reader's current camera and step
  pnpm diaflex cmd addTab '{"blockId":"blk-...","type":"sketch","title":"Detail","elements":[]}'
  pnpm diaflex cmd addTab '{"blockId":"blk-...","type":"diagram","title":"Flow","mermaid":"flowchart LR\\n A --> B"}'
  pnpm diaflex cmd setOverlay '{"pageRef":"pg-...","blockId":"blk-...","tab":"main","anchor":"A","elements":[]}'
  pnpm diaflex cmd setTab '{"blockId":"blk-...","tab":"main"}'
  renameTab and deleteTab also take blockId and tab. Pass title to renameTab.
  Use upsertScene, upsertDiagram, upsertSketch or patchSketch with blockId and tab to edit.
  Prefer patchScene for a 3D tab that already exists. upsertScene replaces the whole scene.
  addTab rejects duplicate titles. Pass pageRef for another page.
  Writes preserve the visible tab. createPage stays in the background unless reveal or newPane is true.

Capture notes (Space in the dev app saves to disk. Read sent notes offline. Listen only on request.)
  pnpm diaflex inbox [--peek]            claim and print notes the user sent to AI
  pnpm diaflex listeners                 show active chats and identify this session
  pnpm diaflex subscribe [--name <chat>] Codex only: wake this thread on each send (needs CODEX_THREAD_ID)
  pnpm diaflex wait [--name <chat>] [--timeout <sec>] any agent: block until notes arrive, claim them, exit (run in background; reuses the last name)
  pnpm diaflex unlisten                  stop listening in this session
  pnpm diaflex notes [--all|--status <s>] list the queue (queued, sent, working, done)
  pnpm diaflex note <id>                 one note in full
  pnpm diaflex note <id> --source        full source of the block(s) the note touches
  pnpm diaflex nest <id> --title <title>  read Markdown from stdin, create a child and link it from this capture
  pnpm diaflex done <id...> [--page <title>] [--page-id <id>] [--block <id>] [--tab <t>] [--summary <text>]
  pnpm diaflex requeue <id...>           put notes back in the queue for later
  pnpm diaflex send <id...> [--mode each|overview|concise] [--to <sessionId>]`;

// ---------------------------------------------------------------------------
// Notes page ("add to notes"): numbered children of the pinned Notes page plus one index bullet each
// ---------------------------------------------------------------------------

async function call(action, args) {
  const res = await dispatch(action, args);
  if (!res?.ok) throw new noteIndex.NoteError('BRIDGE', `${action} failed: ${res?.error ?? 'no response'}`);
  return res.result;
}

async function runAddNote(sub, rest) {
  const { flags } = parseFlags(rest);
  const parent = typeof flags.parent === 'string' ? flags.parent : undefined;
  const body = sub === 'add-note' ? await readStdin() : '';
  try {
    const { pages } = await call('listPages');
    const found = noteIndex.findNotesRoot(pages, parent);
    if (!found) throw new noteIndex.NoteError('NO_NOTES_PAGE', parent ? `no page ${parent}.` : 'no top-level page titled "Notes". Pass --parent <pageId>.');
    const root = await call('getPage', { ref: found.id });
    if (sub === 'notes-index') {
      const { indexBlockId, next, lines } = noteIndex.describeNotes(pages, root);
      return { ok: true, notesPageId: root.id, indexBlockId, next, notes: lines };
    }
    const plan = noteIndex.planNote({
      pages, root, body,
      title: typeof flags.title === 'string' ? flags.title : '',
      short: typeof flags.short === 'string' ? flags.short : '',
      cue: typeof flags.cue === 'string' ? flags.cue : '',
    });
    if (flags['dry-run']) {
      return {
        ok: true, dryRun: true, parentId: root.id, title: plan.title, indexBlockId: plan.block.id,
        indexLine: noteIndex.formatIndexLine('pg-<new>', plan.label, plan.cue), warnings: plan.warnings,
      };
    }
    const created = await call('createPage', { parent: root.id, title: plan.title, markdown: plan.markdown });
    plan.warnings.push(...(created.warnings ?? []));
    const line = noteIndex.formatIndexLine(created.pageId, plan.label, plan.cue);
    let content;
    try {
      // Re-read right before writing so a concurrent edit to the index is not lost.
      const fresh = await call('getPage', { ref: root.id });
      const block = noteIndex.findIndexBlock(fresh.blocks);
      if (!block) throw new noteIndex.NoteError('NO_INDEX', `the index block on ${root.id} disappeared.`);
      content = noteIndex.appendIndexLine(block.content, line);
      await call('updateMarkdown', { pageRef: root.id, blockId: block.id, content, was: block.content });
    } catch (err) {
      await dispatch('deletePage', { ref: created.pageId });
      throw new noteIndex.NoteError('INDEX_WRITE', `${err.message} The new page ${created.pageId} was moved to Trash.`);
    }
    const after = await call('listPages');
    const page = after.pages.find((p) => p.id === created.pageId);
    const check = noteIndex.findIndexBlock((await call('getPage', { ref: root.id })).blocks);
    const warnings = [...plan.warnings];
    if (page?.parentId !== root.id) warnings.push(`Verify: ${created.pageId} is not a child of ${root.id}.`);
    if (check?.content !== content) warnings.push('Verify: the index changed after this write; check it.');
    return { ok: true, pageId: created.pageId, title: plan.title, parentId: root.id, indexBlockId: check?.id, indexLine: line, warnings };
  } catch (err) {
    if (err instanceof noteIndex.NoteError) return { ok: false, error: err.message };
    throw err;
  }
}

// ---------------------------------------------------------------------------
// tree, check, edit: one call, compact result
// ---------------------------------------------------------------------------

const EDIT_VALUES = new Set(['page', 'block', 'tab', 'old', 'new', 'append']);

async function runPageTool(sub, rest) {
  const { positional, flags } = parseFlags(rest, sub === 'edit' ? EDIT_VALUES : new Set());
  const ref = positional.join(' ').trim();
  try {
    if (sub === 'tree') {
      const { pages } = await call('listPages');
      const depth = flags.depth !== undefined ? Number(flags.depth) : Infinity;
      if (!ref) return { ok: true, lines: tools.pageTree(pages, null, depth) };
      const root = tools.findPageRef(pages, ref);
      if (!root) throw new tools.ToolError('NO_PAGE', `no page ${ref}.`);
      const full = await call('getPage', { ref: root.id });
      return {
        ok: true, pageId: root.id, title: root.title, parentId: root.parentId ?? null,
        next: tools.nextChildNumber(pages, full), lines: tools.pageTree(pages, root.id, depth),
      };
    }

    if (sub === 'check') {
      if (!ref) throw new tools.ToolError('NO_PAGE', 'pass a page ID or title.');
      const page = await call('getPage', { ref });
      const { pages } = await call('listPages');
      const parent = typeof flags.parent === 'string' ? flags.parent : undefined;
      return { ok: true, pageId: page.id, title: page.title, ...tools.checkPage(page, pages, { parent }) };
    }

    // edit
    if (typeof flags.page !== 'string' || typeof flags.block !== 'string') {
      throw new tools.ToolError('NO_TARGET', 'pass --page <id> and --block <id> (and --tab for a canvas tab other than main).');
    }
    if ((typeof flags.old === 'string') === (flags.append !== undefined)) {
      throw new tools.ToolError('NO_EDIT', 'pass either --old "<exact text>" --new "<text>" or --append "<text>".');
    }
    const stdinText = async () => (await readStdin()).replace(/\n$/, '');
    const page = await call('getPage', { ref: flags.page });
    const block = tools.pageSources(page).find((s) => s.blockId === flags.block);
    if (!block) throw new tools.ToolError('NO_BLOCK', `no block ${flags.block} on ${page.id}.`);
    let source;
    let tabId = null;
    if (block.type === 'markdown') {
      source = block.text;
    } else {
      const tab = await call('getTab', { pageRef: page.id, blockId: flags.block, tab: typeof flags.tab === 'string' ? flags.tab : 'main' });
      if (tab.type !== 'diagram') {
        throw new tools.ToolError('NOT_TEXT', `${flags.block}/${tab.tabId} is a ${tab.type}. Use cmd ${tab.type === 'scene' ? 'patchScene' : 'patchSketch'} with update by element ID.`);
      }
      source = tab.mermaid;
      tabId = tab.tabId;
    }
    if (typeof flags.old === 'string' && flags.new === undefined) {
      throw new tools.ToolError('NO_EDIT', 'pass --new "<text>" ("" deletes, "-" reads stdin).');
    }
    const given = typeof flags.old === 'string' ? flags.new : flags.append;
    const added = typeof given === 'string' && given !== '-' ? given : await stdinText();
    const next = typeof flags.old === 'string' ? tools.replaceOnce(source, flags.old, added) : tools.appendText(source, added);
    if (next === source) throw new tools.ToolError('NO_CHANGE', 'the edit leaves the source unchanged.');
    const warnings = [];
    if (added.includes('\u2014')) warnings.push('Em-dash (U+2014) in the new text.');
    // [[...]] in Mermaid is a node shape. Only @drill and explicit links name pages there.
    const links = block.type === 'markdown' ? added : added.replace(/\[\[|\]\]/g, '');
    if (/\[\[|@drill|diaflex:\/\//.test(links)) {
      const { pages } = await call('listPages');
      const bad = noteIndex.unresolvedLinks(links, pages);
      if (bad.length) warnings.push(`Unresolved links: ${bad.join(', ')}`);
    }
    for (const m of added.matchAll(/@drill\s+(\S+)/g)) {
      if (block.type !== 'markdown' && !tools.mermaidHasId(next, m[1])) warnings.push(`@drill ${m[1]} names no node or subgraph.`);
    }
    const before = source.split('\n').length;
    const after = next.split('\n').length;
    const target = { pageId: page.id, blockId: flags.block, ...(tabId ? { tabId } : {}), type: block.type === 'markdown' ? 'markdown' : 'diagram' };
    if (flags['dry-run']) return { ok: true, dryRun: true, ...target, lines: `${before} -> ${after}`, warnings };
    if (block.type === 'markdown') {
      await call('updateMarkdown', { pageRef: page.id, blockId: flags.block, content: next, was: source });
      const fresh = tools.pageSources(await call('getPage', { ref: page.id })).find((s) => s.blockId === flags.block);
      if (fresh?.text !== next) warnings.push('Verify: the block differs from what was written; read it back.');
    } else {
      const res = await call('upsertDiagram', { pageRef: page.id, blockId: flags.block, tab: tabId, mermaid: next });
      warnings.push(...(res.warnings ?? []));
      const fresh = await call('getTab', { pageRef: page.id, blockId: flags.block, tab: tabId });
      const missing = tools.droppedLines(added, fresh.mermaid);
      if (missing.length) warnings.push(`Not found in the saved diagram, read it back: ${missing.slice(0, 3).join(' | ')}`);
    }
    return { ok: true, ...target, lines: `${before} -> ${after}`, warnings };
  } catch (err) {
    if (err instanceof tools.ToolError || err instanceof noteIndex.NoteError) return { ok: false, error: err.message };
    throw err;
  }
}

// ---------------------------------------------------------------------------
// library, insert: ready-made pictures for sketches
// ---------------------------------------------------------------------------

/** Saved items by ID, catalog items (author/pack#number) downloaded with their shapes. */
async function libraryPicks(found) {
  const remote = found.filter((f) => !f.saved && /^[^#]+\/[^#]+#\d+$/.test(f.id));
  const saved = remote.length ? new Set((await call('searchLibrary', { query: '' })).map((i) => i.id)) : new Set();
  const wanted = remote.filter((f) => !saved.has(f.id));
  const items = new Map((await loadItems(wanted)).map((item, i) => [wanted[i].id, item]));
  return found.map(({ id, title, label }) => ({ id, title, label, ...(items.has(id) ? { item: items.get(id) } : {}) }));
}

const savedItems = async () => (await call('searchLibrary', { query: '' }))
  .map((i) => ({ id: i.id, title: i.title, pack: i.pack, about: i.labels, saved: true, boost: 14 }));

async function runLibrary(rest) {
  const { positional, flags } = parseFlags(rest);
  const query = positional.join(' ').trim();
  const saved = await savedItems();
  const show = ({ id, title, pack, saved: own }) => ({ id, title, ...(pack ? { pack } : {}), ...(own ? { saved: true } : {}) });
  if (!query && !flags.pack) {
    return { ok: true, saved: saved.length, result: saved.slice(0, 40).map(show),
      next: 'Search saved items and the official catalog: pnpm diaflex library "<words>" --png out.png' };
  }
  let items = [], unnamed = [], note;
  const drawSheet = async (picks) => {
    if (!flags.png || !picks.length) return {};
    const image = await call('previewLibrary', { items: picks });
    const file = path.resolve(typeof flags.png === 'string' ? flags.png : path.join(tmpdir(), `diaflex-library-${Date.now()}.png`));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(image.dataURL.split(',')[1], 'base64'));
    return { png: file };
  };
  if (typeof flags.pack === 'string') {
    const pack = await loadPack(flags.pack);
    const source = flags.pack.replace(/\.excalidrawlib$/, '');
    const all = pack.libraryItems.map((item) => ({ id: `${source}#${item.number}`, title: item.name, item }));
    const shown = (query ? rankItems(query, all) : all).slice(0, 40);
    return { ok: true, ...await drawSheet(shown), total: all.length, result: shown.map(show) };
  }
  try {
    ({ items, unnamed } = await catalogItems());
  } catch (err) {
    note = err.message;
  }
  // A saved item keeps its own ID, so its catalog twin is dropped.
  const own = new Set(saved.map((i) => `${i.pack}/${i.title}`));
  const found = rankItems(query, [...saved, ...items.filter((i) => !own.has(`${i.pack}/${i.title}`))]).slice(0, 15);
  const packs = rankPacks(query, unnamed).slice(0, 3);
  if (!found.length && !note) note = 'No picture has that name. Try a plainer word, open a pack below, or draw it with shapes.';
  return { ok: true, ...(flags.png ? await drawSheet(await libraryPicks(found)) : {}), result: found.map(show),
    ...(packs.length ? { packsWithoutItemNames: packs } : {}), ...(note ? { note } : {}) };
}

async function runInsert(rest) {
  const { positional, flags } = parseFlags(rest);
  if (!positional.length || typeof flags.page !== 'string') {
    return { ok: false, error: 'Usage: pnpm diaflex insert "<words or id>[=label]" ["<another>" ...] --page <id> [--block <id>] [--tab <title|id>] [--size 120].' };
  }
  const number = (key) => flags[key] === undefined ? undefined : Number(flags[key]);
  const saved = await savedItems();
  let catalogued, offline;
  const found = [];
  for (const text of positional) {
    const at = text.indexOf('=');
    const query = (at < 0 ? text : text.slice(0, at)).trim();
    const label = at < 0 ? undefined : text.slice(at + 1).trim();
    let item = saved.find((i) => i.id === query) ?? (/^[^#\s]+#\d+$/.test(query) ? { id: query } : undefined);
    // A saved item with exactly this name needs no network. One drawn here wins, whatever text is in it.
    const exact = saved.filter((i) => i.title.toLowerCase() === query.toLowerCase());
    item ??= exact.find((i) => !i.pack) ?? exact.find((i) => !wordy(i.title, i.about));
    if (!item) {
      catalogued ??= await catalogItems().then((c) => c.items, (err) => { offline = err; return []; });
      const best = rankItems(query, [...saved, ...catalogued]).slice(0, 5);
      for (const option of best) {
        const text = option.saved ? option.about : itemText((await loadItems([option]))[0]);
        if (!wordy(option.title, text)) { item = option; break; }
      }
      item ??= best[0];
    }
    if (!item && offline) throw offline;
    if (!item) return { ok: false, error: `No picture found for "${query}". Nothing was inserted. Try a plainer word or draw it with shapes.` };
    found.push({ ...item, label });
  }
  return dispatch('insertLibrary', {
    items: await libraryPicks(found), pageRef: flags.page, blockId: flags.block, tab: flags.tab, title: flags.title,
    size: number('size') ?? 120, x: number('x'), y: number('y'),
  });
}

/** Everything an agent needs before its first answer, in one call. */
async function start() {
  const ctx = await dispatch('getContext', { brief: true });
  if (!ctx.ok) return ctx;
  const c = ctx.result;
  const waiting = notes.pendingBatches(ROOT, sessionId()).flatMap((b) => b.notes);
  return {
    ok: true,
    reader: {
      ...(c.editMode ? { editing: true } : {}),
      ...(c.lightbox ? { fullScreen: c.lightbox } : {}),
      panes: c.openPanes.map((p) => (p.empty ? { empty: true } : {
        page: p.pageTitle, pageId: p.pageId, ...(p.path ? { path: p.path, parentId: p.parentId } : {}),
        ...(p.isActive && c.openPanes.length > 1 ? { active: true } : {}),
        ...(p.pdf ? { pdf: { file: p.pdf.fileName, page: p.pdf.currentPage, selected: p.pdf.selectedText } } : {}),
        ...(p.focusedBlockId ? { focusedOn: p.focusedBlockId } : {}),
        onScreen: p.visibleBlocks.map((b) => ({
          blockId: b.id, type: b.activeTabType ?? b.type, title: b.section ?? b.title ?? undefined,
          ...(b.activeTab && b.activeTab !== 'main' ? { tabId: b.activeTab } : {}),
          ...(b.tabs?.length > 1 ? { tabs: b.tabs.length } : {}),
          ...(b.text ? { text: b.text.length > 600 ? `${b.text.slice(0, 600)}...` : b.text } : {}),
          ...(b.selection ? { selected: b.selection } : {}),
        })),
        ...(p.closedToggles ? { closedToggles: p.closedToggles } : {}),
      })),
    },
    questionsWaiting: waiting.length,
    ...(waiting.length ? { next: 'Run pnpm diaflex inbox to claim and answer them.' } : {}),
    guidesIn: ROOT,
    guides: GUIDES,
  };
}

async function main() {
  const [, , rawSub, ...rest] = process.argv;
  const sub = rawSub === '--' ? rest.shift() : rawSub;

  if (!sub || sub === 'help' || sub === '--help' || sub === '-h') {
    console.log(HELP);
    return;
  }

  // `<command> --help` must never run the command (wait would register a listener and block, inbox would claim notes).
  if (rest.some((a) => a === '--help' || a === '-h')) {
    const lines = HELP.split('\n').filter((l) => l.startsWith(`  pnpm diaflex ${sub} `) || l === `  pnpm diaflex ${sub}`);
    console.log(lines.length ? `${lines.join('\n')}\n\nRun \`pnpm diaflex help\` for all commands.` : HELP);
    return;
  }

  if (NOTES_COMMANDS.has(sub)) {
    await runNotesCommand(sub, rest);
    return;
  }

  let out;
  if (sub === 'install-skill') {
    out = installSkill(ROOT, homedir(), { remove: rest.includes('--remove') });
  } else if (sub === 'health') {
    out = await dispatch('health');
  } else if (sub === 'context') {
    out = await dispatch('getContext', { brief: rest.includes('--brief') });
  } else if (sub === 'tabs' || sub === 'tab') {
    const { positional, flags } = parseFlags(rest);
    out = await dispatch(sub === 'tabs' ? 'listTabs' : 'getTab', {
      pageRef: flags.page, blockId: flags.block, tab: flags.tab || positional.join(' ') || undefined,
    });
  } else if (sub === 'mappings') {
    const { positional, flags } = parseFlags(rest);
    out = await dispatch('mappings', { query: positional.join(' '), page: flags.page });
  } else if (sub === 'find') {
    const { positional, flags } = parseFlags(rest);
    const query = positional.join(' ').trim();
    out = query ? await dispatch('find', { query, root: flags.in, limit: flags.limit })
      : { ok: false, error: 'Pass words to look for, such as pnpm diaflex find "split brain".' };
  } else if (sub === 'start') {
    out = await start();
  } else if (sub === 'pages') {
    out = await dispatch('listPages');
  } else if (sub === 'create') {
    const { values: flags } = parseArgs({
      args: rest,
      options: {
        title: { type: 'string' }, parent: { type: 'string' },
        file: { type: 'string' }, reveal: { type: 'boolean' },
      },
    });
    if (!flags.title?.trim() || flags.parent?.trim() === '' || flags.file?.trim() === '') {
      throw new Error('Usage: pnpm diaflex create --title "<title>" [--parent <page>] [--file path.md] [--reveal]');
    }
    const markdown = flags.file ? fs.readFileSync(flags.file, 'utf8') : await readStdin();
    if (!markdown.trim()) throw new Error('Supply nonempty Markdown with --file path.md or pipe it into stdin.');
    out = await dispatch('createPage', {
      title: flags.title.trim(), parent: flags.parent, markdown, reveal: Boolean(flags.reveal),
    });
  } else if (sub === 'page') {
    out = await dispatch('getPage', { ref: rest.join(' ') || undefined });
  } else if (sub === 'markdown') {
    const json = rest.includes('--json');
    const ref = rest.filter((a) => a !== '--json').join(' ') || undefined;
    out = await dispatch('exportPageMarkdown', { ref });
    if (out.ok && typeof out.result === 'string' && json) {
      console.log(JSON.stringify({ ok: true, ref: ref ?? null, markdown: out.result }));
      return;
    }
    if (out.ok && typeof out.result === 'string') {
      process.stdout.write(out.result);
      return;
    }
  } else if (sub === 'catalog') {
    out = { ok: true, result: await catalog(rest.join(' ')) };
  } else if (sub === 'import-library') {
    const { positional, flags } = parseFlags(rest);
    const pack = await loadPack(positional[0], flags.items);
    out = flags.list
      ? { ok: true, result: pack.libraryItems.map(item => `${item.number} ${item.name}`) }
      : await dispatch('importLibrary', { pack });
  } else if (sub === 'library') {
    out = await runLibrary(rest);
  } else if (sub === 'save-item') {
    const { positional, flags } = parseFlags(rest);
    const name = positional.join(' ').trim();
    if (!name || typeof flags.page !== 'string' || typeof flags.block !== 'string') {
      throw new Error('Use save-item "<name>" --page <id> --block <id> [--tab <title|id>] [--ids "a,b"] [--replace].');
    }
    out = await dispatch('saveLibraryItem', {
      name, pageRef: flags.page, blockId: flags.block, ...(flags.tab ? { tab: String(flags.tab) } : {}),
      ...(flags.ids ? { ids: String(flags.ids).split(',').map(id => id.trim()).filter(Boolean) } : {}),
      ...(flags.replace ? { replace: true } : {}),
    });
  } else if (sub === 'insert') {
    out = await runInsert(rest);
  } else if (sub === 'render' || sub === 'preview') {
    const { positional, flags } = parseFlags(rest);
    const item = sub === 'preview' ? positional.shift() : undefined;
    if (sub === 'preview' && !item) throw new Error('Supply an item ID from pnpm diaflex library <words>.');
    const outPath = positional[0] || path.join(tmpdir(), `diaflex-render-${Date.now()}.png`);
    const pdfPageNum = flags['pdf-page'] ? parseInt(String(flags['pdf-page']), 10) : NaN;
    const args = {
      ...(flags.page ? { pageRef: flags.page } : {}),
      ...(flags.block ? { blockId: flags.block } : {}),
      ...(flags.tab ? { tab: String(flags.tab) } : {}),
      ...(flags.clean ? { clean: true } : {}),
      ...(flags.inline ? { inline: Number(flags.inline) } : {}),
      ...(Number.isFinite(pdfPageNum) ? { pdfPage: pdfPageNum } : {}),
      ...(flags.theme === 'light' || flags.theme === 'dark' ? { theme: flags.theme } : {}),
    };
    // 3D scenes: several steps or views become one sheet, so motion and hidden sides can be checked at once.
    const list = (flag) => String(flag).split(',').map(v => v.trim()).filter(Boolean);
    const scene = {
      ...(flags.frame !== undefined ? { frames: list(flags.frame).map(Number) } : {}),
      ...(flags.view ? { views: list(flags.view).flatMap(v => v === 'all' ? ['saved', 'top', 'front', 'side'] : [v]) } : {}),
      ...(flags.set ? { sliders: Object.fromEntries(list(flags.set).map(pair => {
        const [id, value] = pair.split('=');
        return [id, Number(value)];
      })) } : {}),
      ...(flags.live ? { live: true } : {}),
    };
    if (Object.keys(scene).length) args.scene = scene;
    out = item ? await dispatch('previewLibrary', { items: await libraryPicks([{ id: item }]) }) : await dispatch('renderBlock', args);
    if (out.ok && out.result?.dataURL?.startsWith('data:image/png;base64,')) {
      const b64 = out.result.dataURL.slice('data:image/png;base64,'.length);
      const absOut = path.resolve(outPath);
      fs.mkdirSync(path.dirname(absOut), { recursive: true });
      fs.writeFileSync(absOut, Buffer.from(b64, 'base64'));
      console.log(
        JSON.stringify(
          {
            ok: true,
            path: absOut,
            pageId: out.result.pageId,
            blockId: out.result.blockId,
            ...(out.result.tabId ? { tabId: out.result.tabId } : {}),
            blockType: out.result.blockType,
            size: out.result.size,
            title: out.result.title,
            width: out.result.width,
            height: out.result.height,
          },
          null,
          2
        )
      );
      return;
    }
  } else if (sub === 'screenshot') {
    const { positional, flags } = parseFlags(rest);
    const outPath = positional[0] || path.join(tmpdir(), `diaflex-screenshot-${Date.now()}.png`);
    const args = {
      ...(flags.pane ? { pane: String(flags.pane) } : {}),
      ...(flags['no-sidebar'] ? { scope: 'workspace' } : {}),
    };
    out = await dispatch('captureScreenshot', args);
    if (out.ok && out.result?.dataURL?.startsWith('data:image/png;base64,')) {
      const b64 = out.result.dataURL.slice('data:image/png;base64,'.length);
      const absOut = path.resolve(outPath);
      fs.mkdirSync(path.dirname(absOut), { recursive: true });
      fs.writeFileSync(absOut, Buffer.from(b64, 'base64'));
      console.log(
        JSON.stringify(
          {
            ok: true,
            path: absOut,
            scope: out.result.scope,
            ...(out.result.paneId ? { paneId: out.result.paneId } : {}),
            width: out.result.width,
            height: out.result.height,
          },
          null,
          2
        )
      );
      return;
    }
  } else if (sub === 'toggle') {
    const { values: flags, positionals } = parseArgs({
      args: rest, allowPositionals: true, options: {
        title: { type: 'string' }, page: { type: 'string' }, block: { type: 'string' },
        'after-text': { type: 'string' }, inside: { type: 'string' }, file: { type: 'string' },
      },
    });
    const [noteId] = positionals;
    const note = noteId && notes.readNote(ROOT, noteId);
    if (positionals.length > 1 || !flags.title?.trim() || (noteId && (flags.page || flags.block || flags.inside))
      || (!noteId && !flags.page?.trim()) || flags.block?.trim() === '' || flags.inside?.trim() === '') {
      throw new Error('Use toggle <noteId> or toggle --page <id> [--block <id>] with --title "<question>".');
    }
    if (noteId && (!note?.anchor?.pageId || !note.anchor.blockId)) throw new Error('Choose a note anchored to a page block.');
    const markdown = flags.file ? fs.readFileSync(flags.file, 'utf8') : await readStdin();
    if (!markdown.trim()) throw new Error('Supply nonempty Markdown with --file path.md or pipe it into stdin.');
    // A highlight across blocks is anchored to the last one, so only that part of the text is in it.
    const quote = note?.anchor?.blockType === 'markdown'
      ? note.capture.parts?.[0]?.text ?? note.anchor.hits?.[0]?.text ?? note.capture.text : undefined;
    out = await dispatch('insertToggle', {
      pageRef: note?.anchor?.pageId ?? flags.page, title: flags.title.trim(), markdown,
      afterBlockId: note?.anchor?.blockId ?? flags.block, parentToggleId: flags.inside,
      afterText: flags['after-text'] ?? (quote?.trim() || undefined),
      textOffset: flags['after-text'] == null ? note?.anchor?.textOffset : undefined,
    });
  } else if (sub === 'nest') {
    const { positional, flags } = parseFlags(rest);
    const note = notes.readNote(ROOT, positional[0] ?? '');
    if (!note?.anchor?.pageId || !note.anchor.blockId) throw new Error('Choose a note anchored to a page block.');
    const text = note.capture.kind === 'text' ? note.capture.text : undefined;
    const title = String(flags.title || text || '').trim();
    const markdown = (await readStdin()).trim();
    if (!title || !markdown) throw new Error('Pipe Markdown into pnpm diaflex nest <id> --title "<title>".');
    out = await dispatch('createPage', {
      parent: note.anchor.pageId, title, markdown,
      linkFrom: {
        blockId: note.anchor.blockId, text, offset: note.anchor.textOffset,
        tabId: note.anchor.sketchTabId, pickedId: note.capture.pickedId,
      },
    });
  } else if (sub === 'notes-index' || sub === 'add-note') {
    out = await runAddNote(sub, rest);
  } else if (sub === 'add-page') {
    // add-note for any page with an "## Index" heading: numbered child plus one index bullet.
    out = typeof parseFlags(rest).flags.parent === 'string'
      ? await runAddNote('add-note', rest)
      : { ok: false, error: 'NO_PARENT: pass --parent <pageId> (a page with an "## Index" heading).' };
  } else if (sub === 'tree' || sub === 'check' || sub === 'edit') {
    out = await runPageTool(sub, rest);
  } else if (sub === 'cmd') {
    const action = rest[0];
    if (!action) {
      console.error('Missing <action>. Example: pnpm diaflex cmd openPage \'{"ref":"Visual Grammar"}\'');
      process.exit(1);
    }
    const rawArg = rest.slice(1).join(' ').trim();
    let jsonStr = rawArg;
    if (!jsonStr || jsonStr === '-') {
      jsonStr = (await readStdin()).trim();
    }
    const args = jsonStr ? JSON.parse(jsonStr) : {};
    out = await dispatch(action, args);
  } else {
    console.error(`Unknown subcommand "${sub}". Run \`pnpm diaflex help\`.`);
    process.exit(1);
  }

  console.log(JSON.stringify(out, null, 2));
  if (!out?.ok) process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
