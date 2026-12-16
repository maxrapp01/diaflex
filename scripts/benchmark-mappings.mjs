// Run with Playwright available via NODE_PATH. Never connect to the live workspace.
import { createServer } from 'vite';
import { createRequire } from 'node:module';
import { mappingGraph } from '../src/mappings/graph.ts';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');

// Each page adds 20 points with drill targets, local clusters and a cross-link.
// Reuse a previous page's entry label for the drill, just like the live index.
function fixture(count) {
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
    pages[id] = { id, title: title(i), parentId: i ? 'pg-' + parent(i) : null, order: i, updatedAt: 1, blocks: [
      { type: 'diagram', id: 'block' + i, title: title(i), diagram: { direction: 'LR', nodes, edges, subgraphs } },
    ] };
  }
  return { pages, panes: [{ id: 'a', pageId: 'pg-0' }], shelf: [], layoutMode: 'single' };
}

const server = await createServer({ configFile: false, cacheDir: 'node_modules/.vite-map-bench',
  server: { host: '127.0.0.1', port: 0, hmr: false } });
await server.listen();
const browser = await chromium.launch();
try {
  for (const count of [1000, 2000]) {
    const state = fixture(count);
    const graph = mappingGraph(state.pages, 'pg-0');
    assert.equal(graph.nodes.length, count);
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    p.on('pageerror', e => console.error(e));
    await p.addInitScript(s => localStorage.setItem('diaflex.workspace.v3', JSON.stringify(s)), state);
    await p.goto(server.resolvedUrls.local[0]);
    await p.locator('.overview-trigger').waitFor();
    await p.waitForTimeout(200);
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
      const pan = await interact(i => plane.dispatchEvent(new KeyboardEvent('keydown', {
        key: i%20 < 10 ? 'ArrowRight' : 'ArrowLeft', bubbles: true,
      })));
      const zoom = await interact(i => plane.dispatchEvent(new WheelEvent('wheel', {
        clientX: 720, clientY: 450, deltaY: i < 30 ? -16 : 16, bubbles: true,
      })));
      const start = performance.now();
      const selector = '.map-search input';
      const input = document.querySelector(selector);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'replica 12');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await tick();
      const search = Math.round(performance.now() - start);
      if (!document.querySelector('.map-results button')) throw Error('No search results');
      document.querySelector('[aria-label="Close overview"]').click();
      await tick();
      const reopen = await open();
      return { cold, reopen, els, labels, pan, zoom, search };
    });
    console.log(JSON.stringify({ count, links: graph.links.length, ...metrics }));
    if (process.env.MAP_SCREENSHOTS) await p.screenshot({ path: process.env.MAP_SCREENSHOTS + '-' + count + '.png' });
    await p.close();
  }
} finally {
  await browser.close();
  await server.close();
}
