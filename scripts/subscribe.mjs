import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import * as notes from './notesStore.mjs';

const run = promisify(execFile);

// Never interpolate captured content into a shell command or a thread prompt.
export async function notifyCodex(threadId) {
  const { stdout, stderr } = await run('codex', [
    'queue', '--thread', threadId, '--resume', '--message',
    'Diaflex Send event. Run pnpm --silent diaflex inbox and answer the sent captures in Diaflex following AGENTS.md. Keep the current view in place. If the inbox is empty, the event was already handled.',
  ], { timeout: 30000 });
  if (stderr) console.error(stderr.trim());
  if (stdout) console.log(stdout.trim());
}

// Watch sends continuously. Only the responding agent claims a note as working.
export function subscribe(root, threadId, notify = notifyCodex, name) {
  if (!threadId) throw new Error('Run subscribe from the target Codex thread (CODEX_THREAD_ID required).');
  const current = notes.readListener(root, threadId);
  if (current && notes.isPidAlive(current.pid)) throw new Error('This thread already has a listener.');
  const { dir } = notes.notesPaths(root);
  fs.mkdirSync(dir, { recursive: true });
  let notified = new Set();
  let timer;
  let closed = false;
  let busy = false;
  let changed = false;
  const check = async () => {
    if (closed) return;
    if (busy) { changed = true; return; }
    busy = true;
    try {
      const pending = new Set(notes.pendingBatches(root, threadId).map(b => b.batchId));
      if ([...pending].some(id => !notified.has(id))) {
        await notify(threadId);
        console.log('Queued a Diaflex Send notification for this thread.');
      }
      notified = pending;
    } catch (error) {
      console.error('Could not notify Codex. Sent notes remain in the inbox.', error.message);
      stop();
      process.exitCode = 1;
    } finally {
      busy = false;
      if (changed) { changed = false; schedule(); }
    }
  };
  const schedule = () => {
    if (closed) return;
    clearTimeout(timer);
    timer = setTimeout(check, 100);
  };
  const watcher = fs.watch(dir, (_, file) => {
    if (!file || file.endsWith('.json')) schedule();
  });
  const stop = () => {
    closed = true;
    clearTimeout(timer);
    watcher.close();
    if (notes.readListener(root, threadId)?.pid === process.pid) notes.removeListener(root, threadId);
  };
  notes.registerListener(root, threadId, process.pid, name);
  schedule();
  return stop;
}
