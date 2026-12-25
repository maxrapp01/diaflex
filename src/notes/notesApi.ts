/**
 * Thin fetch wrappers for the dev server's notes endpoints. Every call fails soft:
 * in a static build or when the dev server is down, the UI just shows an empty queue.
 */

import type {
  BatchMode,
  CreateNoteInput,
  DiaflexNote,
  NoteIntent,
  NoteStatus,
  NotesSnapshot,
} from './notesTypes';

const BASE = '/__diaflex/notes';

async function jsonOrNull<T>(res: Response): Promise<T | null> {
  try {
    const data = (await res.json()) as T & { ok?: boolean };
    if (!res.ok || data?.ok === false) return null;
    return data;
  } catch {
    return null;
  }
}

export async function fetchNotes(): Promise<NotesSnapshot | null> {
  try {
    const res = await fetch(BASE);
    const data = await jsonOrNull<NotesSnapshot>(res);
    if (!data || !Array.isArray(data.notes)) return null;
    return { notes: data.notes, listeners: Array.isArray(data.listeners) ? data.listeners : [] };
  } catch {
    return null;
  }
}

export async function createNote(input: CreateNoteInput): Promise<DiaflexNote | null> {
  try {
    const res = await fetch(BASE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await jsonOrNull<{ note: DiaflexNote }>(res);
    return data?.note ?? null;
  } catch {
    return null;
  }
}

export async function updateNote(
  id: string,
  patch: Partial<{ question: string; intent: NoteIntent; status: NoteStatus }>
): Promise<DiaflexNote | null> {
  try {
    const res = await fetch(`${BASE}/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await jsonOrNull<{ note: DiaflexNote }>(res);
    return data?.note ?? null;
  } catch {
    return null;
  }
}

export async function deleteNote(id: string): Promise<boolean> {
  try {
    const res = await fetch(`${BASE}/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return Boolean(await jsonOrNull(res));
  } catch {
    return false;
  }
}

export async function sendNotes(noteIds: string[], mode: BatchMode, targetSessionId?: string): Promise<string | null> {
  try {
    const res = await fetch(`${BASE}/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ noteIds, mode, targetSessionId }),
    });
    const data = await jsonOrNull<{ batchId: string }>(res);
    return data?.batchId ?? null;
  } catch {
    return null;
  }
}

export function noteImageUrl(note: DiaflexNote, part?: number): string | null {
  if (!note.capture.image) return null;
  return `${BASE}/${encodeURIComponent(note.id)}/image?v=${note.createdAt}${part ? `&part=${part}` : ''}`;
}

/** Fired by the bridge SSE listener whenever any note file changes on disk */
export const NOTES_UPDATED_EVENT = 'diaflex:notes-updated';

/** Lets any component ask the app to open the capture flow or the notes panel */
export const OPEN_CAPTURE_EVENT = 'diaflex:open-capture';
/** Opens the Ask box with nothing selected */
export const OPEN_ASK_EVENT = 'diaflex:open-ask';
export const TOGGLE_NOTES_PANEL_EVENT = 'diaflex:toggle-notes-panel';
