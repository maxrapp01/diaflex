---
name: diaflex-drawing
description: >-
  Drawing guide for Diaflex sketches (Excalidraw): which kind of picture fits an idea, variety rules,
  the user's learned taste, and the "draw it N ways" workflow. Use before drawing or redrawing any
  sketch in Diaflex, and whenever the user asks to see a concept drawn several ways.
---

# Drawing in Diaflex

How to draw (commands, compact Excalidraw JSON, layout hygiene) lives in the `diaflex` skill. This guide is about **what** to draw. Before every drawing, read the general lessons below and, if it exists, `.diaflex-data/drawing-taste.md`, which holds what this reader liked and disliked.

> Never use em-dashes (U+2014) in labels or text.

## Where the sketch goes

For **Sketch → On diagram** (an overlay), use the `setOverlay` command. One circle, path or tiny worked value can answer a question about a specific step. Keep the diagram's labels legible with the overlay visible, and the graph understandable with it hidden. Use a tab for a new scene.

For a familiar thing (a person, server, database, laptop), place a ready-made picture: `pnpm diaflex insert "person=Reader" "server=API" --page pg-...`, or look at the choices first with `pnpm diaflex library "server" --png /tmp/pick.png`. See "Use ready-made pictures" in the Diaflex skill's `references/canvases.md`. Save a drawing of your own that will come up again with `pnpm diaflex save-item "<name>" --page pg-... --block blk-...`, then insert it by name. Keep the style consistent within one sketch, and mix in your own arrows, labels and worked examples. Draw from scratch whenever custom geometry makes the idea clearer.

