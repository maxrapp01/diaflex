/**
 * Tiny shared store for the notes queue so the toolbar badge, the Ask popup and the
 * notes panel all read one snapshot. Refreshes on the bridge's `notes-updated` SSE event.
 */

import { useSyncExternalStore } from 'react';
import { fetchNotes, NOTES_UPDATED_EVENT } from './notesApi';
import type { NotesSnapshot } from './notesTypes';

let snapshot: NotesSnapshot = { notes: [], listeners: [] };
const subscribers = new Set<() => void>();
let inflight: Promise<void> | null = null;
let queued = false;

function emit() {
  for (const fn of subscribers) fn();
}

export function refreshNotes(): Promise<void> {
  if (inflight) {
    queued = true;
    return inflight;
  }
  inflight = (async () => {
    const next = await fetchNotes();
    if (next) {
      snapshot = next;
      emit();
    }
  })().finally(() => {
    inflight = null;
    if (queued) {
      queued = false;
      void refreshNotes();
    }
  });
  return inflight;
}

let started = false;
function ensureStarted() {
  if (started || !import.meta.env.DEV || typeof window === 'undefined') return;
  started = true;
  window.addEventListener(NOTES_UPDATED_EVENT, () => void refreshNotes());
  // Listener liveness is computed server-side on read; refresh it when the tab regains focus
  window.addEventListener('focus', () => void refreshNotes());
  void refreshNotes();
}

function subscribe(fn: () => void) {
  ensureStarted();
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}

export function useNotesSnapshot(): NotesSnapshot {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}

export function isAnyListenerAlive(s: NotesSnapshot): boolean {
  return s.listeners.some((l) => l.alive);
}

export function openNoteCount(s: NotesSnapshot): number {
  return s.notes.filter((n) => n.status !== 'done').length;
}
