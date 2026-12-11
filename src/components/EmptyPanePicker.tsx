import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, FilePlus, FileText, Folder, FolderOpen, Pin, Search } from 'lucide-react';
import { useWorkspace } from '../store/workspaceStore';
import type { PageItem } from '../types/model';

/** What an empty pane shows: find a page (or start a new one) and open it right here */
export const EmptyPanePicker: React.FC<{ paneId: string }> = ({ paneId }) => {
  const { state, openPage, createPage } = useWorkspace();
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const childrenMap = useMemo(() => {
    const map = new Map<string | null, PageItem[]>();
    for (const p of Object.values(state.pages)) {
      const key = p.parentId && state.pages[p.parentId] ? p.parentId : null;
      const list = map.get(key) ?? [];
      list.push(p);
      map.set(key, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.order - b.order);
    return map;
  }, [state.pages]);

  const pinned = useMemo(
    () => (state.pinnedPageIds ?? []).map((id) => state.pages[id]).filter((p): p is PageItem => Boolean(p && !p.parentId)),
    [state.pinnedPageIds, state.pages]
  );
  const pinnedSet = useMemo(() => new Set(pinned.map((p) => p.id)), [pinned]);
  const roots = useMemo(
    () => [...pinned, ...(childrenMap.get(null) ?? []).filter((p) => !pinnedSet.has(p.id))],
    [childrenMap, pinned, pinnedSet]
  );

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return Object.values(state.pages)
      .filter((p) => p.title.toLowerCase().includes(q))
      .sort((a, b) => {
        const ap = a.title.toLowerCase().startsWith(q) ? 0 : 1;
        const bp = b.title.toLowerCase().startsWith(q) ? 0 : 1;
        return ap - bp || a.title.localeCompare(b.title);
      })
      .slice(0, 60);
  }, [query, state.pages]);

  const open = (pageId: string) => openPage(pageId, { inPaneId: paneId });

  const parentTitle = (p: PageItem) => (p.parentId ? state.pages[p.parentId]?.title : undefined);

  const renderRow = (page: PageItem, depth: number): React.ReactNode => {
    const kids = childrenMap.get(page.id) ?? [];
    const isOpen = Boolean(expanded[page.id]);
    const Icon = depth === 0 ? (isOpen && kids.length ? FolderOpen : Folder) : FileText;
    return (
      <React.Fragment key={page.id}>
        <button
          type="button"
          className="empty-pane-row"
          style={{ paddingLeft: 6 + depth * 16 }}
          data-page-link={page.id}
          title={`Open here (middle-click: open in the target pane)`}
          onClick={() => open(page.id)}
        >
          <span
            className="empty-pane-chevron"
            style={{ visibility: kids.length ? 'visible' : 'hidden' }}
            onClick={(e) => {
              e.stopPropagation();
              setExpanded((x) => ({ ...x, [page.id]: !x[page.id] }));
            }}
          >
            {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </span>
          <Icon size={13} className="empty-pane-icon" />
          <span className="empty-pane-title">{page.title}</span>
          {depth === 0 && pinnedSet.has(page.id) && <Pin size={10} className="empty-pane-pin" />}
        </button>
        {isOpen && kids.map((k) => renderRow(k, depth + 1))}
      </React.Fragment>
    );
  };

  return (
    <div className="empty-pane">
      <div className="empty-pane-card">
        <div className="empty-pane-search">
          <Search size={13} />
          <input
            type="search"
            placeholder="Open a page here..."
            value={query}
            aria-label="Find a page to open in this pane"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matches && matches[0]) open(matches[0].id);
              if (e.key === 'Escape') setQuery('');
            }}
          />
        </div>
        <div className="empty-pane-list scroller">
          {matches ? (
            matches.length === 0 ? (
              <div className="empty-pane-none">No matching pages</div>
            ) : (
              matches.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="empty-pane-row"
                  data-page-link={p.id}
                  onClick={() => open(p.id)}
                >
                  {p.parentId ? <FileText size={13} className="empty-pane-icon" /> : <Folder size={13} className="empty-pane-icon" />}
                  <span className="empty-pane-title">{p.title}</span>
                  {parentTitle(p) && <span className="empty-pane-parent">{parentTitle(p)}</span>}
                </button>
              ))
            )
          ) : (
            roots.map((p) => renderRow(p, 0))
          )}
        </div>
        <button
          type="button"
          className="empty-pane-new"
          onClick={() => createPage(null, 'Untitled Page', undefined, { inPaneId: paneId })}
        >
          <FilePlus size={13} /> New page
        </button>
      </div>
    </div>
  );
};
