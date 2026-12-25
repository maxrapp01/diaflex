import { inlineSketches } from '../utils/inlineSketches';
import JSZip from 'jszip';
import { COLOR_MAP, EDGE_MAP, SHAPE_MAP, legacySubgraphRole, normalizeColor } from '../grammar/visualGrammar';
import type {
  ColorKey,
  EdgeKind,
  LeafBlock,
  NodeShape,
  PageBlock,
  PageItem,
  SketchData,
} from '../types/model';
import { asColumnChildren, flattenLeafBlocks, mapLeafBlocks, normalizeColumnRatios } from '../utils/pageBlocks';
import { resolvePageRef, wikiLinkRegex } from '../utils/pageLinks';
import { parseMermaidToDiagram } from './parser';
import { serializeDiagramToMermaid, type DiagramLayoutMeta } from './serializer';
import { hydrateSketchInput, serializeSketchCompactJson } from '../utils/sketchCodec';
import { extractReferencedFileIds, renderSketchToPngDataUrl, renderSketchToSvgString } from '../utils/sketchExport';
import { renderDiagramToPngDataUrl } from '../utils/diagramExport';
import { readScene } from '../scene/scene';
import { newSketchTabId, isCanvas, listCanvasTabs } from '../utils/sketchTabs';

export interface MarkdownExportOptions {
  /** Emit AI- & human-readable %% @pos / %% @sg / %% @drill directives inside Mermaid blocks */
  includeLayoutComments: boolean;
  /** Emit Mermaid classDef & style directives */
  includeStyles: boolean;
  /** Workspace default colour key, written into each diagram as @legend lines */
  colorKey?: ColorKey;
  /** Reading copies can supply paths or inline images for sketches and 3D scenes. */
  sketchAssetPaths?: Record<string, string>;
}

/**
 * Replaces Diaflex inline visual lookup tokens ([[shape:rect]], [[arrow:dashed]],
 * [[color:blue]], [[subgraph:red-dashed]]) with clean plain Markdown for external renderers.
 */
function expandVisualTokensForMarkdown(md: string): string {
  return md
    .replace(/\[\[shape:([a-z-]+)\]\]/g, (_m, id: string) => {
      const s = SHAPE_MAP[id as NodeShape];
      return s ? `\`${s.mermaidOpen}…${s.mermaidClose}\`` : id;
    })
    .replace(/\[\[arrow:([a-z-]+)\]\]/g, (_m, id: string) => {
      const e = EDGE_MAP[id as EdgeKind];
      return e ? `\`${e.mermaidToken}\`` : id;
    })
    .replace(/\[\[color:([a-z-]+)\]\]/g, (_m, id: string) => {
      const color = normalizeColor(id);
      return color ? `${color} (\`${COLOR_MAP[color].mermaidStroke}\`)` : id;
    })
    .replace(/\[\[subgraph:([a-z-]+)\]\]/g, (_m, id: string) => {
      const legacy = legacySubgraphRole(id);
      const dashed = legacy?.dashed ?? id.endsWith('-dashed');
      const color = legacy?.color ?? normalizeColor(id.replace(/-dashed$/, ''));
      return color ? `${color}${dashed ? ' dashed' : ''} (\`${COLOR_MAP[color].mermaidStroke}\`)` : id;
    });
}

export function slugifyFilename(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'untitled'
  );
}

