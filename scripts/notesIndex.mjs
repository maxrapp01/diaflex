/**
 * Pure helpers for `pnpm diaflex notes-index` and `pnpm diaflex add-note`.
 * No bridge calls here, so they can be tested without a browser.
 */

const NUMBER_RE = /^(\d+)\.\s+/;
const HEADING_RE = /^#{1,6}\s+Index\s*$/i;
const BULLET_RE = /^\s*[-*]\s+/;
const ENTRY_RE = /^\s*[-*]\s+\[\[(pg-[\w-]+)(?:\|([^\]]*))?\]\]\s*(?:·\s*)?(.*)$/;
const EM_DASH = '\u2014';

export const numberOf = (title) => {
  const m = NUMBER_RE.exec(String(title ?? '').trim());
  return m ? Number(m[1]) : null;
};

export const stripNumber = (title) => String(title ?? '').trim().replace(NUMBER_RE, '').trim();

/** The pinned Notes page is the top-level page titled "Notes"; `parent` overrides it (by ID or exact title). */
export function findNotesRoot(pages, parent) {
  if (parent) return pages.find((p) => p.id === parent) ?? pages.find((p) => p.title === parent) ?? null;
  return pages.find((p) => !p.parentId && p.title === 'Notes') ?? null;
}

/** Every page under root, depth first, in sidebar order. */
export function descendants(pages, rootId) {
  const out = [];
  const walk = (id, depth) => {
    for (const p of pages) if (p.parentId === id) {
      out.push({ ...p, depth });
      walk(p.id, depth + 1);
    }
  };
  walk(rootId, 0);
  return out;
}

const walkBlocks = (blocks, fn) => {
  for (const b of blocks ?? []) {
    fn(b);
    if (b.type === 'toggle') walkBlocks(b.blocks, fn);
    if (b.type === 'columns') for (const col of b.columns ?? []) walkBlocks(col, fn);
  }
};

/** The Markdown block that holds an "Index" heading. */
export function findIndexBlock(blocks) {
  let found = null;
  walkBlocks(blocks, (b) => {
    if (!found && b.type === 'markdown' && String(b.content ?? '').split('\n').some((l) => HEADING_RE.test(l.trim()))) found = b;
  });
  return found;
}

/** Line range of the index list: [heading line, last bullet line] (last is the heading when the list is empty). */
function indexRange(lines) {
  const head = lines.findIndex((l) => HEADING_RE.test(l.trim()));
  if (head < 0) return null;
  let last = head;
  for (let i = head + 1; i < lines.length; i++) {
    const l = lines[i];
    if (/^#{1,6}\s/.test(l.trim())) break;
    if (BULLET_RE.test(l)) last = i;
    else if (l.trim() && last === head) break; // prose before any bullet: not a list
    else if (l.trim() && !/^\s+\S/.test(l)) break; // prose after the list ends it; indented lines continue a bullet
  }
  return { head, last };
}

export function parseIndex(content) {
  const lines = String(content ?? '').split('\n');
  const range = indexRange(lines);
  if (!range) return [];
  const entries = [];
  for (let i = range.head + 1; i <= range.last; i++) {
    const m = ENTRY_RE.exec(lines[i]);
    if (m) entries.push({ id: m[1], label: (m[2] ?? '').trim(), cue: m[3].trim() });
  }
  return entries;
}

/** Insert one line right after the last bullet of the index list. Every other line stays byte for byte. */
export function appendIndexLine(content, line) {
  const lines = String(content ?? '').split('\n');
  const range = indexRange(lines);
  if (!range) throw new Error('NO_INDEX: no "## Index" heading in this Markdown block.');
  if (range.last > range.head) {
    lines.splice(range.last + 1, 0, line);
    return lines.join('\n');
  }
  // Empty list: one blank line between heading and list, and before whatever follows.
  const at = lines[range.head + 1] === '' ? range.head + 2 : range.head + 1;
  const insert = at === range.head + 1 ? ['', line] : [line];
  if (lines[at]?.trim()) insert.push('');
  lines.splice(at, 0, ...insert);
  return lines.join('\n');
}

export function nextNumber(notes, entries = []) {
  let max = 0;
  for (const n of notes) max = Math.max(max, numberOf(n.title) ?? 0);
  for (const e of entries) max = Math.max(max, numberOf(e.label) ?? 0);
  return max + 1;
}

export function formatIndexLine(id, label, cue) {
  const c = String(cue ?? '').trim();
  return `- [[${id}|${label}]]${c ? ` · ${c}` : ''}`;
}

/** Page links in a Markdown body: [[pg-x]], [[pg-x|label]], [[Title]] and Mermaid `%% @drill Node pg-x`. */
export function findLinks(markdown) {
  const text = String(markdown ?? '');
  const links = [];
  for (const m of text.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)) links.push(m[1].trim());
  for (const m of text.matchAll(/@drill\s+\S+\s+(pg-[\w-]+)/g)) links.push(m[1]);
  return [...new Set(links)];
}

