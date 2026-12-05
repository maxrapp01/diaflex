import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

interface PendingRequest {
  resolve: (value: { ok: boolean; result?: unknown; error?: string }) => void;
  timer: ReturnType<typeof setTimeout>;
}

function isAllowedOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const url = new URL(origin);
    return url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
  } catch {
    return false;
  }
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
      const pending = new Map<string, PendingRequest>();

      const dispatchToTab = (
        action: string,
        args: Record<string, unknown>,
        timeoutMs = 15000
      ): Promise<{ ok: boolean; result?: unknown; error?: string }> => {
        if (action === 'health') {
          return Promise.resolve({ ok: true, result: { connectedTabs: clients.size } });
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

        const tab = Array.from(clients).pop();
        if (!tab) {
          return Promise.resolve({
            ok: false,
            error:
              'No Diaflex browser tab is connected. Open the running Vite URL in a browser first.',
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

        if (!isAllowedOrigin(req)) {
          sendJson(res, 403, { ok: false, error: 'Forbidden origin' });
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

        // 3. Health check
        if (req.method === 'GET' && pathname === '/__diaflex/health') {
          sendJson(res, 200, { ok: true, connectedTabs: clients.size });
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

        sendJson(res, 404, { ok: false, error: `Unknown bridge endpoint: ${pathname}` });
      });
    },
  };
}
