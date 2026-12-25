import hljs from 'highlight.js/lib/common';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import { isTableStart, splitTableRow } from './markdownTable';
import { wikiLinkRegex } from './pageLinks';

hljs.registerLanguage('dockerfile', dockerfile);

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function unescapeHtml(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

export interface MarkdownRenderOptions {
  /** Source boundary and plain text for placing answers after a captured paragraph. */
  onSection?: (endLine: number, text: string) => void;
  shelvedTitle?: (ref: string) => string | undefined;
  /** Resolves a `[[Page Title]]` link target; undefined means "no such page yet" */
  resolvePage?: (ref: string) => { id: string; title: string } | undefined;
}

function renderInline(raw: string, options: MarkdownRenderOptions): string {
  let s = escapeHtml(raw);
  // Finished HTML fragments are parked in slots so later passes cannot format inside them
  const slots: string[] = [];
  const park = (html: string) => {
    slots.push(html);
    return `\u0000${slots.length - 1}\u0000`;
  };

  // Inline code first so we don't format inside backticks
  s = s.replace(/!`sketch (\[[^`\n]*\])`|`([^`]+)`/g, (_m, drawing, code) =>
    park(drawing ? '<span class="inline-slot"></span>' : `<code>${code}</code>`));

  // Visual grammar lookup tokens: [[shape:rect]], [[arrow:dashed]], [[color:blue]], [[subgraph:red-dashed]]
  s = s.replace(/\[\[(shape|arrow|color|subgraph):([a-z-]+)\]\]/g, (_m, kind, id) =>
    park(`<span class="vtok-slot vtok-${kind}-${id}"></span>`)
  );

  // Page links: [[Page Title]] or [[Page Title|shown text]]
  s = s.replace(wikiLinkRegex(), (_m, refHtml: string, labelHtml?: string) => {
    const ref = unescapeHtml(refHtml).trim();
    const page = options.resolvePage?.(ref);
    if (page) {
      return park(
        `<a class="md-page-link" href="#page:${encodeURIComponent(page.id)}">${labelHtml?.trim() || escapeHtml(page.title)}</a>`
      );
    }
    const hidden = options.shelvedTitle?.(ref);
    if (hidden) return park(`<span class="md-shelved">${labelHtml?.trim() || escapeHtml(hidden)}</span>`);
    return park(
      `<a class="md-page-link is-missing" href="#new:${encodeURIComponent(ref)}">${labelHtml?.trim() || refHtml.trim()}</a>`
    );
  });

  // Links [label](url)
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|#[^\s)]+|\.\/[^\s)]+)\)/g, (_m, label, url) => {
    const external = url.startsWith('http');
    return `<a href="${park(url)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${label}</a>`;
  });

  // Bold, italic, strikethrough
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  // `\|` is how a literal pipe is written inside a table cell
  s = s.replace(/\\\|/g, '|');

  // Restore parked fragments (a link's href slot sits inside its own markup, hence the loop)
  for (let pass = 0; pass < 2; pass++) {
    s = s.replace(/\u0000(\d+)\u0000/g, (_m, idx) => slots[Number(idx)] ?? '');
  }
  return s;
}

interface ListLine {
  indent: number;
  ordered: boolean;
  text: string;
}

const LIST_LINE = /^(\s*)([-*+]|\d+\.)\s+(.*)$/;

function parseListLine(line: string): ListLine | null {
  const m = line.match(LIST_LINE);
  if (!m) return null;
  return {
    indent: m[1].replace(/\t/g, '    ').length,
    ordered: /\d/.test(m[2]),
    text: m[3],
  };
}

function renderListItem(item: ListLine, options: MarkdownRenderOptions): { cls: string; html: string } {
  const task = item.text.match(/^\[(x|X| )\]\s+(.+)$/);
  if (task) {
    const checked = task[1] !== ' ' ? ' checked' : '';
    return {
      cls: ' class="md-task"',
      html: `<label><input type="checkbox"${checked} /> <span>${renderInline(task[2], options)}</span></label>`,
    };
  }
  return { cls: '', html: renderInline(item.text, options) };
}

