import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import * as notesStore from './scripts/notesStore.mjs';
import { isLocalRequest } from './scripts/localRequest.mjs';
import { SavedWorkspace, type WorkspaceChange } from './src/store/workspaceSaves.ts';

interface PendingRequest {
  resolve: (value: { ok: boolean; result?: unknown; error?: string }) => void;
  timer: ReturnType<typeof setTimeout>;
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function safeFileId(id: string): string | null {
  const trimmed = id.trim();
  if (!trimmed || trimmed.length > 200) return null;
  if (trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) return null;
  const encoded = encodeURIComponent(trimmed);
  if (!encoded || encoded === '.' || encoded === '..') return null;
  return encoded;
}

function writeFileAtomic(targetPath: string, data: string | Buffer): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  if (typeof data === 'string') {
    fs.writeFileSync(tmpPath, data, 'utf8');
  } else {
    fs.writeFileSync(tmpPath, data);
  }
  fs.renameSync(tmpPath, targetPath);
}

/**
 * Dev-only Vite plugin that bridges CLI / AI coding agents to the live open Diaflex browser tab.
 *
 * Supports BOTH:
 * 1. Local HTTP endpoints on the dev server:
 *    - GET  /__diaflex/health
 *    - GET  /__diaflex/context
 *    - GET  /__diaflex/pages
 *    - GET  /__diaflex/page?ref=...
 *    - GET  /__diaflex/markdown?ref=...
 *    - GET  /__diaflex/render?page=...&blockId=...&theme=light|dark
 *    - POST /__diaflex/command
 * 2. File-drop bridge in `.diaflex-bridge/` (for proxy-sandboxed shells that cannot call localhost HTTP):
 *    - Write `.diaflex-bridge/req-<id>.json` -> plugin writes `.diaflex-bridge/res-<id>.json`.
 */
