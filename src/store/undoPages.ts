import type { PageItem } from '../types/model';

type Pages = Record<string, PageItem>;

/**
 * Undo steps share every page with the live workspace, except those on screen.
 * An open Excalidraw canvas edits its elements in place, so a step needs its own
 * copy of the pages a canvas can reach.
 */
export function detachPages(pages: Pages, shown: Iterable<string | null | undefined>): Pages {
  const result = { ...pages };
  for (const id of new Set(shown)) if (id && pages[id]) result[id] = structuredClone(pages[id]);
  return result;
}