For an **inline drawing** or **inline sketch**, use the [Markdown sketch syntax](../diaflex/references/canvases.md#inline-sketches). Place a compact walkthrough in its own paragraph below the relevant text. Keep labels readable in the preview. The reader can click to enlarge or edit it. Reserve separate canvas blocks and tabs for requests that call for them.

For a small, focused sketch with no placement request, prefer two columns with the related explanation or worked example beside it on either side. Start at 50/50 and adjust for legibility. A page can have several small sketches, each next to the point it explains. Give a drawing the full width when its detail, labels or spatial relationships need the room.

Put the key explanation where the reader needs it. A short sentence beside a change, symbol or arrow can explain what happened and why. Reserve surrounding prose for extra depth and caveats. Continue the same example when the reader asks for more depth.

For a close-up, attach the branch to the object it explains. Patch a sketch shape with `{"update":[{"id":"worker","link":"diaflex://pg-..."}]}` or link a whole Mermaid node or subgraph with `%% @drill Worker pg-...`. Check existing links first. Put the target sketch, diagram or 3D scene first on its page for focused navigation. A 3D object can carry the child ID in `drillDownPageId`. Carry the same example into the close-up. In View, a reader can Cmd/Ctrl-click a linked sketch shape or a linked diagram box to split, then hover the child header or edge to trace the source.

For **Sketch → Nest**, use `pnpm diaflex nest <noteId> --title "<concept>" < answer.md` with the Excalidraw fence first. This creates a linked child page in the background. Render it by page, block and tab ID, then record those IDs with `pnpm diaflex done` for History.

When asked for a sketch tab, use the active canvas even if the visible tab is Mermaid. Run `pnpm diaflex context --brief` and `pnpm diaflex tabs`, then `pnpm diaflex cmd addTab` with the same `pageRef` and `blockId`, `type` set to `sketch`, a unique `title` and the `elements`. Render the returned tab ID and inspect it. Keep the original tab intact.

## First question: what shape does this idea have?

Pick the picture from the idea, not from habit. Visual first: the drawing carries the meaning and text is a short caption, never a paragraph in a box. A sketch made of rectangles holding sentences is a slide, not a drawing.

## For every sketch, including a single tab

1. Name the question the reader should be able to answer from the picture alone. Identify the step they might otherwise have to guess.
2. Choose a shape that reveals that step. A sprawling, zoomable map suits related ideas with branches. A timeline suits hardware changing roles. A tiny close-up can explain a single operation. Reuse a layout when the same comparison helps. Give detail room to breathe or open a second view when it answers a distinct question.
3. Give visual marks a job. Use symbols, recognizable objects, proportional shapes or a traced example when they make something easier to see. Explain meaningful colors locally. Avoid implying a relationship through alignment or repeated colors when none exists.
4. When inspecting the render, hide the surrounding prose mentally. Can a newcomer follow one example, explain the key change and tell what stays the same? If the picture only names the stages, draw the missing action before finishing.
5. **No unexplained values.** List the numbers, names and settings in the sketch. For each one the reader needs, show where it is set and what it means, or explain it right below or on a linked child. See “Say where each value comes from” in AGENTS.md.

For example, to explain colocated training, keep the same four GPUs visible across time. Show how four attempts and their scores feed a shared update, how the GPUs change roles and how each replica receives the new weights. A reader should be able to tell whether a fifth GPU is needed.

## Kinds of picture (pick by fit)

A sketch is enough for most ideas. A 3D scene (see the Diaflex skill) is the exception and can be a bit much: use it when the user asks, or when the idea is spatial and moving, like gradient descent on a loss surface. It suits a close-up nested under the shape or node it explains more often than a page's first picture.

| # | Kind | Fits when the idea is about... |
| --- | --- | --- |
| 1 | **Map / territory** | where things sit relative to each other (2x2, regions, axes) |
| 2 | **Step strip** | an order of steps, a pipeline, a comic strip of a process |
| 3 | **Cutaway / anatomy** | what is inside something, layers, parts of a machine |
| 4 | **Metaphor scene** | an everyday physical analogy (kitchen, factory, library, post office) drawn as a scene |
| 5 | **Before / after** | a change, an improvement, with vs without |
| 6 | **Timeline / evolution** | how something developed or happens over time |
| 7 | **Zoom ladder** | the same thing at 2 to 3 scales, big picture down to the detail |
| 8 | **Small multiples / grid** | comparing several cases side by side with the same layout |
| 9 | **Quantity picture** | sizes, costs, counts: bars, proportional areas, dot counts, real numbers |
| 10 | **Network / ecosystem** | who talks to whom, dependencies, flows between many actors |
| 11 | **Cycle / loop** | feedback, iteration, training loops, retries |
| 12 | **Worked example** | one concrete instance traced through with real values |
| 13 | **Mechanism close-up** | the one trick that makes it work, drawn big |
| 14 | **Wildcard** | anything else that fits: a graph of a function, a physical object, a map of a board game |

Mix freely: one canvas can hold a big picture plus a small zoom-in, a caption with a tiny worked example, and so on.

## Variety rules (so the guide does not collapse to one style)

- When drawing a concept **N ways**, each version uses a **different kind** from the table.
- At least one version uses a kind **not used in the last 5 rounds** (see Recent rounds in the taste file), and one version is a **wildcard** that tries something new.
- At most one version may be "boxes connected by arrows". Other versions need a real picture: a scene, a shape, a quantity, a spatial layout.
- Lessons and preferences say **why** something worked. Apply the reason to new kinds of picture; never copy a past layout as a template.

## Draw it N ways (default N = 4)

1. Make a child page of the page the concept comes from, titled `<Concept>: N ways`, with one sketch block. Each version is a **tab** titled `<n>. <Kind>: <hook>` (for example `3. Metaphor: a library`). Put one short caption under each drawing saying what to look for.
2. Choose the N kinds with the variety rules. Ground each in the real material: check the page (and the web if needed) so numbers and names are right.
3. Draw each tab, render it (`pnpm diaflex render ... --tab "<tab>"`), look at the PNG and fix overlaps or cramped spots before moving on.
4. Add a row to **Recent rounds** in `.diaflex-data/drawing-taste.md` (date, concept, kinds tried; picks left blank).
5. Ask the user one line: which versions work, and why. When they answer, they can type `/good ...` or `/bad ...` (for example "/good 2 and 4, because...", "/bad 3, too wordy") to save the lesson.

## General lessons

- **Make long sketches easy to follow while scrolling.** Give each step of a walkthrough one focal point, a large number and a clear lead to the next step. Leave more space between steps than within them. Inspect the render at reading size with only part of the canvas visible. Can you find the start, follow 1 → 2 → 3 and tell which labels belong together? For independent topics, separate the clusters without implying a sequence.
- **Be creative; the guide is a nudge, not a template.** Different kinds of picture, each grounded in real facts and numbers, matter more than any specific layout.
- **Visual first, minimal text.** Pictures, vector arrows, bit rows, curves, stacked bars; equations only as small captions. A square page of text boxes is a slide pretending to be a drawing.
- **Layout follows the idea.** Wide strip, one big canvas with several drawings in different spots, a single focused picture or a comparison, whatever fits. No fixed square page and no always-four-equal-panels template.

## This reader's taste

What this reader liked and disliked is in `.diaflex-data/drawing-taste.md`, under **Learned preferences**, **Disliked** and **Recent rounds** (a table of date, concept, kinds tried, and picks with the reason). It is private to this checkout and Git ignores it. Read it if it exists. In a fresh clone it does not: use the lessons above, and create it with those three headings the first time there is something to record.
