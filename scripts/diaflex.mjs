#!/usr/bin/env node
/**
 * Universal CLI bridge for Diaflex (works across Antigravity, Claude Code, Codex, and local shells).
 *
 * Uses the local file-drop bridge (`.diaflex-bridge/`) by default when the directory exists,
 * falling back to `http://localhost:5173/__diaflex/command` (configurable via DIAFLEX_URL).
 *
 * Usage:
 *   pnpm diaflex health
 *   pnpm diaflex context
 *   pnpm diaflex pages
 *   pnpm diaflex page [pageIdOrTitle]
 *   pnpm diaflex markdown [pageIdOrTitle]
 *   pnpm diaflex render [outPath] [--page <ref>] [--block <id>] [--tab <title|id>] [--pdf-page <N>] [--theme light|dark]
 *   pnpm diaflex cmd <action> [jsonArgs]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BRIDGE_DIR = path.join(ROOT, '.diaflex-bridge');
const BASE_URL = process.env.DIAFLEX_URL || 'http://localhost:5173';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sendViaFileDrop(action, args, timeoutMs = 15000) {
  if (!fs.existsSync(BRIDGE_DIR)) {
    return null;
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
    error: 'Timed out waiting for Diaflex dev server (.diaflex-bridge). Is `pnpm dev` running?',
  };
}

async function sendViaHttp(action, args) {
  if (action === 'health') {
    const res = await fetch(`${BASE_URL}/__diaflex/health`);
    const data = await res.json();
    return { ok: Boolean(data.ok), result: { connectedTabs: data.connectedTabs ?? 0 } };
  }
  const res = await fetch(`${BASE_URL}/__diaflex/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, args }),
  });
  return res.json();
}

async function dispatch(action, args = {}) {
  // Prefer file-drop when `.diaflex-bridge/` exists (immune to HTTP proxy restrictions)
  if (fs.existsSync(BRIDGE_DIR)) {
    const res = await sendViaFileDrop(action, args);
    if (res && res.ok) return res;
    // If file-drop timed out, try HTTP fallback in case a different port/server is running
    if (res && !res.error?.includes('Timed out')) return res;
  }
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

function parseFlags(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok.startsWith('--')) {
      const key = tok.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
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

async function main() {
  const [, , rawSub, ...rest] = process.argv;
  const sub = rawSub === '--' ? rest.shift() : rawSub;

  if (!sub || sub === 'help' || sub === '--help' || sub === '-h') {
    console.log(`Diaflex Live CLI

Commands:
  pnpm diaflex health
  pnpm diaflex context
  pnpm diaflex pages
  pnpm diaflex page [pageIdOrTitle]
  pnpm diaflex markdown [pageIdOrTitle]
  pnpm diaflex render [outPath] [--page <ref>] [--block <id>] [--tab <title|id>] [--pdf-page <N>] [--theme light|dark]
  pnpm diaflex screenshot [outPath] [--pane active|<paneId|pageTitle>] [--no-sidebar]
  pnpm diaflex cmd <action> [jsonArgs]   (or pipe JSON args on stdin)`);
    return;
  }

  let out;
  if (sub === 'health') {
    out = await dispatch('health');
  } else if (sub === 'context') {
    out = await dispatch('getContext');
  } else if (sub === 'pages') {
    out = await dispatch('listPages');
  } else if (sub === 'page') {
    out = await dispatch('getPage', { ref: rest.join(' ') || undefined });
  } else if (sub === 'markdown') {
    out = await dispatch('exportPageMarkdown', { ref: rest.join(' ') || undefined });
    if (out.ok && typeof out.result === 'string') {
      process.stdout.write(out.result);
      return;
    }
  } else if (sub === 'render') {
    const { positional, flags } = parseFlags(rest);
    const outPath = positional[0] || path.join('/tmp', `diaflex-render-${Date.now()}.png`);
    const pdfPageNum = flags['pdf-page'] ? parseInt(String(flags['pdf-page']), 10) : NaN;
    const args = {
      ...(flags.page ? { pageRef: flags.page } : {}),
      ...(flags.block ? { blockId: flags.block } : {}),
      ...(flags.tab ? { tab: String(flags.tab) } : {}),
      ...(Number.isFinite(pdfPageNum) ? { pdfPage: pdfPageNum } : {}),
      ...(flags.theme === 'light' || flags.theme === 'dark' ? { theme: flags.theme } : {}),
    };
    out = await dispatch('renderBlock', args);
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
    const outPath = positional[0] || path.join('/tmp', `diaflex-screenshot-${Date.now()}.png`);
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
