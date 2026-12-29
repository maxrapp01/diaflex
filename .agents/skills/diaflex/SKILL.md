---
name: diaflex
description: >-
  Work live with the user inside Diaflex, a personal learning workspace combining Markdown prose,
  Mermaid flowcharts and sequences with drill-down pages, Excalidraw sketches and interactive 3D scenes.
  Use whenever the user asks to create, read, explain, or update notes, diagrams, or Excalidraw
  sketches in Diaflex, or mentions their captured notes or questions.
---

# Working live in Diaflex

Everything needed for most answers is on this page. Open a guide from the table at the end only when the task calls for it.

## Begin here

```bash
pnpm diaflex start
```

One call returns what the reader has open, the text and heading on their screen, the canvas tab in view, their selection, how many questions are waiting, and which guide covers what. Run it at the start of a task, or when they may have moved. Then:

| You need | Run |
| --- | --- |
| Whether something is already explained or mapped | `pnpm diaflex find "write-ahead log"` (titles, diagram concepts, headings, text; returns IDs) |
| Which concepts are in Mappings, and how they relate | `pnpm diaflex mappings`, or `mappings "kueue"` for one term |
| Pages under a topic, and the next number | `pnpm diaflex tree <page>` |
| A page's full source | `pnpm diaflex page <pageId>` |
| The canvas the reader is looking at | `pnpm diaflex context` |

Use Node 24 in the reader's checkout. If a command reports no connected tab, ask the reader to open the URL from `pnpm diaflex health`. With no server, give them Markdown to paste (see the actions guide). Never claim a live edit you did not verify. **Listening is opt-in:** never start `wait` or `subscribe` unless the user runs `/listen` or asks.

## What a page can hold

| Block | Best for | In Markdown |
| --- | --- | --- |
| Text | explanations, code, tables, `[[pg-id\|label]]` links | plain Markdown |
| `diagram` | structure, flow, calls over time, boxes that open other pages | a `mermaid` fence |
| `sketch` | a picture, metaphor, timeline, layout or worked example, with ready-made library items | an `excalidraw` fence |
| `scene` | 3D, when the idea is spatial and moving, or on request | `cmd addTab` with `type: scene` |
| `toggle` | detail that only some readings need | `<!-- toggle: Why? -->` ... `<!-- /toggle -->` |
| `columns` | a picture beside its explanation | `<!-- columns: 50,50 -->` ... `<!-- col -->` ... `<!-- /columns -->` |

- **Tabs** put several canvases of any kind in one block: another view, a redraw, a close-up.
- **Links in pictures** open a page from a diagram node or group (`%% @drill Node pg-...`), a sketch shape (`link`) or a 3D object (`drillDownPageId`). Put the canvas first on the target page to open it in focus.
- **An overlay** is strokes on top of a Mermaid diagram, such as a circle around one step. The reader can hide it.
- One name each: an Excalidraw canvas is a **sketch**, strokes on a diagram are an **overlay**.
- **Folders are pages.** A "folder" is a top-level page with a short intro and links to its children. Keep its index current.
- Use the lightest canvas that carries the idea, and never an em-dash (U+2014) in any text.

## Write, change, check

Write Markdown to a temporary file or pipe it in. Pages mix every block type above, so one `create` can hold a whole lesson.

```bash
pnpm diaflex create --title "Why the second lookup is faster" --parent pg-... --file lesson.md   # --reveal only when asked to show it
pnpm diaflex add-page --parent pg-... --title "..." --cue "..." < lesson.md                       # numbered child of a page with "## Index"
pnpm diaflex add-note --title "..." --cue "..." < note.md                                         # "add to notes"
pnpm diaflex edit --page pg-... --block blk-... --old "exact text" --new "text"                   # or --append "line"; Markdown and Mermaid
pnpm diaflex toggle --page pg-... --block blk-... --after-text "unique phrase" --title "Why?" < answer.md
pnpm diaflex cmd addMarkdown '{"pageRef":"pg-...","afterBlockId":"blk-...","content":"..."}'
pnpm diaflex cmd addTab '{"pageRef":"pg-...","blockId":"blk-...","type":"sketch","title":"Close-up","elements":[...]}'
pnpm diaflex insert "person=Reader" "server=API" --page pg-... [--block blk-...]                   # ready-made pictures in a sketch
pnpm diaflex cmd patchSketch '{"pageRef":"pg-...","blockId":"blk-...","patch":{"update":[],"add":[],"remove":[]}}'
pnpm diaflex render /tmp/check.png --page pg-... --block blk-... [--tab <id>]                     # then open the PNG
pnpm diaflex check pg-...                                                                          # links, drills, index
```

