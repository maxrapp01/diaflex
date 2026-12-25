/**
 * Pure helpers for `pnpm diaflex tree`, `edit` and `check`.
 * No bridge calls here, so they can be tested without a browser.
 */

import { extractPageLinks } from '../src/utils/pageLinks.ts';
import { findIndexBlock, nextNumber, parseIndex } from './notesIndex.mjs';

const EM_DASH = '\u2014';

export class ToolError extends Error {
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.code = code;
  }
}

/** Resolve a page by ID or exact title (case-insensitive), or null. */
export function findPageRef(pages, ref) {
  const r = String(ref ?? '').trim();
  if (!r) return null;
  return pages.find((p) => p.id === r) ?? pages.find((p) => p.title.trim().toLowerCase() === r.toLowerCase()) ?? null;
}

/** One line per page, indented by depth: `title [id]`. `root` null means the whole workspace. */
export function pageTree(pages, rootId = null, maxDepth = Infinity) {
  const out = [];
  const walk = (id, depth) => {
    for (const p of pages) if ((p.parentId ?? null) === id) {
      const kids = pages.filter((c) => c.parentId === p.id).length;
      const more = depth >= maxDepth && kids ? ` (+${kids})` : '';
      out.push(`${'  '.repeat(depth)}${p.title} [${p.id}]${p.kind === 'pdf' ? ' pdf' : ''}${more}`);
      if (depth < maxDepth) walk(p.id, depth + 1);
    }
  };
  walk(rootId, 0);
  return out;
}

/** Next number for a new child of rootId, counting numbered child titles and index labels. */
export function nextChildNumber(pages, root) {
  const block = root?.blocks ? findIndexBlock(root.blocks) : null;
  return nextNumber(pages.filter((p) => p.parentId === root.id), block ? parseIndex(block.content) : []);
}

/** Replace exactly one occurrence of `old`; refuses when it is missing or ambiguous. */
export function replaceOnce(text, old, next) {
  const src = String(text ?? '');
  const o = String(old ?? '');
  if (!o) throw new ToolError('NO_OLD', 'pass --old "<exact text>".');
  const at = src.indexOf(o);
  if (at < 0) throw new ToolError('NOT_FOUND', `"${o.slice(0, 60)}" is not in the source. Read it first and copy the text exactly.`);
  if (src.indexOf(o, at + 1) >= 0) throw new ToolError('AMBIGUOUS', `"${o.slice(0, 60)}" occurs more than once. Pass a longer --old.`);
  return src.slice(0, at) + String(next ?? '') + src.slice(at + o.length);
}

/** Append text as new line(s) at the end of the source. */
export function appendText(text, extra) {
  const src = String(text ?? '').replace(/\s+$/, '');
  const add = String(extra ?? '').replace(/^\n+|\s+$/g, '');
  if (!add) throw new ToolError('NO_TEXT', 'pass --append "<text>".');
  return src ? `${src}\n${add}` : add;
}

/** The app saves IDs like `api-gateway` and `svc.a` as `api_gateway` and `svc_a`. */
const plainIds = (s) => String(s ?? '').replace(/(\w)[-.](?=\w)/g, '$1_');

/**
 * Added Mermaid lines whose content did not survive saving. The app rewrites statements into its own
 * layout (declarations first, then arrows), so compare directives as text and the rest by IDs and labels.
 */
export function droppedLines(added, saved) {
  const flat = (s) => plainIds(s).replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ');
  const text = flat(saved);
  return added.split('\n').map((l) => l.trim()).filter((line) => {
    if (!line || /^(flowchart|graph|sequenceDiagram|classDef|class|style|linkStyle|end\b)/.test(line)) return false;
    // A position is rounded and gains a size.
    if (/^%%\s*@(pos|sg)\b/.test(line)) return false;
    if (line.startsWith('%%')) return !text.includes(flat(line));
    const labels = [...line.matchAll(/"([^"]*)"/g)].map((m) => flat(m[1]));
    const ids = plainIds(line.replace(/"[^"]*"/g, ' ').replace(/@\{[^}]*\}/g, ' ').replace(/\s[ox]?--[ox]\s/g, ' ')).replace(/\|[^|]*\||:::\w+|--.*?(?=-->)/g, ' ').match(/\b[A-Za-z_]\w*\b/g) ?? [];
    return labels.some((l) => !text.includes(l)) || ids.some((id) => !new RegExp(`\\b${id}\\b`).test(text));
  });
}

/** Every leaf source on a getPage result: markdown, or one entry per canvas tab. */
export function pageSources(page) {
  const out = [];
  const walk = (blocks) => {
    for (const b of blocks ?? []) {
      if (b.type === 'toggle') {
        walk(b.blocks);
      } else if (b.type === 'columns') {
        for (const col of b.columns ?? []) walk(col);
      } else if (b.type === 'markdown') {
        out.push({ blockId: b.id, tabId: null, type: 'markdown', text: String(b.content ?? '') });
      } else {
        const tabs = Array.isArray(b.tabs) && b.tabs.length ? b.tabs : [{ ...b, id: 'main' }];
        for (const t of tabs) out.push({ blockId: b.id, tabId: t.id, type: t.type ?? b.type, tab: t });
      }
    }
  };
  walk(page.blocks);
  return out;
}

const strings = (value, acc = []) => {
  if (typeof value === 'string') acc.push(value);
  else if (Array.isArray(value)) for (const v of value) strings(v, acc);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) strings(v, acc);
  return acc;
};

