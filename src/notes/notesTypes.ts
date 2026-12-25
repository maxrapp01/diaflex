/**
 * Capture notes: what the user grabbed (highlighted text or a screen region with marks),
 * what they asked, and how they want AI to answer. Stored one file per note in
 * `.diaflex-data/notes/<id>.json` (+ `<id>.png` for region captures) so the CLI,
 * hooks and every browser tab share the same queue.
 *
 * Keep this file in sync with `scripts/notesStore.mjs` (the plain-Node twin used by the CLI).
 */

/** queued: saved for later. sent: waiting for AI. working: an AI session claimed it. done: answered. */
export type NoteStatus = 'queued' | 'sent' | 'working' | 'done';

/** How the user wants the answer. `auto` lets the AI pick the best form and place. */
export type NoteIntentMode = 'auto' | 'draw' | 'diagram' | 'write';

export type DrawVariant = 'overlay' | 'extend' | 'redraw' | 'reframe' | 'new-tab' | 'nest' | 'toggle' | 'map';
export type WriteVariant = 'beside' | 'below' | 'concise' | 'new-page' | 'toggle' | 'map';

export const DEPTH_LABELS = { deeper: 'Deeper', simpler: 'Simpler' } as const;

export interface NoteIntent {
  /** Relative to what was selected, independent of the answer format. */
  depth?: keyof typeof DEPTH_LABELS;
  mode: NoteIntentMode;
  /** Only for draw / diagram (draw variants) and write. Omitted means "AI decides within this mode". */
  variant?: DrawVariant | WriteVariant;
}

/** Batch instruction when several notes are sent together from the queue. */
export type BatchMode = 'each' | 'overview' | 'concise';

export interface NoteBlockHit {
  pageId: string;
  blockId: string;
  blockType: string;
  title?: string;
  /** Visible canvas tab, recorded when the question was asked without a selection. */
  tabId?: string;
  /** Rendered Markdown that was on screen, when asked without a selection. */
  text?: string;
  /** Fraction (0..1) of the captured region this block covers. */
  coverage: number;
}

export interface NoteAnchor {
  liveScene?: ReturnType<typeof import('../scene/liveView').liveSceneView>;
  paneId?: string;
  pageId: string;
  pageTitle: string;
  /** Primary block the capture is about (largest overlap or the one holding the selected text). */
  blockId?: string;
  blockType?: string;
  blockTitle?: string;
  inColumn?: boolean;
  /** Source offset for a highlighted phrase, when its occurrence can be matched. */
  textOffset?: number;
  /** Visible canvas tab. These field names also support notes saved before mixed tabs. */
  sketchTabId?: string;
  sketchTabTitle?: string;
  /** PDF page number when captured inside a PDF pane. */
  pdfPage?: number;
  /** Diagram node ids or sketch element ids the user had selected in the primary block. */
  selectedIds?: string[];
  /** Every block the region touched (largest first), across panes. */
  hits?: NoteBlockHit[];
}

export interface NoteCapture {
  /** `page`: a question typed with nothing selected. The anchor says what was on screen. */
  kind: 'text' | 'region' | 'page';
  /** Highlighted text (text captures), or text found inside the region if cheap to get. */
  text?: string;
  /** Region in CSS pixels of the window at capture time. */
  rect?: { x: number; y: number; width: number; height: number };
  viewport?: { width: number; height: number };
  /** True when the user drew pen/arrow/box marks (burned into the PNG). */
  marked?: boolean;
  /** Image file name inside `.diaflex-data/notes/` (region captures; part 1 when there are parts). */
  image?: string;
  /** Id of the clicked element (list item id is not stable, so markdown picks have none). */
  pickedId?: string;
  /** Two or more picks captured together, numbered 1..N in the order they were picked. */
  parts?: NoteCapturePart[];
  /** Downscaled JPEG of the whole window with the picks outlined and numbered. */
  fullImage?: string;
}

export interface NoteCapturePart {
  n: number;
  rect?: { x: number; y: number; width: number; height: number };
  text?: string;
  /** Diagram node/edge id or sketch element id when an element was clicked. */
  pickedId?: string;
  /** Short human label of what was picked (e.g. "list item", "node"). */
  label?: string;
  anchor?: NoteAnchor | null;
  image?: string;
}

/** One pick as the browser sends it when creating a note. */
export interface CreateNotePart {
  n: number;
  rect: { x: number; y: number; width: number; height: number };
  text?: string;
  pickedId?: string;
  label?: string;
  anchor?: NoteAnchor | null;
  imageDataURL?: string;
}

export interface NoteRequest {
  targetSessionId?: string;
  targetName?: string;
  batchId: string;
  mode: BatchMode;
  sentAt: number;
  /** All notes in this batch, in queue order. */
  noteIds: string[];
}

export interface NoteAnswer {
  pageId?: string;
  pageTitle?: string;
  blockId?: string;
  sketchTabId?: string;
  summary?: string;
  answeredAt: number;
}

export interface DiaflexNote {
  id: string;
  createdAt: number;
  updatedAt: number;
  status: NoteStatus;
  /** The user's own words, verbatim. May be empty (a pure "explain this"). */
  question: string;
  intent: NoteIntent;
  capture: NoteCapture;
  anchor: NoteAnchor | null;
  request?: NoteRequest;
  claimedBy?: string;
  answer?: NoteAnswer;
}

export interface NoteListener {
  name?: string;
  sessionId: string;
  pid: number;
  alive: boolean;
  startedAt: number;
}

export interface NotesSnapshot {
  notes: DiaflexNote[];
  listeners: NoteListener[];
}

export interface CreateNoteInput {
  targetSessionId?: string;
  question: string;
  intent: NoteIntent;
  capture: Omit<NoteCapture, 'image' | 'parts' | 'fullImage'>;
  anchor: NoteAnchor | null;
  /** PNG data URL of the cropped region with marks burned in. */
  imageDataURL?: string;
  /** Two or more picks; each gets its own image file. */
  parts?: CreateNotePart[];
  /** JPEG data URL of the whole window with picks outlined. */
  fullImageDataURL?: string;
  /** 'queued' to save for later, 'sent' to send to AI right away. */
  status: 'queued' | 'sent';
}

export const DRAW_VARIANT_LABELS: Record<DrawVariant, string> = {
  overlay: 'On diagram',
  extend: 'Extend it',
  redraw: 'Redraw clearer',
  reframe: 'Different angle',
  'new-tab': 'New tab',
  nest: 'Nest',
  toggle: 'Toggle',
  map: 'Mappings',
};

export const WRITE_VARIANT_LABELS: Record<WriteVariant, string> = {
  beside: 'Beside picture',
  below: 'Section below',
  concise: 'Short answer',
  'new-page': 'New page',
  toggle: 'Toggle',
  map: 'Mappings',
};

export const BATCH_MODE_LABELS: Record<BatchMode, string> = {
  each: 'Answer each in place',
  overview: 'One overview page',
  concise: 'Concise answers first',
};
