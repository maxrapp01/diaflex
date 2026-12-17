import { MessageCircle } from 'lucide-react';
import type { ChatRoute } from '../notes/recipient';

export function SendDestination({ route, onChoose }: { route: ChatRoute; onChoose?: () => void }) {
  const { choices, label, target } = route;
  const help = target
    ? `Send to ${label} (${target.id}). Ask another chat to listen for Diaflex notes to add it here.`
    : choices.length ? 'Choose the chat that should answer.' : 'Send saves the question locally. Ask your coding agent to answer your sent Diaflex notes.';
  return (
    <div className="send-destination" title={help}>
      <MessageCircle size={13} aria-hidden />
      {choices.length > 1 || route.needsChoice ? (
        <select value={target?.id ?? ''} aria-label="Send to chat"
          onChange={event => { route.choose(event.target.value); onChoose?.(); }}>
          <option value="" disabled>Choose chat</option>
          {choices.map(chat => <option key={chat.id} value={chat.id}>{chat.label}</option>)}
        </select>
      ) : <span aria-label={help}>{label}</span>}
    </div>
  );
}