function exportLeafBlockToMarkdown(
  block: LeafBlock,
  options: MarkdownExportOptions
): string | null {
  if (block.type === 'markdown') {
    const trimmed = expandVisualTokensForMarkdown(block.content.trim());
    return trimmed || null;
  }
  const parts: string[] = [];
  for (const [i, tab] of listCanvasTabs(block).entries()) {
    const kind = 'scene' in tab ? 'scene' : 'diagram' in tab ? 'diagram' : 'sketch';
    const title = i ? tab.title.trim() || 'Tab' : block.title.trim();
    const asset = options.sketchAssetPaths?.[i ? tab.id : block.id];
    if (asset) {
      parts.push(`![${title || 'Sketch'}](${asset})`);
      continue;
    }
    if (title) parts.push(`<!-- ${kind}${i ? '-tab' : ''}: ${title} -->`);
    if (!i && block.mainTabTitle?.trim()) parts.push(`<!-- ${kind}-main-tab: ${block.mainTabTitle.trim()} -->`);
    if ('scene' in tab) {
      parts.push('```scene\n' + JSON.stringify(tab.scene, null, 2) + '\n```');
    } else if ('diagram' in tab) {
      const mmd = serializeDiagramToMermaid(tab.diagram, {
        includeStyles: options.includeStyles,
        includePositions: options.includeLayoutComments,
        colorKey: options.colorKey,
      });
      parts.push('```mermaid\n' + mmd + '\n```');
    } else {
      parts.push('```excalidraw\n' + serializeSketchCompactJson(tab.sketch) + '\n```');
    }
  }
  return parts.join('\n');
}

/**
 * Exports a single PageItem to standard GitHub/Obsidian-compatible Markdown.
 * Supports unlimited interleaved text, diagram, sketch, and multi-column blocks.
 */
export function exportPageToMarkdown(
  page: PageItem,
  allPages: Record<string, PageItem>,
  options: MarkdownExportOptions
): string {
  const sections: string[] = [`# ${page.title}`];

  function renderBlocks(blocks: PageBlock[]): string {
    return blocks.map((block) => {
      if (block.type === 'toggle') {
        const title = block.title.replace(/[\r\n]+/g, ' ').replace(/&/g, '&amp;').replace(/-->/g, '--&gt;');
        return `<!-- toggle: ${title} -->\n${renderBlocks(block.blocks)}\n<!-- /toggle -->`;
      }
      if (block.type === 'columns') {
        const ratios = normalizeColumnRatios(block.columns.length, block.ratios)
          .map((r) => Math.round(r * 100))
          .join(',');
        const columns = block.columns.map(renderBlocks).join('\n\n<!-- col -->\n\n');
        return `<!-- columns: ${ratios} -->\n${columns}\n<!-- /columns -->`;
      }
      return exportLeafBlockToMarkdown(block, options);
    }).filter(Boolean).join('\n\n');
  }
  const body = renderBlocks(page.blocks);
  if (body) sections.push(body);

  // Append child directory links if any
  const children = Object.values(allPages)
    .filter((p) => p.parentId === page.id)
    .sort((a, b) => a.order - b.order);

  if (children.length > 0) {
    const childLines = ['## Subpages', ''];
    for (const child of children) {
      const hasGrandchildren = Object.values(allPages).some((p) => p.parentId === child.id);
      const slug = slugifyFilename(child.title);
      const href = hasGrandchildren ? `./${slug}/index.md` : `./${slug}.md`;
      childLines.push(`- [${child.title}](${href})`);
    }
    sections.push(childLines.join('\n'));
  }

  return sections.join('\n\n') + '\n';
}

// The single-page bundle has no sibling files to link to. Keep readable labels
// and leave literal wiki syntax in code examples alone.
function portableText(markdown: string, pages: Record<string, PageItem>, pageId: string): string {
  return markdown.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g).map((part, i) => {
    if (i % 2) return part;
    return expandVisualTokensForMarkdown(part).replace(wikiLinkRegex(), (_, ref: string, label?: string) =>
      label?.trim() || resolvePageRef(pages, ref, pageId)?.title || ref.trim()
    );
  }).join('').trim();
}

// A standalone download has no assets folder. Keep source Markdown for clipboard and CLI.
export async function pageDownload(page: PageItem, pages: Record<string, PageItem>, options: MarkdownExportOptions) {
  const sketchAssetPaths: Record<string, string> = {};
  for (const block of flattenLeafBlocks(page.blocks)) {
    if (!isCanvas(block)) continue;
    for (const [i, tab] of listCanvasTabs(block).entries()) {
      if (!('scene' in tab)) continue;
      const { renderScene } = await import('../scene/geometry');
      sketchAssetPaths[i ? tab.id : block.id] = renderScene(tab.scene, 'light', pages).dataURL;
    }
  }
  return exportPageToMarkdown(page, pages, { ...options, sketchAssetPaths });
}

