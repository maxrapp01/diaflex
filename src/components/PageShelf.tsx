import { Archive, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DAY, TRASH_DAYS } from '../store/pageShelf';
import { useWorkspace } from '../store/workspaceStore';
import { Popover } from './Popover';

function Contents({ trash }: { trash: boolean }) {
  const { state: { pages, shelf = [] }, restorePage } = useWorkspace();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const entries = shelf.filter(b => Boolean(b.expires) === trash);
  return <>
    <small>{trash ? 'Trash · deleted after ' + TRASH_DAYS + ' days' : 'Archive · kept until you restore'}</small>
    {!entries.length && <small>No pages here</small>}
    {entries.map(item => {
      const root = item.pages[item.id];
      const count = Object.keys(item.pages).length;
      const days = item.expires && Math.max(0, Math.ceil((item.expires - now) / DAY));
      const ancestor = root.parentId && shelf.find(b => b.pages[root.parentId!]);
      const location = root.parentId && pages[root.parentId]?.title;
      return <div key={item.id}>
        <button disabled={!!ancestor || days === 0} onClick={() => restorePage(item.id)}>
          <span>
            {root.title}{count > 1 && ' +' + (count - 1)}
            <small>{ancestor ? 'Restore ' + ancestor.pages[ancestor.id].title + ' first' : location || 'Top level'}
              {days !== undefined && ' · ' + days + (days === 1 ? ' day left' : ' days left')}</small>
          </span>
          Restore
        </button>
      </div>;
    })}
  </>;
}

export function PageShelf() {
  const { state } = useWorkspace();
  const compact = state.sidebarWidth < 188;
  return <div className="sidebar-footer">
    <Popover label="Archive" button={<><Archive size={13} />{!compact && 'Archive'}</>} className="page-shelf">
      <Contents trash={false} />
    </Popover>
    <Popover label="Trash" button={<><Trash2 size={13} />{!compact && 'Trash'}</>} className="page-shelf">
      <Contents trash />
    </Popover>
  </div>;
}
