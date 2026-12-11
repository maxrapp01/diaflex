---
name: diaflex
description: >-
  Work live with the user inside Diaflex, a personal learning workspace combining Markdown prose,
  structured Mermaid flowcharts with drill-down pages, and freeform Excalidraw sketches (with images).
  Use whenever the user asks to create, read, explain, or update notes, diagrams, or Excalidraw
  sketches in Diaflex, asks to start or join a Diaflex session, or mentions their captured notes or questions.
---

# Collaborating Live with the User in Diaflex

## Start of a session (do this once when the skill is activated)

1. **Dev server:** run `pnpm diaflex health`. If it cannot reach the server, start `pnpm dev` as a background command (Claude Code: `run_in_background: true`; other agents: a separate terminal) and tell the user to open http://localhost:5173. If `connectedTabs` is `0`, ask them to open that URL. Only one dev server should run: never start a second one on another port.
2. **Listen for notes the user sends:** if your harness wakes you when a background command exits (Claude Code does), start `pnpm diaflex wait` in the background now and again after every note you answer (section 5). Otherwise run `pnpm diaflex inbox` at the start of each turn.
3. **Pick up anything already waiting:** `pnpm diaflex inbox --peek` shows notes sent while no agent was listening (`wait` claims them immediately anyway).
4. **See where the user is:** `pnpm diaflex context`.

Then tell the user in one line that you are connected and listening. The app's **Focus** pill (top right) has a green outline in the tab agents follow; commands go to the tab the user last clicked in.


> **Style rule:** Never use em-dashes (U+2014) in prose, titles, diagram labels, or sketch text. Use commas, colons, parentheses, or plain sentences instead.

**Folders are pages.** Every page can hold sub-pages (Notion style). When the user says "folder", "directory" or "dir", they mean a **top-level page** (`createPage` with `"parent": null`), shown with a folder icon once it has sub-pages. A folder page is the **index** of its topic: a short intro plus `[[links]]` to its sub-pages (and a map diagram or sketch when it helps). New pages about that topic go under it (`"parent": "<folder title>"`), and the index is updated when you add one.

Diaflex organizes learning notes into a tree of **Pages**, where each page is a sequence of three
interleaved block types:

| Block type | Best used for | Source format |
| --- | --- | --- |
| `markdown` | Explanations, formulas, code snippets, tables, `[[Page Title]]` wiki links | Standard Markdown |
| `diagram` | Structured architectures, pipelines, state machines, drill-down maps | Mermaid `flowchart` + Diaflex `%% @...` directives |
| `sketch` | Freeform Excalidraw whiteboards: spatial intuition, memory layouts, timelines, math/geometry sketches, annotated screenshots/images | Compact AI Excalidraw JSON (`elements` / `{ add, update, remove }` patches) |
| `columns` | Side-by-side 2 or 3 column rows holding any mix of Markdown, Diagrams, and Sketches (auto-stacks in narrow split panes) | `<!-- columns: 50,50 --> ... <!-- col --> ... <!-- /columns -->` |

**Before drawing a sketch,** read the `diaflex-drawing` skill (`.agents/skills/diaflex-drawing/SKILL.md`): which kind of picture fits, variety rules and the user's learned taste.

**Rule of thumb:** Use a `diagram` when the topic is a directed graph of boxes and flows (especially when nodes should drill down into subpages). Use a `sketch` when freeform layout, spatial grouping, custom annotations, or pasted images explain the concept better.

---

## 1. Live In-Place Mode (Preferred when `pnpm dev` is running)

When the Diaflex dev server is running (`pnpm dev`, default `http://localhost:5173`) and the user has the tab open, use `pnpm diaflex` (which automatically works via `.diaflex-bridge/` file-drop or local HTTP, so it works reliably in Antigravity, Claude Code, Codex, and local shells even behind HTTP proxies).

### Seeing what the user is looking at (run when needed, not every turn)
```bash
# Check connection
pnpm diaflex health

# See active page, all open split panes, scrolled-into-view blocks per pane, armed/focused canvas,
# selected diagram nodes or Excalidraw elements, and full source of the primary block.
# Run at the start of a task or when the user may have navigated elsewhere (skip if staying on the same spot).
pnpm diaflex context
```
With several Diaflex tabs open, commands go to the tab the user last clicked or typed in.
If `connectedTabs` is `0` or `pnpm dev` is not running, fall back to Section 4 (portable Markdown / `</>` drawer paste).

