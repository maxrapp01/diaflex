export function drillPath(kind?: string) {
  return kind === 'diagram' ? 'M3 3h4v4H3z M9 9h4v4H9z M5 7v4h4'
      : kind === 'sketch' ? 'M3 13l1-4 6-6 3 3-6 6z M9 4l3 3'
      : kind === 'scene' ? 'M8 2l5 3v6l-5 3-5-3V5z M3 5l5 3 5-3 M8 8v6'
      : 'M4 4l8 8 M5 12h7V5';
}

/** The same Lucide outlines the diagram and sketch link badges use, as one path on a 24 unit grid. */
export function drillGlyph(kind?: string) {
  return kind === 'diagram'
    ? 'M5 3h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M7 11v4a2 2 0 0 0 2 2h4 M15 13h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z'
    : kind === 'sketch'
      ? 'M15.707 21.293a1 1 0 0 1-1.414 0l-1.586-1.586a1 1 0 0 1 0-1.414l5.586-5.586a1 1 0 0 1 1.414 0l1.586 1.586a1 1 0 0 1 0 1.414z M18 13l-1.375-6.874a1 1 0 0 0-.746-.776L3.235 2.028a1 1 0 0 0-1.207 1.207L5.35 15.879a1 1 0 0 0 .776.746L13 18 M2.3 2.3l7.286 7.286 M13 11a2 2 0 1 1-4 0a2 2 0 0 1 4 0z'
      : kind === 'scene'
        ? 'M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z M3.3 7l8.7 5 8.7-5 M12 22V12'
        : 'M7 7l10 10 M17 7v10H7';
}
