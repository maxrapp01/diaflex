---
name: listen
description: >-
  /listen: start a live Diaflex session. Make sure the dev server runs, then listen in the background for
  notes the user sends from the app (Space capture, Send). Only when the user invokes it or explicitly asks
  you to listen for their notes.
disable-model-invocation: true
---

# Start a live Diaflex session (/listen)

Only run this when the user invoked `/listen` or asked you in words to listen for their notes. Never start the listener on your own.

1. **Dev server:** run `pnpm diaflex health`. If it cannot reach the server, start `pnpm dev` as a background command (Claude Code: `run_in_background: true`; other agents: a separate terminal) and tell the user to open http://localhost:5173. If `connectedTabs` is `0`, ask them to open that URL. Only one dev server should run: never start a second one on another port.
2. **Listen.** In Codex with `CODEX_THREAD_ID` and `codex queue --help` supporting `--resume`, check `codex app-server daemon version`. If no local daemon is running, start it with `codex app-server daemon start` so the thread can resume. Then start `pnpm diaflex subscribe --name "Short chat name"` once as a background command. Use the user’s preferred name or a short recognizable description of this chat. It watches local Send events and queues a wake-up for this thread. Keep it running across notes. Claude Code can use the one-shot `pnpm diaflex wait` and restart it after each answer. Use only one listener per chat. If neither mechanism is available, check `pnpm diaflex inbox` each turn and explain the limitation.
3. **Pick up sent notes.** Run `pnpm diaflex inbox` when notified, then answer the claimed notes. Check `pnpm diaflex notes` for any outstanding claims from your own prior one-shot listener. Leave queued drafts alone.
4. **See where the user is:** `pnpm diaflex context`.
5. Read the `diaflex` skill (`.agents/skills/diaflex/SKILL.md`) if you have not yet, especially section 5 (how to answer notes).

Verify the name and current session with `pnpm diaflex listeners`. Tell the user the name shown beside Send. When multiple chats listen, the user can choose the destination in Ask or Queue. Only the chosen chat can claim a directed request. The app's **Focus** pill (top right) turns light green while a session listens, in the tab agents follow (the one the user last clicked in).

**Write → Map concept (`write/map`).** Map the selected term even when the question is blank. Run `pnpm diaflex concepts` to reuse existing titles, aliases and categories. Pipe a JSON object or array to `pnpm diaflex map` with `title`, `category`, a one-sentence `summary` and optional `aliases`, `links` (`{relation,target}` pairs), `sourcePageId` (the captured `where.pageId`) and `sources` (`{title,url}` pairs). Link to existing titles or titles in the same array. Keep the reader in place and use the matching returned page ID for `pnpm diaflex done <noteId> --page-id <pageId>`.

To stop listening later: `pnpm diaflex unlisten`.

No em-dashes anywhere.
