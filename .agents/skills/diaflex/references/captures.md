# Questions captured in the app

Read this when answering notes the reader sent with Space.

## Capture notes: what the user asks from inside the app

In the app the user presses **Space** (outside text fields) to capture: highlighted text goes straight to a small Ask box; with no selection they **click pieces** (a list item, paragraph, diagram node, sketch box, PDF line) or drag areas, as many as they like (numbered 1..N), optionally draw pen/arrow/box marks, and then ask. Pressing **Space** again before picking anything opens the same Ask box with nothing selected. Each capture is a **note** stored on disk in `.diaflex-data/notes/` (`<id>.json` + `<id>.png` with their marks burned in), so every agent (Claude Code, Codex, Antigravity, plain shells) sees the same queue, with or without the dev server. **N** opens the queue panel, where the user can send several notes at once.

- **Queue** (Cmd+Enter): status `queued`. Do not act on these unless the user asks ("answer my notes").
- **Send** (Enter in the question, Send, or "Send all" / a selection in the queue panel): status `sent`, waiting for an agent.

```bash
pnpm diaflex inbox            # claim everything sent to AI and print it (marks it `working`)
pnpm diaflex inbox --peek     # look without claiming
pnpm diaflex notes [--all]    # the whole queue; `pnpm diaflex note <id>` for one note in full
pnpm diaflex note <id> --source  # full source (Markdown, Mermaid, or the sketch tab's elements) of the block(s) the note touches
pnpm diaflex nest <id> --title "<child title>" < answer.md
pnpm diaflex done <id...> --page-id <pageId> --page "<page title>" --block <blockId> [--tab <tab>] --summary "<one line>"
pnpm diaflex requeue <id...>  # give a note back to the queue for later
```

Each note gives `question` (verbatim, may be empty: then explain what was captured), `image` (absolute PNG path: **open it**, it shows exactly what they framed and circled), `text` (highlighted or picked text), `pickedId` (clicked diagram node/edge or sketch element id), `parts` (when they picked 2+ pieces: each with `n`, `image`, `text`, `pickedId`; the question may say "1" or "3"), `where` (page, block id/type/title, canvas tab, PDF page, selected node or element ids, other blocks the region touched) and `intent`:

**Deeper** and **Simpler** are optional and relative to the marked material. Read the selected text or image first. For `depth: deeper`, unpack how it works, tracing a concrete case from inputs through decisions to an outcome. Show what changes in a borderline case. For `depth: simpler`, use plainer language, fewer moving parts and a familiar example. Preserve the requested format and placement in either case. An absent depth leaves the choice open.

| intent | where the answer goes |
| --- | --- |
| `auto` | Your call: pick the form (sketch, diagram, prose) and place that best fits the question. Prefer in place, right where they looked. |
| `draw/overlay` | Use `setOverlay` on the captured diagram tab. See [diagrams.md](diagrams.md). |
| `draw/extend` | `patchSketch` the same sketch tab (or extend the same diagram), adding to what is there. |
| `draw/redraw` | A clearer version of the same picture in a new sketch tab (e.g. "Redraw"). |
| `draw/reframe` | Same idea from a different perspective or metaphor, in a new sketch tab. |
| `draw/nest` or `diagram/nest` | Use `nest` with Markdown containing an Excalidraw or Mermaid fence. It creates a child under the captured page and links the highlighted words. If the selection is ambiguous or overlaps markup, it adds a link below the block. Put the requested visual fence first for a focused destination from a linked canvas. A single picked node, subgraph, sketch shape or 3D object gets a direct link on its original tab if free. Read the source tab back to verify placement. Existing links are preserved. |
| `draw/new-tab` | Use `addTab` with type `sketch` on the captured diagram or sketch. Only start a new block for text. |
| `diagram` | Answer with a Mermaid diagram. `diagram/extend` updates the captured diagram; `redraw`, `reframe` and `new-tab` use `addTab` with type `diagram` on the captured canvas. |
| `write/toggle`, `draw/toggle`, `diagram/toggle` | Pipe the mixed answer Markdown into `pnpm diaflex toggle <id> --title "<question>"`. Use the returned toggle ID for `done --block`. |
| `write/beside` | Send a short explanation using `splitBlockIntoColumns` with `content`. |
| `write/below` | `addMarkdown` with `afterBlockId` set to the captured block. |
| `diagram/map` or older `write/map` | Follow [mappings.md](mappings.md). Use the selected term even when the question is blank. |
| `write/concise` | 2 to 5 sentences of Markdown right below the block. |
| `write/new-page` | `createPage` as a child of the note's page, then answer there. |

