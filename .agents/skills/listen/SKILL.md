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
2. **Listen:** if your harness wakes you when a background command exits (Claude Code does), start `pnpm diaflex wait` in the background now, and again after every note you answer. Otherwise run `pnpm diaflex inbox` at the start of each turn for the rest of the session.
3. **Pick up anything already waiting:** `pnpm diaflex inbox --peek` shows notes sent while no agent was listening (`wait` claims them at once anyway).
4. **See where the user is:** `pnpm diaflex context`.
5. Read the `diaflex` skill (`.agents/skills/diaflex/SKILL.md`) if you have not yet, especially section 5 (how to answer notes).

Then tell the user in one line that you are connected and listening. The app's **Focus** pill (top right) turns light green while a session listens, in the tab agents follow (the one the user last clicked in).

To stop listening later: `pnpm diaflex unlisten` (and stop the background `wait`).

No em-dashes anywhere.
