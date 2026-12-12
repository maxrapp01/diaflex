import type { NoteListener } from './notesTypes';

export function chatName(id: string, name?: string) {
  return name || 'Chat ' + id.slice(-6);
}

export function recipientFor(listeners: NoteListener[], preferred?: string) {
  const active = listeners.filter(l => l.alive);
  const choices = active.map(({ sessionId, name }) => {
    const duplicate = name && active.some(other => other.name === name && other.sessionId !== sessionId);
    return { id: sessionId, label: chatName(sessionId, name) + (duplicate ? ' · ' + sessionId.slice(-6) : '') };
  });
  const target = choices.find(chat => chat.id === preferred) ?? (!preferred && choices.length === 1 ? choices[0] : undefined);
  return {
    choices,
    target,
    needsChoice: choices.length > 0 && !target,
    label: target?.label ?? (choices.length ? 'Choose chat' : 'Next listener'),
  };
}

export type ChatRoute = ReturnType<typeof recipientFor> & { choose: (id: string) => void };