/** Renders items[start…] that belong to one list (same indent, same kind), nesting deeper ones. */
function renderList(items: ListLine[], start: number, options: MarkdownRenderOptions): { html: string; next: number } {
  const { indent, ordered } = items[start];
  const tag = ordered ? 'ol' : 'ul';
  let html = `<${tag}>`;
  let i = start;
  while (i < items.length && items[i].indent >= indent && (items[i].indent > indent || items[i].ordered === ordered)) {
    const item = items[i];
    const { cls, html: inner } = renderListItem(item, options);
    let body = inner;
    i++;
    while (i < items.length && items[i].indent > item.indent) {
      const sub = renderList(items, i, options);
      body += sub.html;
      i = sub.next;
    }
    html += `<li${cls}>${body}</li>`;
  }
  return { html: `${html}</${tag}>`, next: i };
}

/**
 * Lightweight, deterministic Markdown-to-HTML converter supporting headings, GFM tables,
 * fenced code blocks, nested bullet / numbered / task lists, blockquotes, hr and
 * `[[Page]]` links. Output is always passed through safeSetHTML before DOM insertion.
 */
export function markdownToHtml(markdown: string, options: MarkdownRenderOptions = {}): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;

  let emitted = 0;
  const reportSection = () => {
    if (!options.onSection || out.length === emitted) return;
    const text = out.slice(emitted).join(' ').replace(/<br \/>|<\/(?:li|td|th)>/g, ' ').replace(/<[^>]+>/g, '');
    options.onSection(i, unescapeHtml(text));
    emitted = out.length;
  };
  while (i < lines.length) {
    if (options.onSection) reportSection();
    const line = lines[i];

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    const fence = line.match(/^```([\w+#-]*)\s*$/);
    if (fence) {
      const lang = fence[1] ? ` class="lang-${escapeHtml(fence[1])}"` : '';
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) {
        buf.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      const source = buf.join('\n');
      const language = fence[1].toLowerCase();
      const code = language && hljs.getLanguage(language)
        ? hljs.highlight(source, { language }).value
        : escapeHtml(source);
      out.push(`<pre><code${lang}>${code}</code></pre>`);
      continue;
    }

    // Horizontal rule
    if (/^(?:---|\*\*\*|___)\s*$/.test(line.trim())) {
      out.push('<hr />');
      i++;
      continue;
    }

    // Headings
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${renderInline(heading[2], options)}</h${level}>`);
      i++;
      continue;
    }

    // Blockquote
    if (line.startsWith('>')) {
      const buf: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) {
        buf.push(renderInline(lines[i].replace(/^>\s?/, ''), options));
        i++;
      }
      out.push(`<blockquote><p>${buf.join('<br />')}</p></blockquote>`);
      continue;
    }

    // GFM Table
    if (isTableStart(lines, i)) {
      const headers = splitTableRow(line);
      i += 2; // skip header + separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }

      const thead = `<thead><tr>${headers.map((h) => `<th>${renderInline(h, options)}</th>`).join('')}</tr></thead>`;
      const tbody = `<tbody>${rows
        .map((r) => `<tr>${headers.map((_h, idx) => `<td>${renderInline(r[idx] ?? '', options)}</td>`).join('')}</tr>`)
        .join('')}</tbody>`;
      out.push(`<div class="md-table-block"><div class="md-table-wrap"><table>${thead}${tbody}</table></div></div>`);
      continue;
    }

    // Lists (bullets, numbers, tasks; indentation nests)
    if (LIST_LINE.test(line)) {
      const items: ListLine[] = [];
      while (i < lines.length) {
        const item = parseListLine(lines[i]);
        if (!item) break;
        items.push(item);
        i++;
      }
      let at = 0;
      while (at < items.length) {
        const list = renderList(items, at, options);
        out.push(list.html);
        at = list.next;
      }
      continue;
    }

    // Paragraph. Always takes the current line, so a line no other rule claimed (a lone
    // "#", say) can never stall the loop.
    const pLines: string[] = [renderInline(line, options)];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^#{1,6}\s/.test(lines[i]) &&
      !lines[i].startsWith('```') &&
      !lines[i].startsWith('>') &&
      !LIST_LINE.test(lines[i]) &&
      !isTableStart(lines, i)
    ) {
      pLines.push(renderInline(lines[i], options));
      i++;
    }
    out.push(`<p>${pLines.join('<br />')}</p>`);
  }

  reportSection();
  return out.join('\n');
}
