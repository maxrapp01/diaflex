import { useEffect, useMemo, useRef, useState } from 'react';
import { Link2 } from 'lucide-react';
import { useWorkspace } from '../store/workspaceStore';
import { linkChoices } from '../utils/pageLinks';
import { Popover } from './Popover';

function Search({ pageId, insert }: { pageId: string; insert: (id: string) => void }) {
  const { state, recentPages } = useWorkspace();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const items = useMemo(() => linkChoices(state.pages, pageId, recentPages, query),
    [state.pages, pageId, recentPages, query]);
  useEffect(() => {
    list.current?.children[index]?.scrollIntoView({ block: 'nearest' });
  }, [index, query]);
  return <>
    <input autoFocus type="search" aria-label="Find page" placeholder="Search title or folder" value={query}
      onChange={e => { setQuery(e.target.value); setIndex(0); }}
      onKeyDown={e => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          if (items[index]) (list.current?.children[index] as HTMLButtonElement)?.click();
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (items.length) setIndex((index + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length);
        }
      }} />
    <div role="listbox" ref={list} className="scroller">
      {items.map(({ page, path }, i) => <button key={page.id} role="option" aria-selected={index === i}
        title={path + ' / ' + page.title} onMouseDown={e => e.preventDefault()} onClick={() => insert(page.id)}>
        <span>{page.title}</span><small>{path}</small>
      </button>)}
      {!items.length && <small>No matching pages</small>}
    </div>
  </>;
}

export function LinkPicker(props: Parameters<typeof Search>[0]) {
  return <Popover label="Link a page" className="link-picker" button={<><Link2 size={12} />Link a page…</>}>
    <Search {...props} />
  </Popover>;
}
