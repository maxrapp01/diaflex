import type { MarkdownBlock, PageBlock, ToggleBlock } from '../types/model';
import { editBlockList, findBlockById, replaceLeafBlock } from './pageBlocks';
import { markdownToHtml } from './markdownRender';

export interface TogglePosition {
  afterBlockId?: string;
  afterText?: string;
  textOffset?: number;
  parentToggleId?: string;
}

const NOT_UNIQUE = 'Cannot locate a unique paragraph. Read the source again and pass a longer quote with --after-text.';

// Use the renderer's own boundaries so a selection never breaks a table, list or code fence.
function splitPoint(content: string, text: string, offset?: number) {
  const needle = text.trim();
  if (!needle) throw new Error('Choose some text in the source block.');
  const lines = content.split('\n');
  const ranges: { endLine: number; visible: string }[] = [];
  markdownToHtml(content, {
    onSection: (endLine, visible) => ranges.push({ endLine, visible }),
  });

  // Highlight offsets disambiguate repeated phrases. A direct CLI quote can also include Markdown.
  const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
  const matches = ranges.filter(r => clean(r.visible).includes(clean(needle)));
  const known = offset != null && offset >= 0 && content.startsWith(needle, offset);
  const exact = known ? offset : content.indexOf(needle);
  let endLine: number | undefined;
  if (known || (matches.length <= 1 && exact >= 0 && exact === content.lastIndexOf(needle))) {
    const lastLine = content.slice(0, exact + needle.length).split('\n').length;
    endLine = ranges.find(r => r.endLine >= lastLine)?.endLine;
  } else if (matches.length === 1) {
    endLine = matches[0].endLine;
  }
  if (!endLine) throw new Error(NOT_UNIQUE);
  return [lines.slice(0, endLine).join('\n'), lines.slice(endLine).join('\n').replace(/^(?:[ \t]*\r?\n)+/, '')];
}

/** An earlier toggle in this block moved the text after it into a `-tail` block. Follow the text there. */
function textBlocks(blocks: PageBlock[], source: MarkdownBlock): MarkdownBlock[] {
  const out = [source];
  editBlockList(blocks, source.id, (siblings, index) => {
    for (let i = index + 1; i < siblings.length; i++) {
      const block = siblings[i];
      if (block.type === 'markdown' && siblings.slice(index + 1, i).some(b => block.id === b.id + '-tail')) out.push(block);
    }
    return siblings;
  });
  return out;
}

function findText(blocks: PageBlock[], source: MarkdownBlock, text: string, offset?: number) {
  const found: { block: MarkdownBlock; parts: string[] }[] = [];
  let failure: unknown;
  for (const block of textBlocks(blocks, source)) {
    // The offset was measured in the original text, so past its end the phrase has moved.
    if (block === source && offset != null && offset >= source.content.length) continue;
    try {
      const parts = splitPoint(block.content, text, block === source ? offset : undefined);
      found.push({ block, parts });
      if (block === source && offset != null) break;
    } catch (error) {
      failure ??= error;
    }
  }
  if (found.length !== 1) throw failure ?? new Error(NOT_UNIQUE);
  return found[0];
}

export function insertToggleIntoBlocks(blocks: PageBlock[], toggle: ToggleBlock, opts: TogglePosition): PageBlock[] {
  const { afterBlockId, afterText, textOffset, parentToggleId } = opts;
  if (afterText != null && !afterBlockId) throw new Error('Use --block together with --after-text.');
  if (parentToggleId) {
    if (afterBlockId) throw new Error('Use either a parent toggle or an anchor block.');
    const parent = findBlockById(blocks, parentToggleId);
    if (parent?.type !== 'toggle') throw new Error('No such parent toggle on this page.');
    return replaceLeafBlock(blocks, parent.id, [{ ...parent, blocks: [...parent.blocks, toggle] }]);
  }
  if (!afterBlockId) return [...blocks, toggle];
  const source = findBlockById(blocks, afterBlockId);
  if (!source) throw new Error('The source block is no longer on this page.');
  if (afterText == null) return replaceLeafBlock(blocks, source.id, [source, toggle]);
  if (source.type !== 'markdown') throw new Error('Choose a Markdown block for --after-text.');
  const { block, parts: [before, after] } = findText(blocks, source, afterText, textOffset);
  if (!after.trim()) return replaceLeafBlock(blocks, block.id, [block, toggle]);
  return replaceLeafBlock(blocks, block.id, [
    { ...block, content: before }, toggle,
    { id: toggle.id + '-tail', type: 'markdown', content: after },
  ]);
}
