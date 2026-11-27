/**
 * Reading and rewriting GFM tables inside a Markdown string, so a single cell can be edited
 * in place (and rows / columns added or removed) without touching the rest of the text.
 * `findTables` and the renderer share `isTableStart`, so table N here is table N on screen.
 */

/** Splits `| a | b |` into raw cell sources. Pipes inside `code` or written as `\|` do not split. */
export function splitTableRow(row: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inCode = false;
  const text = row.trim();
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && text[i + 1] === '|') {
      cur += '\\|';
      i++;
    } else if (ch === '`') {
      inCode = !inCode;
      cur += ch;
    } else if (ch === '|' && !inCode) {
      cells.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  // Leading / trailing pipes produce an empty first / last cell
  if (cells.length > 1 && cells[0].trim() === '') cells.shift();
  if (cells.length > 1 && cells[cells.length - 1].trim() === '') cells.pop();
  return cells.map((c) => c.trim());
}

export function isTableSeparator(line: string | undefined): boolean {
  return line !== undefined && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line) && line.includes('-');
}

/** True when `lines[i]` is a table header row (followed by a `| --- | --- |` separator). */
export function isTableStart(lines: string[], i: number): boolean {
  const line = lines[i];
  return (
    line !== undefined &&
    line.includes('|') &&
    !line.startsWith('#') &&
    !line.startsWith('>') &&
    isTableSeparator(lines[i + 1]) &&
    (lines[i + 1].includes('|') || splitTableRow(line).length === 1)
  );
}

export interface MdTable {
  /** First line of the table (the header row) and the line after its last row */
  startLine: number;
  endLine: number;
  header: string[];
  /** Separator cells as written (`---`, `:---:` …), which carry the column alignment */
  aligns: string[];
  rows: string[][];
}

export function findTables(markdown: string): MdTable[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const tables: MdTable[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].startsWith('```')) {
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) i++;
      i++;
      continue;
    }
    if (isTableStart(lines, i)) {
      const startLine = i;
      const header = splitTableRow(lines[i]);
      const aligns = splitTableRow(lines[i + 1]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      tables.push({ startLine, endLine: i, header, aligns, rows });
      continue;
    }
    i++;
  }
  return tables;
}

/** Makes typed text safe to sit in one table cell: one line, with bare pipes escaped. */
export function sanitizeCell(text: string): string {
  let out = '';
  let inCode = false;
  const flat = text.replace(/\s*\n\s*/g, ' ').trim();
  for (let i = 0; i < flat.length; i++) {
    const ch = flat[i];
    if (ch === '\\' && flat[i + 1] === '|') {
      out += '\\|';
      i++;
    } else if (ch === '`') {
      inCode = !inCode;
      out += ch;
    } else if (ch === '|' && !inCode) {
      out += '\\|';
    } else {
      out += ch;
    }
  }
  return out;
}

function serializeTable(t: MdTable): string[] {
  const cols = t.header.length;
  const row = (cells: string[]) =>
    `| ${Array.from({ length: cols }, (_, c) => cells[c] ?? '').join(' | ')} |`;
  return [
    row(t.header),
    `| ${Array.from({ length: cols }, (_, c) => t.aligns[c] || '---').join(' | ')} |`,
    ...t.rows.map(row),
  ];
}

/** Applies `mutate` to the index-th table and returns the rewritten Markdown. */
export function updateTable(markdown: string, index: number, mutate: (table: MdTable) => void): string {
  const table = findTables(markdown)[index];
  if (!table) return markdown;
  mutate(table);
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  lines.splice(table.startLine, table.endLine - table.startLine, ...serializeTable(table));
  return lines.join('\n');
}

/** Toggles the index-th `- [ ]` / `- [x]` task (counted the way the renderer shows them). */
export function toggleTask(markdown: string, index: number): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let seen = 0;
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('```')) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = lines[i].match(/^(\s*(?:[-*+]|\d+\.)\s+\[)([ xX])(\]\s+.+)$/);
    if (!m) continue;
    if (seen === index) {
      lines[i] = `${m[1]}${m[2] === ' ' ? 'x' : ' '}${m[3]}`;
      return lines.join('\n');
    }
    seen++;
  }
  return markdown;
}