// The portable copy can use a browser's own disclosure control without Diaflex.
function* portableBlocks(blocks: PageBlock[]): Generator<LeafBlock | string> {
  for (const b of blocks) {
    if (b.type === 'toggle') {
      const title = b.title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      yield `<details><summary>${title}</summary>`;
      yield* portableBlocks(b.blocks);
      yield '</details>';
    } else if (b.type === 'columns') {
      for (const col of b.columns) yield* portableBlocks(col);
    } else yield b;
  }
}

/** Reading copy for ordinary Markdown viewers. The editable exports stay separate. */
export async function exportPortablePage(
  page: PageItem,
  pages: Record<string, PageItem>,
  options: Pick<MarkdownExportOptions, 'includeStyles' | 'colorKey'>
): Promise<Blob> {
  const zip = new JSZip();
  const sections = [`# ${page.title}`];
  let assetNumber = 0;
  for (const block of portableBlocks(page.blocks)) {
    if (typeof block === 'string') {
      sections.push(block);
      continue;
    }
    if (block.type === 'markdown') {
      let content = block.content;
      for (const { json, start, end } of inlineSketches(content).reverse()) {
        const { sketch } = await hydrateSketchInput(json);
        const image = await renderSketchToPngDataUrl(sketch);
        if (!image) continue;
        const path = `assets/${++assetNumber}-inline.png`;
        zip.file(path, image.dataURL.split(',')[1], { base64: true });
        content = content.slice(0, start) + `![Sketch](./${path})` + content.slice(end);
      }
      const text = portableText(content, pages, page.id);
      if (text) sections.push(text);
      continue;
    }
    for (const tab of listCanvasTabs(block)) {
      const title = (tab.title.trim() || block.title.trim() || 'Figure').replace(/[\r\n]+/g, ' ');
      const label = title.replace(/([\\[\]*_])/g, '\\$1');
      if ('diagram' in tab && !tab.diagram.overlays?.length) {
        if (!tab.diagram.nodes.length && !tab.diagram.subgraphs.length) continue;
        const source = serializeDiagramToMermaid(tab.diagram, options)
          .replace(/^\s*%%\s*@.*$/gm, '').trim();
        sections.push(`**${label}**\n\n\`\`\`mermaid\n${source}\n\`\`\``);
        continue;
      }

      // Preserve the drawing's placement when another viewer would reflow the graph.
      const image = 'scene' in tab
        ? (await import('../scene/geometry')).renderScene(tab.scene, 'light', pages)
        : 'sketch' in tab
        ? await renderSketchToPngDataUrl(tab.sketch, 'light')
        : await renderDiagramToPngDataUrl(tab.diagram, 'light', options.colorKey, pages);
      if (!image) continue;
      if (!image.dataURL.startsWith('data:image/png;base64,')) {
        throw new Error(`Could not render "${title}" as a PNG.`);
      }
      const path = `assets/${++assetNumber}-${slugifyFilename(title).slice(0, 60)}.png`;
      zip.file(path, image.dataURL.split(',')[1], { base64: true });
      sections.push(`**${label}**\n\n![${label}](./${path})`);
    }
  }
  zip.file(`${slugifyFilename(page.title)}.md`, sections.join('\n\n') + '\n');
  return zip.generateAsync({ type: 'blob' });
}

/**
 * Exports the entire Notion-like Page/Dir tree as a nested ZIP archive of .md files.
 * Pages with children become folders containing `index.md` + their children.
 * Leaf pages become `<slug>.md`.
 */
