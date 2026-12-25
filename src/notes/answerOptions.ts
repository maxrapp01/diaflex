import type { NoteAnchor, NoteIntent, NoteIntentMode } from './notesTypes';

export const formats = { auto: 'Auto', draw: 'Sketch', diagram: 'Diagram', write: 'Write' } as const;

type Variant = NonNullable<NoteIntent['variant']>;
type Option = { variant: Variant; label: string; canRework?: boolean; hint?: string };
export const reworks: Option[] = [
  { variant: 'redraw', label: 'Clearer' },
  { variant: 'reframe', label: 'New angle' },
];

export function answerOptions(anchor: NoteAnchor | null, mode: NoteIntentMode): Option[] {
  const block = !!anchor?.blockId && anchor.blockType !== 'pdf';
  const canvas = block && (anchor.blockType === 'scene' || anchor.blockType === 'diagram' || anchor.blockType === 'sketch');
  const options: Option[] = [];
  if (mode === 'write') {
    if (canvas && !anchor.inColumn) options.push({ variant: 'beside', label: 'Beside' });
    if (block) options.push({ variant: 'below', label: 'Below' });
    if (anchor) options.push({ variant: 'new-page', label: 'New page' });
    options.push({ variant: 'concise', label: 'Short answer' });
  }
  if (block && (mode === 'draw' || mode === 'diagram')) {
    const sourceMode = anchor.blockType === 'diagram' ? 'diagram' : 'draw';
    if (canvas && anchor.blockType !== 'scene' && mode === sourceMode) {
      options.push({ variant: 'extend', label: 'Extend' });
    } else if (canvas && anchor.blockType === 'diagram' && mode === 'draw') {
      options.push({ variant: 'overlay', label: 'On diagram', hint: 'Add an overlay you can hide' });
    }
    // The existing note protocol uses new-tab for a new visual below prose too.
    options.push({ variant: 'new-tab', label: canvas ? 'New tab' : 'Below', canRework: canvas });
    options.push({ variant: 'nest', label: 'Nest' });
  }
  if (block && mode !== 'auto') {
    options.push({ variant: 'toggle', label: 'Toggle', hint: 'Put the answer in a collapsible section below the selection' });
  }
  if (mode === 'diagram') options.push({ variant: 'map', label: 'Mappings', hint: 'Connect the selection to an existing or nested diagram in Mappings' });
  return options;
}

export function placement(variant: NoteIntent['variant']) {
  return reworks.some(item => item.variant === variant) ? 'new-tab' : variant;
}

export function changeFormat(anchor: NoteAnchor | null, intent: NoteIntent, mode: NoteIntentMode): NoteIntent {
  const variant = answerOptions(anchor, mode).some(item => item.variant === placement(intent.variant))
    ? intent.variant : undefined;
  return { mode, variant, depth: intent.depth };
}

/** A saved choice must still mean the same thing on the next capture. */
export function choiceLabel(anchor: NoteAnchor | null, intent: NoteIntent) {
  const { mode, variant } = intent;
  if (!Object.hasOwn(formats, mode)) return;
  if (!variant) return formats[mode];
  const option = answerOptions(anchor, mode).find(item => item.variant === placement(variant));
  if (!option) return;
  const rework = reworks.find(item => item.variant === variant);
  if (rework && !option.canRework) return;
  return [formats[mode], option.label, rework?.label].filter(Boolean).join(' · ');
}
