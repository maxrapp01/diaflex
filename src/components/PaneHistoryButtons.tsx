import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useWorkspace } from '../store/workspaceStore';

export function PaneHistoryButtons({ paneId }: { paneId: string }) {
  const { canGoBack, canGoForward, goPaneHistory } = useWorkspace();
  const size = { width: 22, height: 22, minWidth: 22 };
  return <>
    <button type="button" className="icon-btn" style={size} disabled={!canGoBack(paneId)}
      title="Back (Cmd+[ or mouse back)" aria-label="Go back in pane history"
      onClick={() => goPaneHistory(paneId, -1)}>
      <ArrowLeft size={13} />
    </button>
    <button type="button" className="icon-btn" style={size} disabled={!canGoForward(paneId)}
      title="Forward (Cmd+] or mouse forward)" aria-label="Go forward in pane history"
      onClick={() => goPaneHistory(paneId, 1)}>
      <ArrowRight size={13} />
    </button>
  </>;
}