### Read pages and export Markdown
```bash
# List all pages, open panes, and block IDs/types
pnpm diaflex pages

# Read a specific page (omit argument to read the currently active page)
pnpm diaflex page
pnpm diaflex page "Visual Grammar"

# Export a page as plain portable Markdown
pnpm diaflex markdown "Visual Grammar"
```

### Visual Feedback: `render` (single block / PDF page) vs `screenshot` (live viewport)
Never ship a diagram or sketch blind. Use `render` by default for crisp, full-resolution inspection of a single diagram, sketch, or PDF page:
```bash
# Default: render the active diagram, sketch, or PDF page to PNG
pnpm diaflex render /tmp/diaflex-check.png

# Target a specific page, block, or PDF page number:
pnpm diaflex render /tmp/diaflex-check.png --page "CPU vs RAM" --block blk-12345678 --theme light
pnpm diaflex render /tmp/pdf-page.png --page "Paper Title" --pdf-page 3
```
Inspect the PNG visually. If any label overlaps a box or arrow, fix it immediately and re-render to verify.

Optionally, when you want to see the **exact live viewport** the user currently has open (all split panes, scroll positions, columns, prose, and open PDFs together):
```bash
# Full live Diaflex window as currently displayed:
pnpm diaflex screenshot /tmp/diaflex-screen.png

# Or just the active pane / panes without the sidebar:
pnpm diaflex screenshot /tmp/diaflex-pane.png --pane active
pnpm diaflex screenshot /tmp/diaflex-panes.png --no-sidebar
```

### Create or update content live in place (`pnpm diaflex cmd <action>`)

Pass JSON args inline or pipe them on stdin (recommended for multi-line Markdown/Mermaid/JSON):

```bash
# Create a new page with interleaved Markdown, Mermaid, and Excalidraw:
pnpm diaflex cmd createPage <<'JSON'
{
  "title": "CPU vs RAM",
  "parent": null,
  "newPane": true,
  "markdown": "How registers talk to main memory.\n\n<!-- sketch: Memory Hierarchy -->\n```excalidraw\n{\"elements\":[{\"id\":\"cpu\",\"type\":\"rectangle\",\"x\":60,\"y\":80,\"width\":170,\"height\":84,\"backgroundColor\":\"#a5d8ff\",\"label\":\"CPU\\nRegisters\"},{\"id\":\"ram\",\"type\":\"rectangle\",\"x\":410,\"y\":80,\"width\":170,\"height\":84,\"backgroundColor\":\"#b2f2bb\",\"label\":\"RAM\\nHeap + Stack\"},{\"type\":\"arrow\",\"start\":\"cpu\",\"end\":\"ram\",\"label\":\"load / store\"}]}\n```"
}
JSON

# Add or update a Markdown block:
pnpm diaflex cmd addMarkdown '{"pageRef":"CPU vs RAM","content":"## Key takeaway\nCache lines are 64 bytes."}'
pnpm diaflex cmd updateMarkdown '{"pageRef":"CPU vs RAM","blockId":"blk-...","content":"Updated text..."}'

# Create or update a Mermaid Diagram block in place:
pnpm diaflex cmd upsertDiagram <<'JSON'
{
  "pageRef": "CPU vs RAM",
  "title": "Cache Lookup Flow",
  "mermaid": "flowchart LR\n  req([\"CPU Read\"]) --> l1{\"L1 Hit?\"}\n  l1 -->|Yes| fast[\"1 ns\"]\n  l1 -.->|Miss| ram[(\"Main RAM\")]\n  %% @legend green Fast path\n  class fast green"
}
JSON

