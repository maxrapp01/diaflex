import type { PageItem } from '../types/model';

/**
 * Page links in Markdown: `[[Page Title]]` or `[[Page Title|shown text]]` (a page id works
 * in place of the title). The four `kind:` prefixes are the visual-grammar tokens, not links.
 */
const WIKI_LINK = /\[\[(?!(?:shape|arrow|color|subgraph):)([^\[\]|\n]+?)(?:\|([^\[\]\n]+?))?\]\]/g;

export interface WikiLink {
  /** Page title or id as written */
  ref: string;
  label?: string;
}

export function wikiLinkRegex(): RegExp {
  return new RegExp(WIKI_LINK.source, 'g');
}

/** Removes fenced and inline code so links inside code are not treated as links. */
function stripCode(markdown: string): string {
  return markdown.replace(/```[\s\S]*?(?:```|$)/g, '').replace(/`[^`\n]*`/g, '');
}

export function extractPageLinks(markdown: string): WikiLink[] {
  const out: WikiLink[] = [];
  for (const m of stripCode(markdown).matchAll(wikiLinkRegex())) {
    out.push({ ref: m[1].trim(), label: m[2]?.trim() });
  }
  return out;
}

const norm = (s: string) => s.trim().toLowerCase();

/**
 * Resolves a link target to a page: an exact id wins, otherwise the title (case-insensitive).
 * When several pages share a title the nearest one wins: a child of the linking page, then
 * a sibling, then whichever comes first.
 */
export function resolvePageRef(
  pages: Record<string, PageItem>,
  ref: string,
  fromPageId?: string
): PageItem | undefined {
  const raw = ref.trim();
  if (!raw) return undefined;
  if (pages[raw]) return pages[raw];
  const key = norm(raw);
  const matches = Object.values(pages).filter((p) => norm(p.title) === key);
  if (matches.length <= 1) return matches[0];
  const from = fromPageId ? pages[fromPageId] : undefined;
  return (
    matches.find((p) => from && p.parentId === from.id) ??
    matches.find((p) => from && p.parentId === from.parentId && p.id !== from.id) ??
    matches.sort((a, b) => a.createdAt - b.createdAt || a.order - b.order)[0]
  );
}

/** Rewrites `[[Old Title]]` / `[[Old Title|label]]` to the new title (used when a page is renamed). */
export function rewriteWikiLinks(markdown: string, oldTitle: string, newTitle: string): string {
  const key = norm(oldTitle);
  if (!markdown.includes('[[')) return markdown;
  return markdown.replace(wikiLinkRegex(), (whole, ref: string, label?: string) =>
    norm(ref) === key ? `[[${newTitle}${label ? `|${label}` : ''}]]` : whole
  );
}

export function linkChoices(pages: Record<string, PageItem>, from: string, recent: string[], query: string) {
  const parent = pages[from]?.parentId;
  const terms = norm(query).split(/\s+/).filter(Boolean);
  const items = Object.values(pages).filter(p => p.id !== from).map(page => {
    const path = [];
    const seen = new Set<string>();
    for (let id = page.parentId; id && pages[id] && !seen.has(id); id = pages[id].parentId) {
      seen.add(id);
      path.unshift(pages[id].title);
    }
    const priority = page.id === parent ? 0 : page.parentId === from ? 1 : page.parentId === parent ? 2 : 3;
    return { page, path: path.join(' / ') || 'Top level', priority };
  });
  const ordered = items.sort((a, b) => a.priority - b.priority || a.page.order - b.page.order);
  if (terms.length) return ordered.filter(({ page, path }) => {
    const full = norm(path + ' / ' + page.title);
    return terms.every(t => full.includes(t));
  });
  const nearby = ordered.filter(i => i.priority < 3).slice(0, 5);
  const visits = recent.flatMap(id => items.filter(i => i.page.id === id && !nearby.includes(i)));
  return [...nearby, ...visits, ...ordered.filter(i => !nearby.includes(i) && !visits.includes(i))].slice(0, 10);
}