export async function exportWorkspaceToZip(
  pages: Record<string, PageItem>,
  options: MarkdownExportOptions
): Promise<Blob> {
  const zip = new JSZip();

  const addChildren = async (parentId: string | null, folder: JSZip) => {
    const siblings = Object.values(pages)
      .filter((p) => p.parentId === parentId)
      .sort((a, b) => a.order - b.order);

    const usedNames = new Set<string>();
    for (const page of siblings) {
      let base = slugifyFilename(page.title);
      let idx = 2;
      while (usedNames.has(base)) {
        base = `${slugifyFilename(page.title)}-${idx++}`;
      }
      usedNames.add(base);

      const hasChildren = Object.values(pages).some((p) => p.parentId === page.id);
      const targetFolder = hasChildren ? folder.folder(base)! : folder;

      // Render non-empty sketch blocks (top-level and inside columns) to editable .excalidraw.svg files
      const sketchAssetPaths: Record<string, string> = {};
      const usedAssetNames = new Set<string>();
      for (const blk of flattenLeafBlocks(page.blocks)) {
        if (!isCanvas(blk)) continue;
        for (const [i, tab] of listCanvasTabs(blk).entries()) {
          if ('scene' in tab) {
            const rendered = (await import('../scene/geometry')).renderScene(tab.scene, 'light', pages);
            const stem = slugifyFilename((hasChildren ? '' : base + '-') + (tab.title || 'scene'));
            let asset = stem, n = 2;
            while (usedAssetNames.has(asset)) asset = stem + '-' + n++;
            usedAssetNames.add(asset);
            const folder = targetFolder.folder('assets')!;
            folder.file(asset + '.png', rendered.dataURL.split(',')[1], { base64: true });
            folder.file(asset + '.scene.json', JSON.stringify(tab.scene, null, 2));
            sketchAssetPaths[i ? tab.id : blk.id] = './assets/' + asset + '.png';
            continue;
          }
          if (!('sketch' in tab)) continue;
          const rendered = await renderSketchToSvgString(tab.sketch, 'light', {
            embedScene: true,
            padding: 20,
          });
          if (!rendered) continue;
          let assetBase = slugifyFilename(`${hasChildren ? '' : `${base}-`}${tab.title || 'sketch'}`);
          let assetIdx = 2;
          while (usedAssetNames.has(assetBase)) {
            assetBase = `${slugifyFilename(tab.title || 'sketch')}-${assetIdx++}`;
          }
          usedAssetNames.add(assetBase);
          const assetFilename = `${assetBase}.excalidraw.svg`;
          targetFolder.folder('assets')!.file(assetFilename, rendered.svg);
          sketchAssetPaths[i ? tab.id : blk.id] = `./assets/${assetFilename}`;
        }
      }

      const md = exportPageToMarkdown(page, pages, {
        ...options,
        sketchAssetPaths,
      });

      if (hasChildren) {
        targetFolder.file('index.md', md);
        await addChildren(page.id, targetFolder);
      } else {
        folder.file(`${base}.md`, md);
      }
    }
  };

  await addChildren(null, zip);
  return zip.generateAsync({ type: 'blob' });
}

const DIAGRAM_HEADER = /^\s*(?:%%[^\n]*\n\s*)*(?:(?:flowchart|graph)\s+(?:TD|TB|LR|BT|RL)|sequenceDiagram)\b/i;

const blockId = () => `blk-${crypto.randomUUID().slice(0, 8)}`;

/**
 * Splits Markdown into text blocks, live diagram blocks, and live sketch blocks:
 * - ```mermaid fences holding a flowchart or sequence become DiagramBlocks (optionally titled by `<!-- diagram: Title -->`).
 * - ```excalidraw fences holding valid JSON become SketchBlocks (optionally titled by `<!-- sketch: Title -->`).
 * Other fences stay in the text as code.
 */
