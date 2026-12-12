/** A single-line compact scene in prose. Fenced examples and ordinary code stay literal. */
export function inlineSketches(content: string) {
  const tokens = /```[\s\S]*?(?:```|$)|!`sketch (\[[^`\n]*\])`|`[^`\n]*`/g;
  return Array.from(content.matchAll(tokens)).flatMap(match =>
    match[1] ? [{ json: match[1], start: match.index, end: match.index + match[0].length }] : []);
}

export function inlineToken(elements: unknown[]) {
  return '!`sketch ' + JSON.stringify(elements).replaceAll('`', '\\u0060') + '`';
}
