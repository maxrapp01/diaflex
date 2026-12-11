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

const LABELS: Record<LinkStatus, string> = {
  here: 'AI here',
  other: 'AI: other tab',
  offline: 'AI offline',
  connecting: 'AI',
};

/** Toolbar pill: is this the tab AI agents follow, and are they doing something right now? */
export const AiLinkIndicator: React.FC = () => {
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
      className={`ai-link-pill is-${status}${activity ? ' is-active' : ''}`}
      title={TITLES[status]}
      role="status"
      aria-live="polite"
    >
      <span className="ai-link-dot" />
      <span>{activity ? `AI ${activity}` : LABELS[status]}</span>
    </span>
  );
};
