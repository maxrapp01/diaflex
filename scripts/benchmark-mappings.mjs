// Run with Playwright available via NODE_PATH. Never connects to the live
// workspace: a throwaway folder stands in for `.diaflex-data`.
//   node scripts/benchmark-mappings.mjs [points ...]
//   node scripts/benchmark-mappings.mjs --pages [pages ...]
import { createServer } from 'vite';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mappingGraph } from '../src/mappings/graph.ts';
import { diaflexAiBridgePlugin } from '../viteBridgePlugin.ts';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const args = process.argv.slice(2);
const wide = args.includes('--pages');
const counts = args.map(Number).filter(Boolean);

// Each page adds 20 points with drill targets, local clusters and a cross-link.
// Reuse a previous page's entry label for the drill, just like the live index.
function mapPages(count) {
  const pages = {};
  const groups = count / 20;
  const parent = i => i ? Math.floor((i - 1) / 6) : null;
  const title = i => i ? 'Distributed systems ' + i : 'Mappings';
  for (let i = 0; i < groups; i++) {
    const id = 'pg-' + i;
    const children = Array.from({ length: 6 }, (_, j) => i * 6 + j + 1).filter(j => j < groups);
    const nodes = [], edges = [];
    for (let j = 0; j < 18; j++) {
      const label = j === 0 ? title(i) : 'Workload ' + i + ' replica ' + j;
      nodes.push({ id: 'n' + j, label, x: j * 140, y: 10, width: 120, height: 60, color: 'blue', shape: 'rect',
        subgraphId: j > 3 ? 'g' + (j % 2) : undefined });
      if (j) edges.push({ id: 'e' + j, source: 'n' + Math.floor((j-1)/3), target: 'n' + j, kind: 'solid', label: 'scheduled by' });
    }
    if (i > 6) children.push(i - 1);
    for (const n of children) {
      const child = 'drill' + n;
      nodes.push({ id: child, label: title(n), drillDownPageId: 'pg-' + n, x: n*140, y: 100, width: 120, height: 60, shape: 'rect', color: 'green' });
      edges.push({ id: 'edge' + n, source: 'n' + (n % 3 + 1), target: child, kind: 'solid', label: 'example' });
    }
    const subgraphs = [0,1].map(n => ({ id: 'g' + n, title: 'Deployment ' + n, x: 100, y: 100, width: 200, height: 200 }));
    pages[id] = { id, title: title(i), parentId: i ? 'pg-' + parent(i) : null, order: i, createdAt: 1, updatedAt: 1, blocks: [
      { type: 'diagram', id: 'block' + i, title: title(i), diagram: { direction: 'LR', nodes, edges, subgraphs } },
      { type: 'markdown', id: 'text' + i, content: '**' + title(i) + ' spreads work over many machines.** Details follow.' },
    ] };
  }
  return pages;
}

// Lesson pages of about 47 KB each, the average in a real study workspace:
// some prose, one diagram and a sketch that takes most of the room.
function lessonPages(count) {
  const pages = {};
  for (let i = 0; i < count; i++) {
    const id = 'lesson-' + i;
    const elements = Array.from({ length: 95 }, (_, j) => ({
      id: id + '-el-' + j, type: j % 3 ? 'text' : 'rectangle', x: j * 13.25, y: j * 7.5, width: 180, height: 44,
      angle: 0, strokeColor: '#1e1e1e', backgroundColor: '#d0ebff', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid',
      roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: j * 7919 + i, version: 3,
      versionNonce: j * 104729, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false,
      ...j % 3 ? { text: 'Step ' + j, fontSize: 20, fontFamily: 5, textAlign: 'left' } : {},
    }));
    pages[id] = { id, title: 'Lesson ' + i, parentId: i < 60 ? null : 'lesson-' + i % 60, order: i, createdAt: 1, updatedAt: 1, blocks: [
      { type: 'markdown', id: id + '-md', content: '**Lesson ' + i + ' in one line.** Builds on [[lesson-' + (i * 7) % count + '|an earlier lesson]]. ' + 'A worked example with numbers follows here. '.repeat(30) },
      { type: 'diagram', id: id + '-dg', title: 'Flow', diagram: { direction: 'LR', subgraphs: [],
        nodes: Array.from({ length: 10 }, (_, j) => ({ id: 'n' + j, label: 'Stage ' + j, x: j * 160, y: 20, width: 130, height: 52, color: 'blue', shape: 'rect' })),
        edges: Array.from({ length: 9 }, (_, j) => ({ id: 'e' + j, source: 'n' + j, target: 'n' + (j + 1), kind: 'solid' })) } },
      { type: 'sketch', id: id + '-sk', title: 'Picture', sketch: { elements } },
    ] };
  }
  return pages;
}