export function unresolvedLinks(markdown, pages) {
  const ids = new Set(pages.map((p) => p.id));
  const titles = new Set(pages.map((p) => p.title.trim().toLowerCase()));
  return findLinks(markdown).filter((l) => (l.startsWith('pg-') ? !ids.has(l) : !titles.has(l.toLowerCase())));
}

const STOP = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'is', 'it', 'what', 'who', 'how', 'why', 'does', 'do', 'vs', 'with']);
const words = (s) => new Set(stripNumber(s).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w)));
const norm = (s) => [...words(s)].sort().join(' ');

/** Existing notes whose title or index label shares most of its words with `title`. */
export function similarNotes(title, notes, entries = []) {
  const labels = new Map(entries.map((e) => [e.id, e.label]));
  const mine = words(title);
  const out = [];
  for (const n of notes) {
    for (const t of [n.title, labels.get(n.id)].filter(Boolean)) {
      const theirs = words(t);
      const shared = [...mine].filter((w) => theirs.has(w)).length;
      const score = shared / Math.max(1, Math.min(mine.size, theirs.size));
      if (score >= 0.6 && shared > 0) {
        out.push(`${n.title} (${n.id})`);
        break;
      }
    }
  }
  return out;
}

export class NoteError extends Error {
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.code = code;
  }
}

/**
 * Work out everything add-note will write, or throw a NoteError before anything is written.
 * `root` is the Notes page (from getPage, with blocks), `pages` the listPages pages.
 */
export function planNote({ pages, root, title, short, cue, body }) {
  if (!root) throw new NoteError('NO_NOTES_PAGE', 'no top-level page titled "Notes". Pass --parent <pageId>.');
  const block = findIndexBlock(root.blocks);
  if (!block) throw new NoteError('NO_INDEX', `no Markdown block with an "## Index" heading on ${root.id}.`);
  const markdown = String(body ?? '').trim();
  if (!markdown) throw new NoteError('EMPTY_BODY', 'pipe the note Markdown on stdin.');
  const bare = stripNumber(title);
  if (!bare) throw new NoteError('NO_TITLE', 'pass --title "<title>".');
  if (/[\n\r[\]|]/.test(bare)) throw new NoteError('BAD_TITLE', 'the title cannot contain line breaks, [, ] or |.');
  const label = stripNumber(short) || bare.split(' · ')[0].trim();
  if (/[\n\r[\]|]/.test(label)) throw new NoteError('BAD_TITLE', 'the short title cannot contain line breaks, [, ] or |.');

  const notes = descendants(pages, root.id);
  const entries = parseIndex(block.content);
  const labels = new Map(entries.map((e) => [e.id, e.label]));
  const mine = new Set([norm(bare), norm(label)]);
  const dup = notes.find((n) => [n.title, n.title.split(' · ')[0], labels.get(n.id)].some((t) => t && mine.has(norm(t))));
  if (dup) throw new NoteError('DUPLICATE', `"${dup.title}" (${dup.id}) already exists. Update that page instead.`);

  const n = nextNumber(notes, entries);
  const finalTitle = `${n}. ${bare}`;
  const indexLabel = `${n}. ${label}`;
  const warnings = [];
  const given = numberOf(title);
  if (given !== null && given !== n) warnings.push(`Renumbered: you passed ${given}, the next number is ${n}.`);
  const unresolved = unresolvedLinks(markdown, pages);
  if (unresolved.length) warnings.push(`Unresolved links: ${unresolved.join(', ')}`);
  for (const [name, text] of [['title', title], ['short', short], ['cue', cue], ['body', markdown]]) {
    if (String(text ?? '').includes(EM_DASH)) warnings.push(`Em-dash (U+2014) in ${name}.`);
  }
  const similar = similarNotes(`${bare} ${label}`, notes, entries);
  if (similar.length) warnings.push(`Similar notes: ${similar.join('; ')}`);
  return { number: n, title: finalTitle, label: indexLabel, cue: String(cue ?? '').trim(), markdown, block, warnings };
}

/** One line per note for notes-index: number, ID, title, index cue. */
export function describeNotes(pages, root) {
  const block = findIndexBlock(root.blocks);
  const entries = block ? parseIndex(block.content) : [];
  const byId = new Map(entries.map((e) => [e.id, e]));
  const notes = descendants(pages, root.id);
  const lines = notes.map((n) => {
    const e = byId.get(n.id);
    const cue = e ? (e.cue ? ` · ${e.cue}` : '') : ' (not in index)';
    return `${'  '.repeat(n.depth)}${n.title} [${n.id}]${cue}`;
  });
  const ids = new Set(notes.map((n) => n.id));
  for (const e of entries) if (!ids.has(e.id)) lines.push(`(index only) ${e.label} [${e.id}] not a child of ${root.id}`);
  return { indexBlockId: block?.id ?? null, next: nextNumber(notes, entries), lines };
}