/** Whether a Mermaid flowchart uses `id` as a node or subgraph (comments, labels and class lines ignored). */
export function mermaidHasId(mermaid, id) {
  const esc = plainIds(id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(^|[^\\w-])${esc}($|[^\\w-]|-[-.>ox])`);
  return plainIds(mermaid).split('\n').some((raw) => {
    const line = raw.trim();
    if (!line || line.startsWith('%%') || /^(classDef|class|style|linkStyle)\s/.test(line)) return false;
    return re.test(line.replace(/"[^"]*"/g, '""').replace(/\|[^|]*\|/g, ' '));
  });
}

const CANVAS = new Set(['diagram', 'sketch', 'scene']);

/**
 * Problems a reader would hit on this page. `page` is a getPage result, `pages` the listPages pages
 * (with block summaries). Returns compact lines, empty when the page is clean.
 */
export function checkPage(page, pages, { parent } = {}) {
  const problems = [];
  const drills = [];
  const byId = new Map(pages.map((p) => [p.id, p]));
  const resolve = (ref) => (String(ref).startsWith('pg-') ? byId.get(ref) : findPageRef(pages, ref));
  const linked = new Set();

  if (page.title.includes(EM_DASH)) problems.push('Em-dash in the page title.');
  const parentPage = page.parentId ? byId.get(page.parentId) : null;
  if (parent !== undefined) {
    const want = findPageRef(pages, parent);
    if (!want) problems.push(`No page ${parent} to compare the parent with.`);
    else if (want.id !== page.parentId) problems.push(`Parent is ${parentPage ? `${parentPage.title} [${parentPage.id}]` : 'none (top level)'}, expected ${want.title} [${want.id}].`);
  }

  const link = (where, ref, kind, node) => {
    const target = resolve(ref);
    if (!target) {
      problems.push(`${where}: ${kind} ${node ? `${node} ` : ''}-> ${ref} does not resolve.`);
      return;
    }
    linked.add(target.id);
    if (kind !== 'link') {
      const first = target.blocks?.[0]?.type;
      drills.push(`${where} ${node ?? ''} -> ${target.title} [${target.id}] opens ${CANVAS.has(first) ? `${first} in focus` : 'full page'}`.replace(/\s+->/, ' ->'));
    }
  };

  for (const s of pageSources(page)) {
    const where = s.tabId ? `${s.blockId}/${s.tabId}` : s.blockId;
    const texts = s.type === 'markdown' ? [s.text] : strings(s.tab);
    const dashes = texts.reduce((n, t) => n + t.split(EM_DASH).length - 1, 0);
    if (dashes) problems.push(`${where}: ${dashes} em-dash${dashes > 1 ? 'es' : ''} (U+2014).`);
    if (s.type === 'markdown') {
      for (const { ref } of extractPageLinks(s.text)) link(where, ref, 'link');
    } else if (s.type === 'diagram') {
      for (const m of String(s.tab.mermaid ?? '').matchAll(/^\s*%%\s*@drill\s+(\S+)\s+(.+?)\s*$/gm)) {
        if (!mermaidHasId(s.tab.mermaid, m[1])) problems.push(`${where}: @drill ${m[1]} names no node or subgraph.`);
        link(where, m[2], 'drill', m[1]);
      }
    } else if (s.type === 'sketch') {
      for (const el of s.tab.compact?.elements ?? []) {
        const l = typeof el.link === 'string' ? el.link.trim() : '';
        const m = /^diaflex:\/\/(pg-[\w-]+)/.exec(l) ?? /^\[\[([^\]|]+)/.exec(l);
        if (m) link(where, m[1].trim(), 'shape', el.id);
      }
    } else if (s.type === 'scene') {
      for (const o of s.tab.scene?.objects ?? []) if (o.drillDownPageId) link(where, o.drillDownPageId, 'object', o.id);
    }
  }

  const children = pages.filter((p) => p.parentId === page.id);
  const hasIndex = Boolean(findIndexBlock(page.blocks));
  const unlinked = hasIndex ? children.filter((c) => !linked.has(c.id)).map((c) => `${c.title} [${c.id}]`) : [];
  if (unlinked.length) problems.push(`Children missing from the index: ${unlinked.join('; ')}`);
  return {
    parent: parentPage ? `${parentPage.title} [${parentPage.id}]` : null,
    children: children.length,
    ...(hasIndex ? { next: nextChildNumber(pages, page) } : {}),
    drills,
    problems,
  };
}