const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'diaflex-bench-'));
const workspaceFile = path.join(dataRoot, '.diaflex-data', 'workspace.json');
const saves = { count: 0, wire: 0, ms: 0 };
const bridge = diaflexAiBridgePlugin();
const server = await createServer({
  configFile: false, cacheDir: 'node_modules/.vite-map-bench',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{ ...bridge, configureServer(real) {
    real.middlewares.use((req, res, next) => {
      if (/^P(UT|ATCH)$/.test(req.method) && req.url.startsWith('/__diaflex/storage/workspace')) {
        saves.count++;
        saves.wire += Number(req.headers['content-length'] ?? 0);
        const start = performance.now();
        res.on('finish', () => { saves.ms = Math.round(performance.now() - start); });
      }
      next();
    });
    return bridge.configureServer(Object.create(real, { config: { value: { ...real.config, root: dataRoot } } }));
  } }],
});
await server.listen();
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch();

async function openApp(pages, first) {
  fs.mkdirSync(path.dirname(workspaceFile), { recursive: true });
  fs.writeFileSync(workspaceFile, JSON.stringify({ version: 1, updatedAt: 1, clientId: '', state: {
    pages, panes: [{ id: 'a', pageId: first }], activePaneId: 'a', shelf: [], layoutMode: 'single',
    expandedPageIds: {}, colorKey: {}, colorKeyVersion: 1,
  } }));
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await context.newPage();
  p.setDefaultTimeout(180000);
  p.on('pageerror', e => console.error(e));
  const start = performance.now();
  await p.goto(url);
  await p.locator(`[data-page-id="${first}"]`).first().waitFor();
  return { p, context, load: Math.round(performance.now() - start) };
}

