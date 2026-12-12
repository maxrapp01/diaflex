import type { PageItem, WorkspaceState } from '../types/model';

export interface Concept {
  category: string;
  summary: string;
  aliases: string[];
  links: { relation: string; target: string }[];
  sourcePageIds: string[];
  sources: { title: string; url: string }[];
}

export type ConceptInput = Pick<Concept, 'summary' | 'category'> &
  Partial<Pick<Concept, 'links' | 'sources' | 'aliases'>> & {
    title: string;
    sourcePageId?: string;
    replaceLinks?: boolean;
  };

const key = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const field = (s: string) => {
  if (typeof s !== 'string' || !s.trim()) throw new Error('Concept names, categories, summaries and link labels must be nonempty text.');
  return s.trim();
};

export function conceptList(pages: WorkspaceState['pages'], query = '') {
  const match = key(query);
  return Object.values(pages).flatMap(p => {
    const c = p.concept;
    if (!c || ![p.title, ...c.aliases, c.category, c.summary].some(v => key(v).includes(match))) return [];
    return [{ pageId: p.id, title: p.title, ...c,
      links: c.links.flatMap(l => pages[l.target] ? [{ ...l, target: pages[l.target].title }] : []) }];
  });
}

// Resolve names first so a batch can link to later entries or fail without partial writes.
export function planConcepts(state: WorkspaceState, raw: ConceptInput | ConceptInput[], now = Date.now()) {
  const entries = Array.isArray(raw) ? raw : [raw];
  if (!entries.length) throw new Error('Provide at least one concept.');
  const pages = { ...state.pages };
  const existing = Object.values(pages);
  const hidden = state.shelf?.flatMap(branch => Object.values(branch.pages)) ?? [];
  if (hidden.some(p => p.conceptIndex)) throw new Error('Restore the Concepts index before mapping.');
  let order = Math.max(-1, ...existing.map(p => p.order));
  const create = (title: string, parentId: string | null): PageItem => ({
    id: 'pg-' + crypto.randomUUID().slice(0, 8), parentId, title, blocks: [],
    createdAt: now, updatedAt: now, order: ++order,
  });
  const root = existing.find(p => p.conceptIndex) ??
    existing.find(p => !p.parentId && !p.pdf && key(p.title) === 'concepts') ?? create('Concepts', null);
  pages[root.id] = { ...root, conceptIndex: true };
  const names = new Map<string, string>();
  function register(name: string, id: string) {
    const prev = names.get(key(name));
    if (prev && prev !== id) throw new Error('Ambiguous concept name: ' + name);
    names.set(key(name), id);
  }
  for (const p of [...existing, ...hidden]) {
    if (p.concept) for (const name of [p.title, ...p.concept.aliases]) register(name, p.id);
  }
  const touched = new Set<string>();
  const mapped = entries.map(input => {
    const title = field(input.title);
    const aliases = (input.aliases ?? []).map(field);
    const id = [title, ...aliases].map(s => names.get(key(s))).find(Boolean);
    if (id && !pages[id]) throw new Error('Restore the archived or deleted concept first: ' + title);
    const page = id ? pages[id] : create(title, root.id);
    if (touched.has(page.id)) throw new Error('Combine duplicate entries for ' + page.title);
    touched.add(page.id);
    const old = page.concept;
    const allNames = [title, ...aliases, ...(old?.aliases ?? [])];
    for (const name of allNames) register(name, page.id);
    const sourcePageIds = new Set(old?.sourcePageIds);
    if (input.sourcePageId) {
      if (!state.pages[input.sourcePageId]) throw new Error('Unknown source page: ' + input.sourcePageId);
      if (input.sourcePageId !== page.id) sourcePageIds.add(input.sourcePageId);
    }
    const sources = new Map(old?.sources.map(s => [s.url, s]));
    for (const s of input.sources ?? []) {
      const url = new URL(s.url);
      if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Use web links for sources.');
      sources.set(url.href, { title: field(s.title), url: url.href });
    }
    pages[page.id] = { ...page, updatedAt: now, concept: {
      aliases: [...new Map(allNames.map(s => [key(s), s])).values()].filter(s => key(s) !== key(page.title)),
      category: field(input.category), summary: field(input.summary),
      sourcePageIds: [...sourcePageIds], sources: [...sources.values()],
      links: input.replaceLinks ? [] : [...old?.links ?? []],
    } };
    return { pageId: page.id, title: page.title, created: !id };
  });
  entries.forEach((input, i) => {
    const id = mapped[i].pageId;
    const links = pages[id].concept!.links;
    for (const edge of input.links ?? []) {
      const target = names.get(key(field(edge.target)));
      if (!target || !pages[target]) throw new Error('Map this target in the same batch or use an existing concept: ' + edge.target);
      if (target === id) throw new Error('A concept cannot link to itself.');
      const relation = field(edge.relation);
      if (!links.some(l => l.target === target && key(l.relation) === key(relation))) links.push({ target, relation });
    }
  });
  return { pages, result: { indexId: root.id, pageId: mapped[0].pageId, mapped } };
}