**Asked with nothing selected (`capture: page`).** The question is the whole request. `where` names the page the reader was on and `onScreen` lists what was visible, top to bottom: blocks, canvas tabs, closed toggles, and for Markdown the `text` on screen with the heading above it. Use it to find the part they mean on a long page. It is context, not a target. Decide from the words what they want:

- **A follow-up on that page** (“I’m lost”, “go deeper”, “next”, “why?”, “show me an example”): read the visible blocks with `note <id> --source`, then answer on the same page beside the part it explains, which may not be the part on screen, or on a linked child if it needs room. If they are lost, find the likely gap and explain it another way. An empty question with a `depth` means the same thing for the part in view.
- **A new topic** (“teach me RDMA”, “overview of schedulers”): make a new page. If the current page sits in a study index (a page with `## Index`), add it there with `pnpm diaflex add-page --parent <indexId>`. Otherwise use `create`.

If it could be either, treat a question about the page’s subject as a follow-up and anything else as a new topic. Follow the reader’s format choice when there is one. `nest`, `toggle <id>` and `draw/overlay` need a captured block, so they do not apply here. `write/concise` means 2 to 5 sentences near the visible part. Finish with `done` as usual.

Context is layered, lean first: start from the picks and text; open `layers.fullScreen` (the whole window with the picks outlined and numbered) only when the surroundings matter; run `layers.source` (`pnpm diaflex note <id> --source`) when you will edit or extend that block.

Batch `mode` (when the user sends several notes together): `each` = answer every note as its intent says; `overview` = ONE new top-level page that explains them all together (a section per note, `[[links]]` back to the source pages); `concise` = one short page or section with a few sentences per note, so the user can pick which to expand next (they will send those again with a bigger intent).

After answering a note, always run `pnpm diaflex done` with where the answer is, so both "Answer ready" and **N → History** can reopen the exact result. For a longer answer you can run it as soon as the first useful part is readable, with a summary that says more is coming, so the reader can open the page while you keep building. Include the page ID, block ID and tab ID (including `main` for the first canvas tab). Keep the answer in Diaflex; reply in chat with one line at most.

## Listening for "Send to AI" without polling

Only after the user opts in (`/listen` or asking you to listen). Follow the listen skill.

- **Any agent with background commands:** run `pnpm diaflex wait --name "<chat name>"` in the background. It watches local files at zero cost, then claims the sent notes, prints them and exits. Answer, then start `pnpm diaflex wait` again (the name is kept).
- **Claude Code:** `run_in_background: true`. The `.claude/settings.json` Stop hook will not let a turn end while an opted-in listener is down, and a UserPromptSubmit hook mentions unclaimed sent notes. `pnpm diaflex unlisten` opts out.
- **Codex:** `pnpm diaflex subscribe --name "<chat name>"` in the background instead. It uses `codex queue --thread "$CODEX_THREAD_ID" --resume`, stays up across sends and asks the thread to run `pnpm diaflex inbox`. A successful queue can still warn that the local daemon could not resume the chat: check its output.
- **No background wake-ups:** run `pnpm diaflex inbox` at the start of each turn and whenever the user mentions their notes. Set `DIAFLEX_SESSION_ID` if the tool exposes no session id.

Also check `pnpm diaflex notes` for working notes already claimed by an earlier one-shot listener.