async function measureMap(count) {
  const pages = mapPages(count);
  const graph = mappingGraph(pages, 'pg-0');
  assert.equal(graph.nodes.length, count);
  const { p, context, load } = await openApp(pages, 'pg-0');
  await p.locator('.overview-trigger').waitFor();
  await p.waitForTimeout(800);
  const metrics = await p.evaluate(async () => {
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const tick = async () => { await frame(); await frame(); };
    const open = async () => {
      const t = performance.now();
      document.querySelector('.overview-trigger').click();
      while (!document.querySelector('.map-plane') || document.querySelector('[aria-busy=true]')) await frame();
      await tick();
      return Math.round(performance.now() - t);
    };
    const cold = await open();
    const plane = document.querySelector('.map-plane');
    const els = plane.querySelectorAll('*').length;
    const labels = plane.querySelectorAll('text').length;
    const interact = async (action) => {
      const delta = [];
      let start = performance.now();
      for (let i = 0; i < 60; i++) {
        action(i);
        await frame();
        const next = performance.now();
        delta.push(next - start);
        start = next;
      }
      delta.sort((a,b) => a - b);
      return { median: +delta[30].toFixed(1), p95: +delta[56].toFixed(1), max: +delta[59].toFixed(1) };
    };
    const arrows = i => plane.dispatchEvent(new KeyboardEvent('keydown', {
      key: i%20 < 10 ? 'ArrowRight' : 'ArrowLeft', bubbles: true,
    }));
    const pan = await interact(arrows);
    const zoom = await interact(i => plane.dispatchEvent(new WheelEvent('wheel', {
      clientX: 720, clientY: 450, deltaY: i < 30 ? -80 : 80, bubbles: true,
    })));
    const hover = await interact(i => plane.dispatchEvent(new PointerEvent('pointermove', {
      clientX: 300 + (i * 137) % 840, clientY: 200 + (i * 71) % 500, bubbles: true,
    })));
    const start = performance.now();
    const input = document.querySelector('.map-search input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'replica 12');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    const search = Math.round(performance.now() - start);
    if (!document.querySelector('.map-results button')) throw Error('No search results');
    const update = performance.now();
    await window.diaflex.createPage({ title: 'Fresh', parent: 'pg-0', markdown: '```mermaid\nflowchart LR\nA[Fresh] --> B[Arrival]\n```' });
    await tick();
    const live = Math.round(performance.now() - update);
    document.querySelector('[aria-label="Close overview"]').click();
    await tick();
    const reopen = await open();
    return { cold, reopen, els, labels, pan, zoom, hover, search, live };
  });
  console.log(JSON.stringify({ count, links: graph.links.length, load, ...metrics }));
  if (process.env.MAP_SCREENSHOTS) await p.screenshot({ path: process.env.MAP_SCREENSHOTS + '-' + count + '.png' });
  await context.close();
}

async function measureWorkspace(count) {
  const { p, context, load } = await openApp(lessonPages(count), 'lesson-0');
  await p.waitForTimeout(1500);
  const settle = async before => {
    for (let i = 0; i < 1200 && saves.count === before; i++) await p.waitForTimeout(50);
    await p.waitForTimeout(400);
  };
  const megabytes = () => +(fs.statSync(workspaceFile).size / 1e6).toFixed(1);
  // One agent write, timed through the same endpoint the CLI uses.
  const command = (action, args) => fetch(url + '__diaflex/command', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, args }),
  }).then(r => r.json());
  let before = saves.count;
  let start = performance.now();
  const made = await command('createPage', { title: 'Agent page', parent: 'lesson-1', markdown: 'One **new** fact.' });
  const agent = Math.round(performance.now() - start);
  assert.ok(made.ok, made.error);
  await settle(before);
  // Typing goes through the store exactly as the text editor does.
  before = saves.count;
  const wire = saves.wire;
  await p.locator('.mode-btn[title^="Edit mode"]').click();
  await p.locator('[data-page-id="lesson-0"] .md-block-view.is-editable').click();
  await p.locator('[data-page-id="lesson-0"] textarea').waitFor();
  const type = await p.evaluate(async () => {
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const area = document.querySelector('[data-page-id="lesson-0"] textarea');
    if (!area) throw Error('No text editor');
    area.focus();
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    const keys = [];
    let longest = 0;
    const watch = new PerformanceObserver(list => { for (const e of list.getEntries()) longest = Math.max(longest, e.duration); });
    watch.observe({ entryTypes: ['longtask'] });
    for (let i = 0; i < 40; i++) {
      const t = performance.now();
      set.call(area, area.value + 'x');
      area.dispatchEvent(new Event('input', { bubbles: true }));
      await frame();
      keys.push(performance.now() - t);
      // One pause in the middle, long enough for an autosave.
      await new Promise(resolve => setTimeout(resolve, i === 20 ? 1200 : 40));
    }
    await new Promise(resolve => setTimeout(resolve, 1500));
    watch.disconnect();
    keys.sort((a, b) => a - b);
    return { median: +keys[20].toFixed(1), max: +keys[39].toFixed(1), longestTask: Math.round(longest) };
  });
  await settle(before - 1);
  const typedSaves = saves.count - before;
  const heap = await p.evaluate(() => Math.round(performance.memory.usedJSHeapSize / 1e6));
  console.log(JSON.stringify({ pages: count, fileMB: megabytes(), load, agent, type,
    wireKBPerSave: Math.round((saves.wire - wire) / Math.max(1, typedSaves) / 1e3), saves: typedSaves, serverMs: saves.ms, heapMB: heap }));
  await context.close();
}

try {
  for (const count of counts.length ? counts : wide ? [300, 3000] : [760, 7500, 75000]) {
    await (wide ? measureWorkspace : measureMap)(count);
  }
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(dataRoot, { recursive: true, force: true });
}
