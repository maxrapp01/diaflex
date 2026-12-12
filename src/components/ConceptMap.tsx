import { useMemo, useState, type MouseEvent } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Search } from 'lucide-react';
import type { PageItem } from '../types/model';
import { useWorkspace } from '../store/workspaceStore';
import { conceptList } from '../store/concepts';
import '../styles/concepts.css';

export function ConceptMap({ page, paneId }: { page: PageItem; paneId: string }) {
  const { state: { pages }, openPage } = useWorkspace();
  const [trail, setTrail] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const [limit, setLimit] = useState(30);
  const index = page.conceptIndex;
  const items = useMemo(() => index ? conceptList(pages, query).sort((a,b) =>
    a.title.localeCompare(b.title)) : [], [pages, query, index]);
  const entries = Object.values(pages);
  const latest = items.reduce<typeof items[number] | undefined>((pick, item) =>
    !pick || pages[item.pageId].updatedAt > pages[pick.pageId].updatedAt ||
    (pages[item.pageId].updatedAt === pages[pick.pageId].updatedAt && item.links.length > pick.links.length)
      ? item : pick, undefined);
  const id = index ? trail.at(-1) || latest?.pageId : page.id;
  const current = id && pages[id]?.concept ? pages[id] : latest && pages[latest.pageId];
  const info = current?.concept;
  function visit(target: string, e: MouseEvent, preview = false) {
    const newPane = e.metaKey || e.ctrlKey;
    if (index && preview && !newPane) {
      setTrail(t => [...t, target].slice(-50));
      setQuery('');
      setAll(false);
      e.currentTarget.closest('.pane-body')?.scrollTo({ top: 0 });
    } else openPage(target, newPane ? { newPane, sourcePaneId: paneId } : { inPaneId: paneId });
  }
  const incoming = entries.flatMap(p => (p.concept?.links ?? [])
    .filter(edge => edge.target === current?.id).map(edge => ({ page: p, relation: edge.relation, incoming: true })));
  const edges = [...(info?.links ?? []).filter(l => pages[l.target])
    .map(l => ({ page: pages[l.target], relation: l.relation, incoming: false })), ...incoming];

  return <section className="concept-map" data-concept-id={query ? undefined : current?.id}>
    {index && <div className="concept-search">
      <Search size={16} />
      <input placeholder="Find a concept, alias or category" aria-label="Find a concept" value={query}
        onChange={e => { setQuery(e.target.value); setLimit(30); }}
        onKeyDown={e => {
          if (e.key === 'Escape') { e.stopPropagation(); setQuery(''); }
          if (e.key === 'Enter' && query && items.length) {
            const best = items.find(i => [i.title, ...i.aliases].some(s => s.toLowerCase() === query.trim().toLowerCase()));
            setQuery(''); setAll(false); setTrail(t => [...t, (best ?? items[0]).pageId].slice(-50));
          }
        }} />
      <span>{items.length}</span>
    </div>}
    {!query && current && info && <>
      {index && <div className="concept-heading">
        {trail.length > 0 && <button title="Previous concept" onClick={() => {setTrail(trail.slice(0,-1)); setAll(false);}}><ArrowLeft size={16}/></button>}
        <button data-page-link={current.id} onClick={e => visit(current.id, e)} title="Open concept page">
          {current.title} <ArrowUpRight size={15}/>
        </button>
      </div>}
      <div className="concept-kind"><strong>{info.category}</strong>{info.aliases.length > 0 && <span>{info.aliases.join(' · ')}</span>}</div>
      <p>{info.summary}</p>
      {edges.length > 0 && <div className="concept-tree">
        <strong>{current.title}</strong>
        <div>{edges.slice(0, all ? undefined : 6).map(edge =>
          <button key={JSON.stringify([edge.incoming,edge.page.id,edge.relation])}
            data-page-link={edge.page.id} title={edge.page.concept?.summary}
            onClick={e => visit(edge.page.id,e,true)}>
            {edge.incoming ? <><ArrowLeft size={15}/><b>{edge.page.title}</b><span>{edge.relation} {current.title}</span></>
              : <><span>{edge.relation}</span><ArrowRight size={15}/><b>{edge.page.title}</b></>}
          </button>)}
          {edges.length > 6 && <button onClick={() => setAll(!all)}>{all ? 'Show fewer' : 'Show all ' + edges.length + ' connections'}</button>}
        </div>
      </div>}
      <div className="concept-links">
        {info.sourcePageIds.filter(id => pages[id]).map(id =>
          <button data-page-link={id} key={id} onClick={e => visit(id,e)}><BookOpen size={14}/>{pages[id].title}</button>)}
        {info.sources.map(s => <a href={s.url} target="_blank" rel="noreferrer" key={s.url}>{s.title} <ArrowUpRight size={13}/></a>)}
      </div>
    </>}
    {index && <>
      {query && !items.length && <p>No matching concepts.</p>}
      {!query && <small>Select a term in a lesson, then use Space → Write → Map concept.</small>}
      <div className="concept-list">
        {items.slice(0, limit).map(item => <button key={item.pageId} data-page-link={item.pageId}
          title={item.summary} aria-current={!query && current?.id === item.pageId}
          onClick={e => visit(item.pageId, e, true)}>
          <b>{item.title}</b><span>{item.category}</span><ArrowRight size={14}/>
        </button>)}
        {items.length > limit && <button onClick={() => setLimit(limit + 30)}>Show more ({items.length - limit} remaining)</button>}
      </div>
    </>}
  </section>;
}
