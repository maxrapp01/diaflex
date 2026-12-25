import type { PageItem, WorkspaceState } from '../types/model';

/**
 * One autosave, relative to a save the server already holds. State updates copy what
 * they change, so an unchanged page or field is still the same object.
 */
export interface WorkspaceChange {
  /** The save this one builds on. The server refuses the change if it holds another. */
  base: string;
  pages: Record<string, PageItem>;
  removedPages: string[];
  fields: Partial<WorkspaceState>;
  removedFields: string[];
}

export function workspaceChange(saved: WorkspaceState, next: WorkspaceState, base: string): WorkspaceChange {
  const pages: Record<string, PageItem> = {};
  if (saved.pages !== next.pages) {
    for (const id in next.pages) if (next.pages[id] !== saved.pages[id]) pages[id] = next.pages[id];
  }
  const { pages: _saved, ...before } = saved;
  const { pages: _next, ...after } = next;
  const old = before as Record<string, unknown>;
  const now = after as Record<string, unknown>;
  return {
    base, pages,
    removedPages: saved.pages === next.pages ? [] : Object.keys(saved.pages).filter(id => !next.pages[id]),
    fields: Object.fromEntries(Object.entries(now).filter(([key, value]) => value !== undefined && value !== old[key])),
    removedFields: Object.keys(old).filter(key => old[key] !== undefined && now[key] === undefined),
  };
}

/**
 * The workspace as the server last wrote it, kept as JSON text per page. A small
 * change then costs one small parse, not a round trip through the whole document.
 */
export class SavedWorkspace {
  readonly revision: string;
  private pages: Map<string, string>;
  private fields: Map<string, string>;

  constructor(state: object, revision: string) {
    const { pages, ...fields } = state as { pages: Record<string, unknown> };
    const encode = (part: object) => new Map(Object.entries(part).map(([key, value]) => [key, JSON.stringify(value)]));
    this.revision = revision;
    this.pages = encode(pages);
    this.fields = encode(fields);
  }

  /** Returns a new document, so a failed write leaves the last good one in use. */
  apply(change: WorkspaceChange, revision: string): SavedWorkspace {
    const next = new SavedWorkspace({ pages: change.pages, ...change.fields }, revision);
    const merge = (from: Map<string, string>, removed: string[], changed: Map<string, string>) => {
      const all = new Map(from);
      for (const key of removed) all.delete(key);
      for (const [key, value] of changed) all.set(key, value);
      return all;
    };
    next.pages = merge(this.pages, change.removedPages, next.pages);
    next.fields = merge(this.fields, change.removedFields, next.fields);
    return next;
  }

  /** The same JSON document a full save writes. */
  text(updatedAt: number, clientId: string): string {
    const list = (items: Map<string, string>) => [...items].map(([key, value]) => JSON.stringify(key) + ':' + value);
    const state = ['"pages":{' + list(this.pages).join(',') + '}', ...list(this.fields)].join(',');
    return `{"version":1,"updatedAt":${updatedAt},"clientId":${JSON.stringify(clientId)},"state":{${state}}}`;
  }
}