export function diaflexAiBridgePlugin(): Plugin {
  return {
    name: 'diaflex-ai-bridge',
    apply: 'serve',
    configureServer(server) {
      const clients = new Set<ServerResponse>();
      const health = () => ({ connectedTabs: clients.size, url: server.resolvedUrls?.local[0] });
      const pending = new Map<string, PendingRequest>();
      // Which tab each SSE stream belongs to, and when the user last used it
      const tabIds = new Map<ServerResponse, string>();
      const tabLastActive = new Map<string, number>();
      const pickTab = (): ServerResponse | undefined => {
        let best: ServerResponse | undefined;
        let bestAt = -1;
        for (const client of clients) {
          const at = tabLastActive.get(tabIds.get(client) ?? '') ?? 0;
          if (at >= bestAt) {
            best = client;
            bestAt = at;
          }
        }
        return best;
      };
      let announcedTarget: string | null = null;
      const announceTarget = (force = false) => {
        const t = pickTab();
        const id = t ? tabIds.get(t) ?? null : null;
        if (!force && id === announcedTarget) return;
        announcedTarget = id;
        const frame = `event: ai-target\ndata: ${JSON.stringify({ tab: id })}\n\n`;
        for (const client of Array.from(clients)) {
          try {
            client.write(frame);
          } catch {
            clients.delete(client);
          }
        }
      };

      // --- Shared local disk storage (`.diaflex-data/`, gitignored) ---
      const dataDir = path.join(server.config.root, '.diaflex-data');
      const workspaceFile = path.join(dataDir, 'workspace.json');
      const sketchFilesDir = path.join(dataDir, 'sketch-files');
      const pdfFilesDir = path.join(dataDir, 'pdf-files');
      fs.mkdirSync(dataDir, { recursive: true });

      // The last save, ready for the next small change. Dropped as soon as the file on
      // disk is not the one written here, e.g. after someone restores a backup.
      let saved: { workspace: SavedWorkspace; stamp: string } | null = null;
      const workspaceStamp = () => {
        const { mtimeMs, size, ino } = fs.statSync(workspaceFile);
        return [mtimeMs, size, ino].join('/');
      };
      const saveWorkspace = (workspace: SavedWorkspace, clientId: string): number => {
        const updatedAt = Date.now();
        writeFileAtomic(workspaceFile, workspace.text(updatedAt, clientId));
        saved = { workspace, stamp: workspaceStamp() };
        broadcastEvent('workspace-updated', { clientId, updatedAt });
        return updatedAt;
      };

      const broadcastEvent = (event: string, payload: unknown) => {
        const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
        for (const client of Array.from(clients)) {
          try {
            client.write(frame);
          } catch {
            clients.delete(client);
          }
        }
      };

      // --- Capture notes (`.diaflex-data/notes/`): watched so CLI/agent edits refresh open tabs ---
      const root = server.config.root;
      const notesDir = notesStore.notesPaths(root).dir;
      fs.mkdirSync(notesDir, { recursive: true });
      let notesTimer: ReturnType<typeof setTimeout> | null = null;
      const announceNotes = () => {
        if (notesTimer) clearTimeout(notesTimer);
        notesTimer = setTimeout(() => broadcastEvent('notes-updated', {}), 120);
      };
      try {
        const watcher = fs.watch(notesDir, { recursive: true }, (_ev, file) => {
          if (file && String(file).includes('.tmp-')) return;
          announceNotes();
        });
        server.httpServer?.once('close', () => watcher.close());
      } catch {
        // fs.watch unsupported: tabs still refresh on their own actions
      }

      const dispatchToTab = (
        action: string,
        args: Record<string, unknown>,
        timeoutMs = 15000,
        waited = false
      ): Promise<{ ok: boolean; result?: unknown; error?: string }> => {
        if (action === 'health') {
          return Promise.resolve({ ok: true, result: health() });
        }

        if (action === 'openPdf' && typeof args.path === 'string' && !args.dataBase64) {
          const pdfPath = path.resolve(args.path);
          if (!fs.existsSync(pdfPath)) {
            return Promise.resolve({ ok: false, error: `PDF file not found: ${pdfPath}` });
          }
          const buf = fs.readFileSync(pdfPath);
          args = {
            ...args,
            dataBase64: buf.toString('base64'),
            fileName: typeof args.fileName === 'string' && args.fileName ? args.fileName : path.basename(pdfPath),
          };
        }

        const tab = pickTab();
        // The page reconnects within a moment of a reload or an app update. Wait for it once.
        if (!tab && !waited) {
          return new Promise(resolve => {
            const started = Date.now();
            const check = setInterval(() => {
              if (!pickTab() && Date.now() - started < 5000) return;
              clearInterval(check);
              resolve(dispatchToTab(action, args, timeoutMs, true));
            }, 50);
          });
        }
        if (!tab) {
          return Promise.resolve({
            ok: false,
            error: `No Diaflex tab connected. Open ${health().url ?? 'the Vite URL'} in a browser first.`,
          });
        }

        const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        return new Promise((resolve) => {
          const timer = setTimeout(() => {
            pending.delete(requestId);
            resolve({ ok: false, error: `Timed out waiting for Diaflex tab to handle "${action}".` });
          }, timeoutMs);

          pending.set(requestId, { resolve, timer });
          const payload = JSON.stringify({ requestId, action, args });
          tab.write(`event: command\ndata: ${payload}\n\n`);
        });
      };

      // --- File-drop bridge (`.diaflex-bridge/`) for proxy-sandboxed agents ---
      const bridgeDir = path.join(server.config.root, '.diaflex-bridge');
      fs.mkdirSync(bridgeDir, { recursive: true });
      const processingFiles = new Set<string>();

      const processFileDrop = async (filename: string) => {
        if (!filename.startsWith('req-') || !filename.endsWith('.json')) return;
        if (processingFiles.has(filename)) return;
        const reqPath = path.join(bridgeDir, filename);
        if (!fs.existsSync(reqPath)) return;

        processingFiles.add(filename);
        const id = filename.slice(4, -5);
        const resPath = path.join(bridgeDir, `res-${id}.json`);
        const tmpPath = path.join(bridgeDir, `.tmp-${id}.json`);

        try {
          const raw = fs.readFileSync(reqPath, 'utf8');
          if (!raw.trim()) return;
          const msg = JSON.parse(raw) as { action?: string; args?: Record<string, unknown> };
          try {
            fs.unlinkSync(reqPath);
          } catch {
            // ignore
          }
          const out =
            msg && typeof msg.action === 'string'
              ? await dispatchToTab(msg.action, msg.args ?? {})
              : { ok: false, error: 'Missing "action" string in file-drop request.' };
          fs.writeFileSync(tmpPath, JSON.stringify(out), 'utf8');
          fs.renameSync(tmpPath, resPath);
        } catch (err) {
          try {
            fs.writeFileSync(
              tmpPath,
              JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }),
              'utf8'
            );
            fs.renameSync(tmpPath, resPath);
          } catch {
            // ignore
          }
        } finally {
          processingFiles.delete(filename);
        }
      };

      const scanBridgeDir = () => {
        try {
          for (const f of fs.readdirSync(bridgeDir)) {
            if (f.startsWith('req-') && f.endsWith('.json')) {
              void processFileDrop(f);
            }
          }
        } catch {
          // ignore
        }
      };

      let watcher: fs.FSWatcher | null = null;
      try {
        watcher = fs.watch(bridgeDir, (_ev, filename) => {
          if (typeof filename === 'string') void processFileDrop(filename);
        });
      } catch {
        // fallback to polling below
      }
      const pollTimer = setInterval(scanBridgeDir, 180);
      server.httpServer?.once('close', () => {
        watcher?.close();
        clearInterval(pollTimer);
      });

      // --- HTTP + SSE middleware ---
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url ?? '';
        if (!rawUrl.startsWith('/__diaflex/')) {
          next();
          return;
        }

        if (!isLocalRequest(req)) {
          sendJson(res, 403, { ok: false, error: 'Local requests only' });
          return;
        }

        const parsed = new URL(rawUrl, 'http://localhost');
        const pathname = parsed.pathname;

        // 1. Browser tab SSE connection
        if (req.method === 'GET' && pathname === '/__diaflex/events') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
          });
          res.write('event: connected\ndata: {"ok":true}\n\n');
          clients.add(res);
          const tabId = parsed.searchParams.get('tab');
          if (tabId) tabIds.set(res, tabId);
          announceTarget(true);

          const heartbeat = setInterval(() => {
            try {
              res.write(': ping\n\n');
            } catch {
              clearInterval(heartbeat);
              clients.delete(res);
            }
          }, 20000);

          req.on('close', () => {
            clearInterval(heartbeat);
            clients.delete(res);
            const closedId = tabIds.get(res);
            tabIds.delete(res);
            if (closedId) tabLastActive.delete(closedId);
            announceTarget();
          });
          return;
        }

        // 2. Browser tab command reply
        if (req.method === 'POST' && pathname === '/__diaflex/reply') {
          try {
            const raw = await readBody(req);
            const msg = JSON.parse(raw) as {
              requestId?: string;
              ok?: boolean;
              result?: unknown;
              error?: string;
            };
            if (msg.requestId && pending.has(msg.requestId)) {
              const entry = pending.get(msg.requestId)!;
              clearTimeout(entry.timer);
              pending.delete(msg.requestId);
              entry.resolve({ ok: Boolean(msg.ok), result: msg.result, error: msg.error });
            }
            sendJson(res, 200, { ok: true });
          } catch {
            sendJson(res, 400, { ok: false, error: 'Malformed reply payload' });
          }
          return;
        }

        // 2b. A tab reports the user is using it (agent commands go to the most recent one)
        if (req.method === 'POST' && pathname === '/__diaflex/tab-active') {
          try {
            const body = JSON.parse(await readBody(req)) as { tab?: string };
            if (typeof body.tab === 'string' && body.tab) tabLastActive.set(body.tab, Date.now());
            announceTarget();
            sendJson(res, 200, { ok: true });
          } catch {
            sendJson(res, 400, { ok: false, error: 'Malformed tab-active payload' });
          }
          return;
        }

        // 3. Health check
        if (req.method === 'GET' && pathname === '/__diaflex/health') {
          sendJson(res, 200, { ok: true, ...health() });
          return;
        }

        // 4. Live user focus/viewport context
        if (req.method === 'GET' && pathname === '/__diaflex/context') {
          const out = await dispatchToTab('getContext', {});
          sendJson(res, out.ok ? 200 : 503, out);
          return;
        }

        // 5. Convenience GET endpoints
        if (req.method === 'GET' && pathname === '/__diaflex/pages') {
          const out = await dispatchToTab('listPages', {});
          sendJson(res, out.ok ? 200 : 503, out);
          return;
        }

        if (req.method === 'GET' && pathname === '/__diaflex/page') {
          const ref = parsed.searchParams.get('ref') ?? '';
          const out = await dispatchToTab('getPage', { ref });
          sendJson(res, out.ok ? 200 : 404, out);
          return;
        }

        if (req.method === 'GET' && pathname === '/__diaflex/markdown') {
          const ref = parsed.searchParams.get('ref') ?? '';
          const out = await dispatchToTab('exportPageMarkdown', { ref });
          if (out.ok && typeof out.result === 'string') {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
            res.end(out.result);
          } else {
            sendJson(res, 404, out);
          }
          return;
        }

        // 6. Visual feedback endpoint: renders ANY diagram, sketch, or PDF page to PNG bytes
        if (req.method === 'GET' && pathname === '/__diaflex/render') {
          const page = parsed.searchParams.get('page') ?? parsed.searchParams.get('ref') ?? '';
          const blockId = parsed.searchParams.get('blockId') ?? parsed.searchParams.get('block') ?? '';
          const pdfPageRaw = parsed.searchParams.get('pdfPage');
          const pdfPage = pdfPageRaw ? parseInt(pdfPageRaw, 10) : NaN;
          const themeParam = parsed.searchParams.get('theme');
          const out = await dispatchToTab('renderBlock', {
            pageRef: page || undefined,
            blockId: blockId || undefined,
            ...(Number.isFinite(pdfPage) ? { pdfPage } : {}),
            ...(themeParam === 'light' || themeParam === 'dark' ? { theme: themeParam } : {}),
          });
          const resObj = out.result as { dataURL?: string } | undefined;
          if (out.ok && resObj?.dataURL?.startsWith('data:image/png;base64,')) {
            const b64 = resObj.dataURL.slice('data:image/png;base64,'.length);
            const buf = Buffer.from(b64, 'base64');
            res.statusCode = 200;
            res.setHeader('Content-Type', 'image/png');
            res.setHeader('Content-Length', String(buf.length));
            res.end(buf);
          } else {
            sendJson(res, 404, out);
          }
          return;
        }

        // 6b. Live viewport screenshot endpoint: captures the exact open Diaflex window or pane
        if (req.method === 'GET' && pathname === '/__diaflex/screenshot') {
          const pane = parsed.searchParams.get('pane') ?? undefined;
          const scope = parsed.searchParams.get('scope') ?? undefined;
          const out = await dispatchToTab('captureScreenshot', {
            ...(pane ? { pane } : {}),
            ...(scope ? { scope } : {}),
          });
          const resObj = out.result as { dataURL?: string } | undefined;
          if (out.ok && resObj?.dataURL?.startsWith('data:image/png;base64,')) {
            const b64 = resObj.dataURL.slice('data:image/png;base64,'.length);
            const buf = Buffer.from(b64, 'base64');
            res.statusCode = 200;
            res.setHeader('Content-Type', 'image/png');
            res.setHeader('Content-Length', String(buf.length));
            res.end(buf);
          } else {
            sendJson(res, 500, out);
          }
          return;
        }

        // 7. Generic live command execution
        if (req.method === 'POST' && pathname === '/__diaflex/command') {
          try {
            const raw = await readBody(req);
            const body = JSON.parse(raw) as { action?: string; args?: Record<string, unknown> };
            if (!body || typeof body.action !== 'string') {
              sendJson(res, 400, { ok: false, error: 'Missing "action" string in request body' });
              return;
            }
            const out = await dispatchToTab(body.action, body.args ?? {});
            sendJson(res, out.ok ? 200 : 400, out);
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : 'Invalid JSON body',
            });
          }
          return;
        }

        // 8. Shared local disk persistence (`.diaflex-data/`)
        if (pathname === '/__diaflex/storage/workspace') {
          if (req.method === 'GET') {
            if (!fs.existsSync(workspaceFile)) {
              sendJson(res, 200, { ok: true, exists: false });
              return;
            }
            try {
              const raw = fs.readFileSync(workspaceFile, 'utf8');
              // Files written here are already the reply. The browser checks the JSON.
              if (raw.startsWith('{"version":')) {
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.write('{"ok":true,"exists":true,');
                res.end(raw.slice(1));
                return;
              }
              const parsedDoc = JSON.parse(raw) as {
                updatedAt?: number;
                clientId?: string;
                state?: unknown;
              };
              sendJson(res, 200, {
                ok: true,
                exists: true,
                updatedAt: parsedDoc.updatedAt ?? 0,
                clientId: parsedDoc.clientId ?? '',
                state: parsedDoc.state,
              });
            } catch (err) {
              sendJson(res, 500, {
                ok: false,
                error: err instanceof Error ? err.message : 'Failed to read workspace file',
              });
            }
            return;
          }

          if (req.method === 'PUT') {
            try {
              const raw = await readBody(req);
              const body = JSON.parse(raw) as {
                clientId?: string;
                revision?: string;
                state?: { pages?: unknown; panes?: unknown };
              };
              if (
                !body?.state ||
                typeof body.state !== 'object' ||
                !body.state.pages ||
                typeof body.state.pages !== 'object' ||
                !Array.isArray(body.state.panes)
              ) {
                sendJson(res, 400, { ok: false, error: 'Invalid workspace state payload' });
                return;
              }
              const clientId = typeof body.clientId === 'string' ? body.clientId : '';
              const updatedAt = saveWorkspace(new SavedWorkspace(body.state, body.revision ?? ''), clientId);
              sendJson(res, 200, { ok: true, updatedAt });
            } catch (err) {
              sendJson(res, 400, {
                ok: false,
                error: err instanceof Error ? err.message : 'Failed to save workspace',
              });
            }
            return;
          }
        }

        // 8b. The same save as a change to the previous one. The file on disk stays whole.
        if (pathname === '/__diaflex/storage/workspace' && req.method === 'PATCH') {
          try {
            const { clientId = '', revision, ...change } = JSON.parse(await readBody(req)) as
              WorkspaceChange & { clientId?: string; revision?: string };
            if (!saved || !revision || !change.base || saved.workspace.revision !== change.base ||
                !fs.existsSync(workspaceFile) || workspaceStamp() !== saved.stamp) {
              sendJson(res, 409, { ok: false, error: 'This change builds on another save. Send the whole workspace.' });
              return;
            }
            const updatedAt = saveWorkspace(saved.workspace.apply(change, revision), clientId);
            sendJson(res, 200, { ok: true, updatedAt });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Failed to save workspace' });
          }
          return;
        }

        if (pathname === '/__diaflex/storage/sketch-files') {
          if (req.method === 'GET') {
            const idsParam = parsed.searchParams.get('ids');
            const files: Record<string, unknown> = {};
            try {
              if (fs.existsSync(sketchFilesDir)) {
                if (idsParam) {
                  const ids = idsParam.split(',').map((s) => s.trim()).filter(Boolean);
                  for (const id of ids) {
                    const safe = safeFileId(id);
                    if (!safe) continue;
                    const fp = path.join(sketchFilesDir, `${safe}.json`);
                    if (fs.existsSync(fp)) {
                      const item = JSON.parse(fs.readFileSync(fp, 'utf8')) as { id?: string };
                      files[item.id || id] = item;
                    }
                  }
                } else {
                  for (const entry of fs.readdirSync(sketchFilesDir)) {
                    if (!entry.endsWith('.json')) continue;
                    const fp = path.join(sketchFilesDir, entry);
                    const item = JSON.parse(fs.readFileSync(fp, 'utf8')) as { id?: string };
                    if (item?.id) {
                      files[item.id] = item;
                    }
                  }
                }
              }
              sendJson(res, 200, { ok: true, files });
            } catch (err) {
              sendJson(res, 500, {
                ok: false,
                error: err instanceof Error ? err.message : 'Failed to read sketch files',
              });
            }
            return;
          }

          if (req.method === 'PUT') {
            try {
              const raw = await readBody(req);
              const body = JSON.parse(raw) as {
                files?: Record<string, { id?: string; dataURL?: string }>;
              };
              let saved = 0;
              if (body?.files && typeof body.files === 'object') {
                fs.mkdirSync(sketchFilesDir, { recursive: true });
                for (const [id, file] of Object.entries(body.files)) {
                  if (!file || typeof file.dataURL !== 'string' || !file.dataURL) continue;
                  const targetId = file.id || id;
                  const safe = safeFileId(targetId);
                  if (!safe) continue;
                  writeFileAtomic(
                    path.join(sketchFilesDir, `${safe}.json`),
                    JSON.stringify({ ...file, id: targetId })
                  );
                  saved++;
                }
              }
              sendJson(res, 200, { ok: true, saved });
            } catch (err) {
              sendJson(res, 400, {
                ok: false,
                error: err instanceof Error ? err.message : 'Failed to save sketch files',
              });
            }
            return;
          }
        }

        if (pathname.startsWith('/__diaflex/storage/pdf-files/')) {
          const rawId = decodeURIComponent(pathname.slice('/__diaflex/storage/pdf-files/'.length));
          const safe = safeFileId(rawId);
          if (!safe) {
            sendJson(res, 400, { ok: false, error: 'Invalid PDF file ID' });
            return;
          }
          const metaPath = path.join(pdfFilesDir, `${safe}.meta.json`);
          const binPath = path.join(pdfFilesDir, `${safe}.pdf`);

          if (req.method === 'GET') {
            if (!fs.existsSync(metaPath) || !fs.existsSync(binPath)) {
              sendJson(res, 200, { ok: true, exists: false });
              return;
            }
            try {
              const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Record<string, unknown>;
              const dataBase64 = fs.readFileSync(binPath).toString('base64');
              sendJson(res, 200, { ok: true, exists: true, record: { ...meta, dataBase64 } });
            } catch (err) {
              sendJson(res, 500, {
                ok: false,
                error: err instanceof Error ? err.message : 'Failed to read PDF file',
              });
            }
            return;
          }

          if (req.method === 'PUT') {
            try {
              const raw = await readBody(req);
              const body = JSON.parse(raw) as {
                id?: string;
                fileName?: string;
                sizeBytes?: number;
                createdAt?: number;
                pageCount?: number;
                pageTexts?: string[];
                dataBase64?: string;
              };
              if (!body || typeof body.dataBase64 !== 'string' || !body.dataBase64) {
                sendJson(res, 400, { ok: false, error: 'Missing dataBase64 for PDF file' });
                return;
              }
              const buf = Buffer.from(body.dataBase64, 'base64');
              const meta = {
                id: body.id || rawId,
                fileName: body.fileName || `${rawId}.pdf`,
                sizeBytes: body.sizeBytes ?? buf.length,
                createdAt: body.createdAt ?? Date.now(),
                ...(body.pageCount !== undefined ? { pageCount: body.pageCount } : {}),
                ...(body.pageTexts !== undefined ? { pageTexts: body.pageTexts } : {}),
              };
              writeFileAtomic(binPath, buf);
              writeFileAtomic(metaPath, JSON.stringify(meta));
              sendJson(res, 200, { ok: true });
            } catch (err) {
              sendJson(res, 400, {
                ok: false,
                error: err instanceof Error ? err.message : 'Failed to save PDF file',
              });
            }
            return;
          }

          if (req.method === 'DELETE') {
            try {
              if (fs.existsSync(binPath)) fs.unlinkSync(binPath);
              if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
              sendJson(res, 200, { ok: true });
            } catch (err) {
              sendJson(res, 500, {
                ok: false,
                error: err instanceof Error ? err.message : 'Failed to delete PDF file',
              });
            }
            return;
          }
        }

        // 9. Capture notes queue
        if (pathname === '/__diaflex/notes' || pathname.startsWith('/__diaflex/notes/')) {
          try {
            const rest = pathname.slice('/__diaflex/notes'.length).replace(/^\//, '');
            if (rest === '' && req.method === 'GET') {
              sendJson(res, 200, {
                ok: true,
                notes: notesStore.listNotes(root),
                listeners: notesStore.listListeners(root),
              });
              return;
            }
            if (rest === '' && req.method === 'POST') {
              const body = JSON.parse(await readBody(req));
              const note = notesStore.createNote(root, body);
              announceNotes();
              sendJson(res, 200, { ok: true, note });
              return;
            }
            if (rest === 'send' && req.method === 'POST') {
              const body = JSON.parse(await readBody(req)) as { noteIds?: string[]; mode?: string; targetSessionId?: string };
              const request = notesStore.sendNotes(root, Array.isArray(body.noteIds) ? body.noteIds : [], body.mode, body.targetSessionId);
              announceNotes();
              sendJson(res, 200, { ok: true, batchId: request.batchId });
              return;
            }
            const imageMatch = rest.match(/^([A-Za-z0-9_-]+)\/image$/);
            if (imageMatch && req.method === 'GET') {
              const id = imageMatch[1];
              const q = new URL(req.url ?? '', 'http://x').searchParams;
              const note = notesStore.isSafeNoteId(id) ? notesStore.readNote(root, id) : null;
              const part = Number(q.get('part'));
              const name: string | undefined = q.get('full')
                ? note?.capture?.fullImage
                : Number.isInteger(part) && part > 0
                ? note?.capture?.parts?.find((p: { n: number; image?: string }) => p.n === part)?.image
                : note?.capture?.image;
              const fp = name ? notesStore.noteFilePath(root, name) : '';
              if (!fp || !fs.existsSync(fp)) {
                sendJson(res, 404, { ok: false, error: 'No image for this note' });
                return;
              }
              res.statusCode = 200;
              res.setHeader('Content-Type', fp.endsWith('.jpg') ? 'image/jpeg' : 'image/png');
              res.setHeader('Cache-Control', 'no-cache');
              res.end(fs.readFileSync(fp));
              return;
            }
            if (notesStore.isSafeNoteId(rest)) {
              if (req.method === 'GET') {
                const note = notesStore.readNote(root, rest);
                sendJson(res, note ? 200 : 404, note ? { ok: true, note } : { ok: false, error: 'Note not found' });
                return;
              }
              if (req.method === 'PATCH') {
                const body = JSON.parse(await readBody(req));
                const note = notesStore.updateNote(root, rest, body);
                announceNotes();
                sendJson(res, 200, { ok: true, note });
                return;
              }
              if (req.method === 'DELETE') {
                notesStore.deleteNote(root, rest);
                announceNotes();
                sendJson(res, 200, { ok: true });
                return;
              }
            }
          } catch (err) {
            sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Notes request failed' });
            return;
          }
        }

        sendJson(res, 404, { ok: false, error: `Unknown bridge endpoint: ${pathname}` });
      });
    },
  };
}