- Writes appear in the open page at once and leave the reader where they are. Reuse the IDs each command returns, and never switch their page or tab unless asked.
- Look at the PNG of every canvas you add or change. The reader sees it fitted to their pane, so a wide one can be too small to read.
- Read `warnings` and `problems` even when `ok` is true. After a timeout, check what was saved before you retry.
- Change a canvas in place with `edit`, `patchSketch` or `patchScene`. It keeps what the reader moved.

## Compose the explanation

These are tools, not a template. Pick what helps this question and vary the shape from page to page. Give the whole overview when that is what was asked for, and go a part at a time only when it helps.

- Put a first useful part on the page early, then keep adding to it with `addMarkdown`, `addTab`, `patchSketch` or `edit --append`. Render each visual once it is complete enough to judge, and run `check` when the page is done.
- Start from the question the reader is trying to answer. A good diagram shows structure. A sentence should tell them what would be hard to infer, such as why one branch wins. Avoid narrating every box. If words alone answer the question, use them.
- Use one worked case across iterations. For example, keep the same order, receipt and score as you drill down. On the child page, briefly identify which parent step you're unpacking, then show what happens inside. For deeper explanations, change one input to show a boundary case. If the reader says they still don't get it, address the gap instead of appending a longer version.
- When the visual and example need to be read together, start with equal widths unless the user requests a different split. For a new page use `<!-- columns: 50,50 -->`, the picture, `<!-- col -->`, the example, then `<!-- /columns -->` on separate lines. For an existing top-level picture, use `cmd splitBlockIntoColumns` with its `pageRef`, `blockId` and the text as `content`. It returns the new Markdown `blockId`. Update that block for follow-ups. For wide graphs, use a short caption below. Respect explicit placement.
- A different perspective goes in a tab. A self-contained deeper topic goes on a nested page. Use an overlay only if drawing directly on this graph clarifies the question, such as marking the path a single order took.

## Answer a captured question

`pnpm diaflex inbox` claims what the reader sent and explains each choice they made. Open the note's `image` if there is one, answer where the note points, then record it so **Answer ready** and History open the right place:

```bash
pnpm diaflex done <noteId> --page-id pg-... --block blk-... [--tab <id>] --summary "One line"
```

For a longer answer, run `done` once the first useful part is readable, say in the summary that more is coming, and keep building. Reply in chat with one line at most.

## Guides

For an **inline drawing** or **inline sketch**, embed the sketch directly in the existing Markdown block. See [Inline sketches](references/canvases.md#inline-sketches) for syntax and preview checks.

| Task | Read |
| --- | --- |
| Flowcharts, sequence diagrams, strokes on a diagram | [diagrams.md](references/diagrams.md) |
| What to sketch, and this reader's taste | [diaflex-drawing](../diaflex-drawing/SKILL.md), before any sketch |
| Sketch format, ready-made pictures, tabs, inline sketches, 3D tabs | [canvases.md](references/canvases.md) |
| Everything a 3D scene can do | [src/scene/README.md](../../../src/scene/README.md) |
| "Map this", "add to notes", linking a node to a page | [mappings.md](references/mappings.md) |
| Captured questions in detail, listening | [captures.md](references/captures.md) |
| Every live action, toggles, PDFs, export, no server | [actions.md](references/actions.md) |