function splitLeafMarkdownBlocks(body: string): LeafBlock[] {
  const blocks: LeafBlock[] = [];
  // Optional <!-- diagram|sketch: Title --> before (or <!-- sketch-tab: Title --> for a follow-up tab of the
  // previous sketch), optional <!-- sketch-main-tab: Title -->, optional legacy <!-- diaflex:layout {...} --> after
  // Match literal code fences as well. A longer outer fence can show a complete
  // toggle example, including a Mermaid or Excalidraw fence, as editable text.
  const fenceRegex =
    /(?:<!--\s*(diagram|sketch|sketch-tab|diagram-tab|scene|scene-tab):\s*([^\n]+?)\s*-->\s*\r?\n)?(?:<!--\s*(?:diagram|sketch|scene)-main-tab:\s*([^\n]+?)\s*-->\s*\r?\n)?^[ \t]*```(mermaid|excalidraw|sketch|scene)[^\S\n]*\r?\n([\s\S]*?)```(?:\s*\r?\n<!--\s*diaflex:layout\s+(\{[\s\S]*?\})\s*-->)?|^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\7[ \t]*\r?$|(?![\s\S]))/gm;

  let textStart = 0;
  let diagramCount = 0;
  let sketchCount = 0;
  let match: RegExpExecArray | null;
  const pushText = (text: string) => {
    const content = text.trim();
    if (content) blocks.push({ id: blockId(), type: 'markdown', content });
  };

  while ((match = fenceRegex.exec(body)) !== null) {
    if (match[7]) continue;
    const commentKind = match[1]?.toLowerCase();
    const commentTitle = match[2]?.trim();
    const mainTabTitle = match[3]?.trim();
    const lang = match[4].toLowerCase();
    const fenceBody = match[5];

    if (lang === 'scene') {
      let scene;
      try { scene = readScene(JSON.parse(fenceBody)); }
      catch { continue; } // Leave malformed source intact for editing.
      const between = body.slice(textStart, match.index);
      const prev = blocks.at(-1);
      const title = commentTitle || '3D scene';
      if (commentKind === 'scene-tab' && isCanvas(prev) && !between.trim()) {
        prev.tabs = [...(prev.tabs ?? []), { id: newSketchTabId(), title, scene }];
      } else {
        pushText(between);
        blocks.push({ id: blockId(), type: 'scene', title, mainTabTitle, scene });
      }
      textStart = fenceRegex.lastIndex;
    } else if (lang === 'mermaid') {
      if (!DIAGRAM_HEADER.test(fenceBody)) continue;

      const between = body.slice(textStart, match.index);
      const prev = blocks[blocks.length - 1];
      const isTab = commentKind === 'diagram-tab' && isCanvas(prev) && !between.trim();
      let meta: DiagramLayoutMeta | undefined;
      if (match[6]) {
        try {
          meta = JSON.parse(match[6]) as DiagramLayoutMeta;
        } catch {
          meta = undefined;
        }
      }
      const { diagram, warnings } = parseMermaidToDiagram(fenceBody, undefined, meta);
      if (diagram.sequence && warnings.length) continue; // Keep unsupported Mermaid intact as text.
      if (!isTab) {
        pushText(between);
        diagramCount++;
      }
      if (isTab && isCanvas(prev)) {
        const title = commentTitle || `Tab ${(prev.tabs?.length ?? 0) + 2}`;
        prev.tabs = [...(prev.tabs ?? []), { id: newSketchTabId(), title, diagram }];
      } else {
        blocks.push({
          id: blockId(),
          type: 'diagram',
          title: commentTitle || `Diagram ${diagramCount}`,
          ...(mainTabTitle ? { mainTabTitle } : {}),
          diagram,
        });
      }
      textStart = fenceRegex.lastIndex;
    } else if (lang === 'excalidraw' || lang === 'sketch') {
      try {
        const parsed = JSON.parse(fenceBody) as
          | Record<string, unknown>[]
          | {
              elements?: Record<string, unknown>[];
              appState?: { viewBackgroundColor?: string; gridSize?: number | null; gridStep?: number };
              fileIds?: string[];
            };
        const rawElements = Array.isArray(parsed)
          ? parsed
          : parsed && Array.isArray(parsed.elements)
          ? parsed.elements
          : null;
        if (!rawElements) continue;

        const between = body.slice(textStart, match.index);
        const prev = blocks[blocks.length - 1];
        const isTab = commentKind === 'sketch-tab' && isCanvas(prev) && !between.trim();
        if (!isTab) {
          pushText(between);
          sketchCount++;
        }
        const elements = rawElements.filter((el) => el && typeof el === 'object' && !el.isDeleted);
        const referenced = extractReferencedFileIds(elements);
        const appState = !Array.isArray(parsed) && parsed.appState
          ? {
              viewBackgroundColor: parsed.appState.viewBackgroundColor,
              gridSize: parsed.appState.gridSize,
              gridStep: parsed.appState.gridStep,
            }
          : undefined;
        const fileIds =
          referenced.length > 0
            ? referenced
            : !Array.isArray(parsed) && parsed.fileIds?.length
            ? parsed.fileIds
            : undefined;
        const sketch = {
          elements,
          ...(appState ? { appState } : {}),
          ...(fileIds && fileIds.length > 0 ? { fileIds } : {}),
        };
        if (isTab && isCanvas(prev)) {
          prev.tabs = [
            ...(prev.tabs ?? []),
            { id: newSketchTabId(), title: commentTitle || `Tab ${(prev.tabs?.length ?? 0) + 2}`, sketch },
          ];
        } else {
          blocks.push({
            id: blockId(),
            type: 'sketch',
            title: commentTitle || `Sketch ${sketchCount}`,
            ...(mainTabTitle ? { mainTabTitle } : {}),
            sketch,
          });
        }
        textStart = fenceRegex.lastIndex;
      } catch {
        continue;
      }
    }
  }
  pushText(body.slice(textStart));
  return blocks;
}