# Patch an existing Excalidraw Sketch IN PLACE (ALWAYS prefer this when modifying a user's sketch!):
pnpm diaflex cmd patchSketch <<'JSON'
{
  "pageRef": "CPU vs RAM",
  "blockId": "blk-...",
  "patch": {
    "update": [
      { "id": "cpu", "backgroundColor": "#ffec99", "label": "CPU Core 0" }
    ],
    "add": [
      { "id": "l1", "type": "ellipse", "x": 240, "y": 230, "width": 140, "height": 68, "backgroundColor": "#eebefa", "label": "L1 Cache" },
      { "type": "arrow", "start": "cpu", "end": "l1", "strokeStyle": "dashed" }
    ],
    "remove": []
  }
}
JSON
```

#### Sketch tabs (follow-up drawings inside one sketch)
A sketch block can hold several drawings as tabs: the main drawing plus follow-ups (e.g. a "Matmul" side explainer next to an "Overview"). Prefer a new tab over cramming a follow-up into the main canvas or adding another block when the user asks a follow-up about a drawing they are looking at. Pass `"tab": "<title or id>"` to `upsertSketch` / `patchSketch` / `addImageToSketch`: an unknown tab title creates that tab, and drawing into a tab makes it the visible one. The main tab's id is `main`.
```bash
pnpm diaflex cmd upsertSketch '{"pageRef":"Topic","blockId":"blk-...","tab":"Matmul","elements":[...]}'
pnpm diaflex cmd setSketchTab '{"pageRef":"Topic","blockId":"blk-...","tab":"Overview"}'
pnpm diaflex cmd renameSketchTab '{"pageRef":"Topic","blockId":"blk-...","tab":"main","title":"Overview"}'
pnpm diaflex cmd deleteSketchTab '{"pageRef":"Topic","blockId":"blk-...","tab":"Matmul"}'
pnpm diaflex render /tmp/tab.png --page "Topic" --block blk-... --tab Matmul
```
`render` without `--tab` renders the tab the user is looking at. `pnpm diaflex page` lists every tab with its compact source; `context` reports `activeTab`. In Markdown, tabs are extra ```excalidraw fences right after the main one, each preceded by `<!-- sketch-tab: Title -->` (and `<!-- sketch-main-tab: Title -->` names the main tab). In the UI: `+` in the sketch toolbar adds a tab, double-click a tab to rename, `[` / `]` switch tabs, `×` deletes (Cmd+Z undoes).

#### Other available live actions
- `upsertSketch`: `{ "pageRef": "...", "blockId?": "...", "title?": "...", "tab?": "...", "elements": [...] }`
- `renderBlock`: `{ "pageRef?": "...", "blockId?": "...", "tab?": "Matmul", "pdfPage?": 3, "theme?": "light" | "dark" }` (renders a diagram, sketch, OR PDF page to a PNG dataURL; `pnpm diaflex render /tmp/out.png --page "Paper Title" --pdf-page 3` saves it directly so you can visually inspect paper figures and equations)
- `openPdf`: `{ "path": "/abs/path/to/paper.pdf", "title?": "Paper Title", "parent?": "Folder", "newPane?": true }` (opens a local PDF file in a Diaflex PDF reader pane)
- `getPdfText`: `{ "pageRef": "Paper Title", "startPage?": 1, "endPage?": 5 }` (returns extracted text per page from an imported PDF; `pnpm diaflex context` also includes `currentPage`, `visiblePages`, `selectedText`, and `currentPageText` for any open PDF pane)
- `splitBlockIntoColumns`: `{ "pageRef": "...", "blockId": "blk-..." }` (wraps a block into column 1 and adds a new column 2 beside it)
- `unwrapColumns`: `{ "pageRef": "...", "blockId": "blk-..." }` (flattens a columns row back into stacked vertical blocks)
- `openPage`: `{ "ref": "Page Title", "newPane": true, "focusedBlockId": "blk-..." }`
- `closePane`: `{ "paneId?": "pane-..." }` (omit `paneId` to close the active pane)
- `renamePage`: `{ "ref": "Old Title", "title": "New Title" }`
- `movePage`: `{ "ref": "Page Title", "parent": "New Parent Title" }` (re-nests a page with its sub-pages; `"parent": null` makes it top-level)
- `deletePage`: `{ "ref": "Page Title" }`
- `deleteBlock`: `{ "pageRef": "Page Title", "blockId": "blk-..." }`
- `addImageToSketch`: `{ "pageRef": "...", "blockId": "...", "dataURL": "data:image/png;base64,...", "x": 80, "y": 80, "width": 360, "height": 240 }`
- `setEditMode`: `{ "editing": true }`

Direct HTTP endpoints (`http://localhost:5173/__diaflex/{health,context,pages,page,markdown,render,command}`) also remain available when calling directly from local HTTP clients.

---

## 2. Compact AI Excalidraw Format Reference

Never write verbose raw Excalidraw boilerplate (`seed`, `versionNonce`, `boundElements`, `containerId`, etc.). Diaflex's codec automatically hydrates compact skeleton JSON using Excalidraw's `convertToExcalidrawElements`:

