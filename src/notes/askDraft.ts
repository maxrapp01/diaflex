import type { CaptureDraft } from '../components/AskPopup';
import type { NoteIntent } from './notesTypes';

// Keep the original capture separate so typing never re-encodes screenshots.
const captureKey = 'diaflex.ask.capture.v1';
const fieldsKey = 'diaflex.ask.fields.v1';
interface Fields {
  question: string;
  intent: NoteIntent;
  selection?: [number, number];
}

function read<T>(key: string): T | undefined {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

export const readCapture = () => read<CaptureDraft>(captureKey);
export const readFields = () => read<Fields>(fieldsKey);

export function saveFields(fields: Fields) {
  try {
    sessionStorage.setItem(fieldsKey, JSON.stringify(fields));
  } catch {
    // Storage can be disabled. Keep the current editor usable.
  }
}

export function saveCapture({ pending: _, ...draft }: CaptureDraft) {
  const write = (value: CaptureDraft) => {
    try {
      sessionStorage.setItem(captureKey, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  };
  if (write(draft)) return;
  // Drop the optional whole-window context before sacrificing the user's picks.
  const picks = { ...draft, fullImageDataURL: undefined };
  if (!write(picks)) write({ ...picks, parts: draft.parts?.map(({ imageDataURL: _, ...p }) => p) });
}

export function clearAskDraft() {
  try {
    sessionStorage.removeItem(captureKey);
    sessionStorage.removeItem(fieldsKey);
  } catch {
    // Storage can be disabled.
  }
}

const lastKey = 'diaflex.ask.last.v1';
export const readLastChoice = () => read<{ intent: NoteIntent; label: string }>(lastKey);

export function saveLastChoice(intent: NoteIntent, label: string) {
  try {
    sessionStorage.setItem(lastKey, JSON.stringify({ intent, label }));
  } catch {
    // Repeating a choice is optional.
  }
}