/**
 * Match nested toggle and column delimiters before parsing the leaf blocks.
 * A parent consumes a child only on its matching close, so an unfinished
 * container stays editable Markdown instead of swallowing the rest of a page.
 */
/** What an agent's Markdown loses on the way in: Mermaid lines a flowchart cannot show. */
export function mermaidWarnings(body: string): string[] {
  return [...body.matchAll(/^(`{3,}|~{3,})mermaid[^\n]*\n([\s\S]*?)^\1/gm)].flatMap(([, , source], i, all) =>
    DIAGRAM_HEADER.test(source) ? parseMermaidToDiagram(source).warnings
      .map(warning => (all.length > 1 ? `Diagram ${i + 1}, ` : 'Diagram, ') + warning) : []);
}

export function splitMarkdownIntoBlocks(body: string): PageBlock[] {
  type Frame = {
    type: 'page' | 'columns' | 'toggle';
    label: string;
    open: number;
    start: number;
    blocks: PageBlock[];
    columns: PageBlock[][];
  };
  const root: Frame = { type: 'page', label: '', open: 0, start: 0, blocks: [], columns: [] };
  const stack = [root];
  const appendText = (frame: Frame, end: number) => {
    frame.blocks.push(...splitLeafMarkdownBlocks(body.slice(frame.start, end)));
  };
  // Skip code examples, including longer backtick fences and tilde fences.
  const markers = /^[ \t]*(`{3,}|~{3,})(.*)$|`+[^`\n]+`+|<!--[ \t]*(toggle|columns|col|\/toggle|\/columns)[ \t]*(?::([^\r\n]*?))?-->/gm;
  let fence = '';
  for (const match of body.matchAll(markers)) {
    const [, delimiter, info, kind, label = ''] = match;
    if (delimiter) {
      if (!fence) fence = delimiter;
      else if (delimiter.startsWith(fence) && !info.trim()) fence = '';
      continue;
    }
    if (fence || !kind) continue;
    const current = stack.at(-1)!;
    const end = match.index + match[0].length;
    if (kind === 'toggle' || kind === 'columns') {
      if (kind === 'columns' && /[^0-9.,\s]/.test(label)) continue;
      stack.push({ type: kind, label: label.trim(), open: match.index, start: end, blocks: [], columns: [] });
    } else if (kind === 'col' && current.type === 'columns' && !label) {
      appendText(current, match.index);
      current.columns.push(current.blocks);
      current.blocks = [];
      current.start = end;
    } else if (kind === '/' + current.type && !label) {
      stack.pop();
      const parent = stack.at(-1)!;
      appendText(parent, current.open);
      appendText(current, match.index);
      if (current.type === 'toggle') {
        const title = current.label.replace(/--&gt;/g, '-->').replace(/&amp;/g, '&') || 'Details';
        parent.blocks.push({ id: blockId(), type: 'toggle', title, blocks: current.blocks });
      } else {
        const columns = [...current.columns, current.blocks].map(asColumnChildren);
        if (columns.length === 1) parent.blocks.push(...columns[0]);
        else if (columns.length > 3) {
          // Unsupported column count. Keep all of the source, including extra columns.
          parent.blocks.push({ id: blockId(), type: 'markdown', content: body.slice(current.open, end) });
        } else {
          const ratios = current.label.split(',').map(Number).filter(n => Number.isFinite(n) && n > 0);
          parent.blocks.push({ id: blockId(), type: 'columns', columns, ratios: normalizeColumnRatios(columns.length, ratios) });
        }
      }
      parent.start = end;
    }
  }
  appendText(root, body.length);
  return root.blocks;
}

/**
 * Hydrates any compact/skeleton SketchBlocks produced by `splitMarkdownIntoBlocks` into full
 * Excalidraw elements (converting `label`, `start`/`end` bindings, etc.), including inside toggles and columns.
 */
export async function hydrateParsedSketchBlocks(blocks: PageBlock[]): Promise<PageBlock[]> {
  const hydrateLeaf = async (b: LeafBlock): Promise<LeafBlock> => {
    if (!isCanvas(b)) return b;
    const hydrate = async (data: SketchData): Promise<SketchData> => {
      if (data.elements.length === 0) return data;
      try {
        return (await hydrateSketchInput(data)).sketch;
      } catch {
        return data;
      }
    };
    const main = b.type === 'sketch' ? { ...b, sketch: await hydrate(b.sketch) } : b;
    const tabs = b.tabs
      ? await Promise.all(b.tabs.map(async (t) => 'sketch' in t ? { ...t, sketch: await hydrate(t.sketch) } : t))
      : undefined;
    return tabs ? { ...main, tabs } : main;
  };

  const sketches = flattenLeafBlocks(blocks).filter(
    (b) => isCanvas(b) && listCanvasTabs(b).some((t) => 'sketch' in t && t.sketch.elements.length > 0)
  );
  if (!sketches.length) return blocks;
  const hydrated = await Promise.all(sketches.map(hydrateLeaf));
  const byId = new Map(hydrated.map(b => [b.id, b]));
  return mapLeafBlocks(blocks, b => byId.get(b.id) ?? b);
}

/**
 * Imports a .md or .mmd file into structured Diaflex PageBlocks: a leading `# Title` names
 * the page, flowchart or sequence fences become diagrams, everything else stays text.
 */
export function importMarkdownToBlocks(
  rawText: string,
  fallbackTitle: string
): { title: string; blocks: PageBlock[] } {
  const trimmed = rawText.trim();

  // A raw .mmd file: Mermaid without Markdown around it
  if (DIAGRAM_HEADER.test(trimmed)) {
    const { diagram, warnings } = parseMermaidToDiagram(trimmed);
    if (diagram.sequence && warnings.length) {
      return { title: fallbackTitle, blocks: [{ id: blockId(), type: 'markdown', content: rawText }] };
    }
    return { title: fallbackTitle, blocks: [{ id: blockId(), type: 'diagram', title: fallbackTitle, diagram }] };
  }

  let title = fallbackTitle;
  let body = rawText;
  const h1Match = body.match(/^\s*#\s+(.+)\r?\n+/);
  if (h1Match) {
    title = h1Match[1].trim();
    body = body.slice(h1Match[0].length);
  }
  // The "## Subpages" list an export appends is navigation, not content
  body = body.replace(/\n## Subpages\n\n(?:- \[[^\]]*\]\([^)]*\)\n?)+\s*$/, '\n');

  const blocks = splitMarkdownIntoBlocks(body);
  if (blocks.length === 0) blocks.push({ id: blockId(), type: 'markdown', content: '' });
  return { title, blocks };
}
