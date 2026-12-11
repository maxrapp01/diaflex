import React, { useEffect, useRef, useState } from 'react';

type LinkStatus = 'here' | 'other' | 'offline' | 'connecting';

const READ_ACTIONS = new Set(['getContext', 'listPages', 'getPage', 'exportPageMarkdown', 'getPdfText']);
const VIEW_ACTIONS = new Set(['renderBlock', 'renderSketch', 'captureScreenshot']);

function activityLabel(action: string): string {
  if (READ_ACTIONS.has(action)) return 'reading';
  if (VIEW_ACTIONS.has(action)) return 'looking';
  return 'editing';
}

const TITLES: Record<LinkStatus, string> = {
  here: 'AI agents see and edit this tab (pnpm diaflex ...)',
  other: 'AI agents are following another Diaflex tab. Click anywhere in this tab to switch them here.',
  offline: 'Not connected to the dev server, so AI agents cannot see this tab. Is pnpm dev running?',
  connecting: 'Connecting to the dev server...',
};

/** Toolbar pill: is this the tab AI agents follow, and are they doing something right now? */
export const AiLinkIndicator: React.FC<{ listening: boolean }> = ({ listening }) => {
  const [status, setStatus] = useState<LinkStatus>(
    () => ((window as Window & { __diaflexAiLink?: LinkStatus }).__diaflexAiLink ?? 'connecting')
  );
  const [activity, setActivity] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const onLink = (ev: Event) => setStatus((ev as CustomEvent<{ status: LinkStatus }>).detail.status);
    const onCommand = (ev: Event) => {
      const action = (ev as CustomEvent<{ action: string }>).detail.action;
      setActivity(activityLabel(action));
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setActivity(null), 1800);
    };
    window.addEventListener('diaflex:ai-link', onLink);
    window.addEventListener('diaflex:ai-command', onCommand);
    return () => {
      window.removeEventListener('diaflex:ai-link', onLink);
      window.removeEventListener('diaflex:ai-command', onCommand);
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  if (!import.meta.env.DEV) return null;

  return (
    <span
      className={`ai-link-pill is-${status}${status === 'here' && listening ? ' is-listening' : ''}${activity ? ' is-active' : ''}`}
      title={
        activity
          ? `AI ${activity} in this tab`
          : `${TITLES[status]}${status === 'here' ? (listening ? ' An AI session is listening for notes you Send.' : ' No AI session is listening for notes right now (Send still queues them for the next one).') : ''}`
      }
      role="status"
      aria-live="polite"
    >
      <span>Focus</span>
    </span>
  );
};