- **Shapes:** `type` is `"rectangle"`, `"ellipse"`, or `"diamond"`.
  - Provide `id` (short semantic slug like `"api"`, `"db"`), `x`, `y`, `width`, `height`, and optional `label: "Text"` (or `label: { text, fontSize, strokeColor }`).
  - Pastel Excalidraw fills look best: `"#a5d8ff"` (blue), `"#b2f2bb"` (green), `"#ffec99"` (yellow), `"#ffd8a8"` (orange), `"#ffc9c9"` (red), `"#eebefa"` (purple), `"#e9ecef"` (gray).
  - Use `strokeStyle: "dashed"` for external/optional boundaries, `strokeWidth: 2` (or `4` for emphasis), `roughness: 1` (hand-drawn) or `0` (crisp).
- **Arrows & Lines:** `type: "arrow"` or `"line"`.
  - Bind cleanly by ID: `"start": "box_a", "end": "box_b"` (or `{ "id": "box_a" }`). Diaflex automatically computes edge-to-edge points and bindings!
  - Add `"label": "HTTP POST"` for centered arrow labels.
  - For standalone/unbound arrows, pass `x`, `y`, and `points: [[0, 0], [dx, dy]]`.
- **Standalone Text:** `{ "id": "t1", "type": "text", "x": 100, "y": 40, "text": "Title", "fontSize": 24 }`.
- **Frames (grouping boxes):** `{ "id": "f1", "type": "frame", "name": "Cluster", "children": ["box_a", "box_b"] }`.
- **Diaflex page links on any element:** Set `"link": "[[Target Page]]"` or `"link": "diaflex://pg-id"`. Clicking the link in Excalidraw opens that Diaflex page!
- **Layout hygiene (critical to prevent overlapping text):**
  - Unlabeled arrows need at least **70–90 px** gap between connected shapes.
  - **Labeled arrows** need at least **140–180 px** gap between connected shapes (roughly `label.length * 10 + 70 px`), OR place the arrow vertically / use a short 1-word label so the label never collides with adjacent boxes!
  - Always size boxes generously for multi-line labels (~12 px per character width + 36 px horizontal padding, ~26 px per line + 28 px vertical padding).
  - Always visually verify the rendered PNG via `pnpm diaflex render` before telling the user it's done.
- **More shapes than boxes:** a `line` with several `points` and a `backgroundColor` is a filled polygon (bands, areas, blobs); elements also take `opacity` (0 to 100) and `angle` (radians); `freedraw` works for hand strokes. See `src/utils/sketchCodec.ts` for everything the codec accepts.
- **Font and label gotchas:** the hand-drawn font runs wider than the rule of thumb above, so leave extra room after titles. An arrow `label` is drawn on top of the line and strikes through it: for a caption next to an arrow, use a separate small `text` element beside it. Multi-point arrows with `roundness` come out as S-wiggles, so prefer straight arrows (offset them if they would overlap).
- **Tabs:** drawing into a tab makes it the visible one; when you draw several tabs, finish with `setSketchTab` on the tab the user should see first.

---

## 3. Diaflex Mermaid Conventions (for `diagram` blocks)

- Use `flowchart LR` or `flowchart TD` with semantic shapes: `["Process"]`, `("Activity")`, `(["Start/End"])`, `[["Subprocess"]]`, `[("Data Store")]`, `{"Decision?"}`, `[/"Input"/]`, `[\"Output\"\]`.
- Attach Diaflex directives as standard Mermaid comments:
  - `%% @legend <color> <meaning>` (colors: `gray`, `blue`, `teal`, `green`, `yellow`, `orange`, `red`, `purple`)
  - `%% @drill <node_or_sg_id> <Target Page Title>`
  - `%% @pos <node_id> <x>,<y> <w>x<h>` (optional; omit to let Diaflex auto-layout)

---

## 4. Fallback When Dev Server Is Not Connected

If the user is not running `pnpm dev` (or asks for snippets in chat):
- Output standard Markdown with ` ```mermaid ` fences for flowcharts and ` ```excalidraw ` fences (using Compact AI JSON) for sketches. Pasting into any Diaflex text block turns both into live blocks when leaving the block.
- To update an existing sketch in place without the dev bridge, give the user a compact `{ "add": [...], "update": [...], "remove": [...] }` JSON patch they can paste into the sketch's `</>` **Excalidraw Source** drawer and apply with `Cmd+Enter`.

---

## 5. Capture notes: what the user asks from inside the app

