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
2. **Listen (any agent).** Start `pnpm diaflex wait --name "<chat name>"` as a background command (use the user's preferred name or a short description of this chat). It costs nothing while waiting, and exits with the claimed notes when the user hits Send. Answer them, then start `pnpm diaflex wait` in the background again (it keeps the name). One listener per chat. Every command takes `--help` without side effects.
   - **Claude Code:** `run_in_background: true`. The Stop and UserPromptSubmit hooks in `.claude/settings.json` re-arm a stopped listener and mention unclaimed notes.
   - **Codex:** use `pnpm diaflex subscribe --name "<chat name>"` instead, started once in the background; it stays up across sends and queues a wake-up for this thread. It needs `CODEX_THREAD_ID` and `codex queue --help` supporting `--resume`. Check `codex app-server daemon version` first and start it with `codex app-server daemon start` if none runs.
   - **Any other tool:** use `wait` if it wakes you when a background command exits. If not, run `pnpm diaflex inbox` at the start of each turn and tell the user. If the tool exposes no session id, set `DIAFLEX_SESSION_ID` to a stable value for this chat.
3. **Pick up sent notes.** `wait` prints the claimed notes when it exits; after a `subscribe` wake-up run `pnpm diaflex inbox`. Answer them. Check `pnpm diaflex notes` for any outstanding claims from your own prior one-shot listener. Leave queued drafts alone.
4. **See where the user is:** `pnpm diaflex context`.
5. Read the `diaflex` skill (`.agents/skills/diaflex/SKILL.md`) if you have not yet, especially section 5 (how to answer notes).

Verify the name and current session with `pnpm diaflex listeners`. Tell the user the name shown beside Send. When multiple chats listen, the user can choose the destination in Ask or Queue. Only the chosen chat can claim a directed request. The app's **Focus** pill (top right) turns light green while a session listens, in the tab agents follow (the one the user last clicked in).

**Diagram → Mappings (`diagram/map`, formerly `write/map`).** Use the Mappings section of the Diaflex skill, even with no typed question. Find the best diagram via `pnpm diaflex mappings`, extend it or link the exact node or subgraph with `%% @drill` to a child whose diagram comes first. Keep one overview. Verify the saved link and render, then record the page, block and tab for History.

To stop listening later: `pnpm diaflex unlisten`.

No em-dashes anywhere.
