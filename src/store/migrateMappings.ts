import type { PageItem } from '../types/model';

type LegacyPage = PageItem & {
  conceptIndex?: boolean;
  concept?: {
    category: string;
    aliases: string[];
    summary: string;
    links: { relation: string; target: string }[];
    sourcePageIds: string[];
    sources: { title: string; url: string }[];
  };
};

// Retire the experimental index without losing saved content, page IDs or pins.
export function migrateMappings(pages: Record<string, LegacyPage>): Record<string, PageItem> {
  const result = { ...pages };
  for (const page of Object.values(pages)) {
    if (!page.conceptIndex && !page.concept) continue;
    const { conceptIndex, concept, ...plain } = page;
    if (conceptIndex && plain.title === 'Concepts') plain.title = 'Mappings';
    if (concept) {
      const link = (id: string) => `[[${id}|${pages[id]?.title ?? id}]]`;
      const content = [
        [`**${concept.category}**`, ...concept.aliases].join(' · '),
        concept.summary,
        concept.links.map(l => `- ${page.title} ${l.relation} ${link(l.target)}`).join('\n'),
        [...concept.sourcePageIds.map(link), ...concept.sources.map(s => `[${s.title}](${s.url})`)].join(' · '),
      ].filter(Boolean).join('\n\n');
      plain.blocks = [{ id: 'blk-map-' + page.id, type: 'markdown', content }, ...page.blocks];
    }
    result[page.id] = plain;
  }
  return result;
}