In the app the user presses **Space** (outside text fields) to capture: highlighted text goes straight to a small Ask box; with no selection they **click pieces** (a list item, paragraph, diagram node, sketch box, PDF line) or drag areas, as many as they like (numbered 1..N), optionally draw pen/arrow/box marks, and then ask. Each capture is a **note** stored on disk in `.diaflex-data/notes/` (`<id>.json` + `<id>.png` with their marks burned in), so every agent (Claude Code, Codex, Antigravity, plain shells) sees the same queue, with or without the dev server. **N** opens the queue panel, where the user can send several notes at once.

- **Queue** (Cmd+Enter): status `queued`. Do not act on these unless the user asks ("answer my notes").
- **Send** (Enter, double-clicking an intent chip, or "Send all" / a selection in the queue panel): status `sent`, waiting for an agent.

```bash
pnpm diaflex inbox            # claim everything sent to AI and print it (marks it `working`)
pnpm diaflex inbox --peek     # look without claiming
pnpm diaflex notes [--all]    # the whole queue; `pnpm diaflex note <id>` for one note in full
pnpm diaflex note <id> --source  # full source (Markdown, Mermaid, or the sketch tab's elements) of the block(s) the note touches
pnpm diaflex done <id...> --page "<page title>" --block <blockId> [--tab <tab>] --summary "<one line>"
pnpm diaflex requeue <id...>  # give a note back to the queue for later
```

Each note gives `question` (verbatim, may be empty: then explain what was captured), `image` (absolute PNG path: **open it**, it shows exactly what they framed and circled), `text` (highlighted or picked text), `pickedId` (clicked diagram node/edge or sketch element id), `parts` (when they picked 2+ pieces: each with `n`, `image`, `text`, `pickedId`; the question may say "1" or "3"), `where` (page, block id/type/title, sketch tab, PDF page, selected node or element ids, other blocks the region touched) and `intent`:

| intent | where the answer goes |
| --- | --- |
| `auto` | Your call: pick the form (sketch, diagram, prose) and place that best fits the question. Prefer in place, right where they looked. |
| `draw/extend` | `patchSketch` the same sketch tab (or extend the same diagram), adding to what is there. |
| `draw/redraw` | A clearer version of the same picture in a new sketch tab (e.g. "Redraw"). |
| `draw/reframe` | Same idea from a different perspective or metaphor, in a new sketch tab. |
| `draw/new-tab` | A follow-up drawing in a new tab of that sketch (or a new sketch block below a diagram/text). |
| `diagram` | Answer with a Mermaid diagram. `diagram/extend` updates the captured diagram; `redraw`, `reframe` and `new-tab` add a new diagram block right after the captured block. |
| `write/below` | `addMarkdown` with `afterBlockId` set to the captured block. |
| `write/concise` | 2 to 5 sentences of Markdown right below the block. |
| `write/new-page` | `createPage` as a child of the note's page, then answer there. |

Context is layered, lean first: start from the picks and text; open `layers.fullScreen` (the whole window with the picks outlined and numbered) only when the surroundings matter; run `layers.source` (`pnpm diaflex note <id> --source`) when you will edit or extend that block.

Batch `mode` (when the user sends several notes together): `each` = answer every note as its intent says; `overview` = ONE new top-level page that explains them all together (a section per note, `[[links]]` back to the source pages); `concise` = one short page or section with a few sentences per note, so the user can pick which to expand next (they will send those again with a bigger intent).

After answering a note, always run `pnpm diaflex done` with where the answer is, so the app can show "Answer ready" with a jump link. Keep the answer in Diaflex; reply in chat with one line at most.

### Listening for "Send to AI" without polling

`pnpm diaflex wait` blocks at zero cost (it only watches local files) until the user sends a note, then claims it, prints it and exits. Start it as a **background** command when you are working live with the user in Diaflex:

- **Claude Code:** run `pnpm diaflex wait` with `run_in_background: true`. When the user hits Send the command exits and you are woken with the note. Answer it, then start `pnpm diaflex wait` in the background again. The repo's `.claude/settings.json` Stop hook enforces this: once a session has listened, it will not let the turn end while the listener is down, and a UserPromptSubmit hook mentions unclaimed sent notes on every prompt. `pnpm diaflex unlisten` opts the session out.
- **Agents without background wake-ups** (Codex, Antigravity, others): run `pnpm diaflex inbox` at the start of each turn while working in Diaflex, and whenever the user mentions their notes or questions. It is a cheap local file read.
