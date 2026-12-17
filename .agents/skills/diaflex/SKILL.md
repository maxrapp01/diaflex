---
name: diaflex
description: >-
  Work live with the user inside Diaflex, a personal learning workspace combining Markdown prose,
  Mermaid flowcharts and sequences with drill-down pages, Excalidraw sketches and interactive 3D scenes.
  Use whenever the user asks to create, read, explain, or update notes, diagrams, or Excalidraw
  sketches in Diaflex, or mentions their captured notes or questions.
---

# Collaborating Live with the User in Diaflex

## Live sessions and listening are opt-in

Help the user in Diaflex with the commands below whenever they ask. Do **not** start the note listener (`pnpm diaflex wait`) on your own: only when the user runs `/listen` (`.agents/skills/listen/SKILL.md`) or asks you to listen for their notes. Commands go to the Diaflex tab the user last clicked in.


> **Style rule:** Never use em-dashes (U+2014) in prose, titles, diagram labels, or sketch text. Use commas, colons, parentheses, or plain sentences instead.

**Folders are pages.** Every page can hold sub-pages (Notion style). When the user says "folder", "directory" or "dir", they mean a **top-level page** (`createPage` with `"parent": null`), shown with a folder icon once it has sub-pages. A folder page is the **index** of its topic: a short intro plus `[[links]]` to its sub-pages (and a map diagram or sketch when it helps). New pages about that topic go under it (`"parent": "<folder title>"`), and the index is updated when you add one.

Diaflex organizes learning notes into a tree of **Pages**, where each page is a sequence of five
interleaved block types:

| Block type | Best used for | Source format |
| --- | --- | --- |
| `markdown` | Explanations, formulas, code snippets, tables, `[[Page Title]]` wiki links | Standard Markdown |
| `diagram` | Structured architectures, pipelines, state machines, drill-down maps | Mermaid `flowchart` + Diaflex `%% @...` directives |
| `sketch` | Freeform Excalidraw whiteboards: spatial intuition, memory layouts, timelines, math/geometry sketches, annotated screenshots/images | Compact AI Excalidraw JSON (`elements` / `{ add, update, remove }` patches) |
| `scene` | Interactive 3D geometry, tensors, paths and surfaces | Declarative scene JSON |
| `columns` | Side-by-side 2 or 3 column rows holding any mix of Markdown, Diagrams, and Sketches (auto-stacks in narrow split panes) | `<!-- columns: 50,50 --> ... <!-- col --> ... <!-- /columns -->` |

**Pick the lightest canvas that carries the idea.** A diagram shows structure and flow. A sketch shows a picture, a metaphor or one worked example, and is enough for most things. 3D is the exception and can be a bit much. Use it when the user asks for it, or when the idea is spatial and the motion is the point, as with gradient descent across a loss surface or which axis a tensor is split along. If a flat drawing says it, draw it flat. A 3D scene usually works best as a close-up. Nest it under the diagram node or sketch shape it explains (`%% @drill`, a sketch `link` or a 3D object's `drillDownPageId` all work in both directions), or add it as a sibling tab, and say in one sentence what to vary and what to watch.

For questions about an interactive 3D scene, use the Space capture’s `liveScene` or read `pnpm diaflex context --brief` and match the pane, block and tab. The live camera, frame, slider values, selection and object transforms can differ from the saved scene. Use `listScenePresets`, `saveScenePreset` and `insertScenePreset` for reusable objects in the connected browser. See `src/scene/README.md` for examples.

**Diagrams, sketches and 3D scenes can share a tab strip.** For a new tab use `cmd addTab` with the existing block ID. See Mixed canvas tabs below.

**Before drawing a sketch,** read the `diaflex-drawing` skill (`.agents/skills/diaflex-drawing/SKILL.md`): which kind of picture fits, variety rules and the user's learned taste.

**Rule of thumb:** Use a `diagram` when the topic is a directed graph of boxes and flows (especially when nodes should drill down into subpages). Use a `sketch` when freeform layout, spatial grouping, custom annotations, or pasted images explain the concept better.

---

## 1. Live In-Place Mode (Preferred when `pnpm dev` is running)

Use Node 24 and pnpm 10 in the reader's checkout. See [README.md](../../../README.md) for first setup. The only required agent capability for live edits is running local commands. Any tool can read these instructions as Markdown. Commands use `.diaflex-bridge/` in this checkout, so no HTTP access is needed from the agent. Keep one dev server per checkout.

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
Health returns `result.url` and `result.connectedTabs`. Use the reported URL even when the default port is busy. If no tab is connected, help the reader open that URL or use Section 4 for pasteable Markdown. Never claim a live edit unless you verified it.

### First lesson from any terminal

Write a UTF-8 Markdown file in a temporary directory, including fenced `mermaid` blocks for diagrams. Use `pnpm diaflex create --title "My lesson" --file path.md` or pipe the Markdown into the same command without `--file`. Add `--parent pg-...` to nest it. This creates a page every time. For revisions, read it back and use `edit` or the patch actions below. A working example is [checkout.md](../../../examples/checkout.md).

Use `node scripts/diaflex.mjs` or `pnpm --silent diaflex` for scripts. Check the exit status and `ok`, then read `result.pageId` and `result.blockIds` from creation. Some helpers like `check`, `tree` and `render` put fields at the top level. Inspect `problems` and `warnings` even on success. If a command times out, check what was saved before retrying. When your tool cannot inspect a PNG, provide the output path and state that visual checks are outstanding.

### Mappings

Use **Overview** in the pane header on Mappings or any nested page, including a focused diagram. The direct link is [Mappings overview](http://localhost:5173/#mappings) on the default dev server. Drag to pan, scroll to zoom, click to trace connections or double-click to focus. Press **/** to find a concept and **Enter** to jump to it. The details panel opens the original diagram tab or linked page. **0** fits the graph from the canvas. **Esc** clears search or selection, then returns to the same panes.

The overview reads every diagram tab in the Mappings tree, including columns, and updates automatically as diagrams change. Solid lines show diagram edges, dotted lines show group membership and dashed lines connect nested entries. Links to lessons outside Mappings open the lesson without importing its diagrams. Keep authoring the small index and nested diagrams below. There is no second graph to maintain.

For “map this” or **Diagram → Mappings** (`diagram/map`, also older `write/map` captures), map the selected term even when the prompt is blank. The purpose is to tie a tool or term to the core concept it really is: core concepts carry the structure, and tools or products hang off them as examples. Use normal pages, Markdown and editable Mermaid diagrams. Keep Notes separate.

1. Run `pnpm diaflex mappings` to see page and block IDs. Use `pnpm diaflex page <id>` to inspect nearby diagrams for the term and synonyms. Check Archive and Trash before recreating a missing root.
2. Keep **one overview** on the pinned page. While there is just one subject its diagram can be the overview. Once there are several, give each a branch into its own diagram. Extend the closest diagram with short, named relationships. Keep the example and sources there. Never repeat the child diagram under the overview.
3. Give each concept one home. Follow Storage → Parallel file system → 3FS. Storage can also link directly to the same 3FS page as an example. Use the existing page ID for cross-links to lessons or other subjects. Preserve the reader’s edits and verify every route before retiring a redundant block. Check block links in the workspace and capture history first.
4. Use the native links below, render every changed canvas and inspect the PNGs. For captures, record the most relevant destination with `pnpm diaflex done <noteId> --page-id <id> --block <id> --tab <id>`.

### Notes ("add to notes")

1. `pnpm diaflex notes-index` prints the Notes page ID, the next number and one line per note (title, ID, index cue). Scan it for the same idea under another name; update that page instead of adding a duplicate.
2. `pnpm diaflex add-note --title "Primary and replicas · Who accepts writes?" --cue "One copy takes writes, the others follow." < note.md` numbers the title, creates the child in the background, appends one bullet `- [[pg-...|15. Primary and replicas]] · cue` to the index and reads both back. `--short` sets the index label (default: the title before ` · `). `--dry-run` writes nothing. It refuses with `DUPLICATE`, `EMPTY_BODY`, `NO_INDEX` or `NO_NOTES_PAGE` and warns about unresolved `[[...]]` links, em-dashes and similar notes. Fix warnings with `edit` on the new page.

### Link the actual concept

- For depth, reuse an existing page or create a child under the page being explained. For a visual link to open in focus, put a **top-level diagram, sketch or 3D scene first** on its destination page. Start with the concept or example from the parent, then place prose and sources below. A text block or columns first gives a full-page destination. Use a sibling tab for an alternate view.
- Read `pnpm diaflex tab <tabId> --page <pageId> --block <blockId>`, then `pnpm diaflex edit --page <pageId> --block <blockId> --tab <tabId> --append "%% @drill Shared pg-..."` with the exact node or **subgraph** ID and an existing destination page ID. It keeps every other line and warns about a missing node or page. The sidebar parent and a Markdown link alone do not attach the branch to the diagram.
- To reorder an existing target without changing block IDs, use `pnpm diaflex cmd moveBlock '{"pageRef":"pg-...","blockId":"blk-...","direction":"up"}'` for one top-level step. Read the resulting order. For a sketch element, patch its `link` to `diaflex://pg-...`. For a 3D object, preserve the scene and set the object’s `drillDownPageId` to the page ID. For a capture requesting Nest, use the capture command in section 5.
- Resolve warnings immediately. `pnpm diaflex check <parentPageId>` lists every drill with whether its target opens a canvas in focus or the full page, plus unresolved links, drills on missing nodes, em-dashes and children missing from an `## Index`. Check the child content. For example, a parent diagram with `%% @drill FS pg-...` should land on the read path for the same file shown on the parent. Render both changed canvases. Static images alone cannot test a link.
- In View, double-click a linked diagram node or a group’s title or empty background, or click the corner icon once. Diagram badges show the destination. Branches open a diagram, a pen opens a sketch, a cube opens a 3D scene and ↘ opens a whole page. On a sketch, double-click the linked shape or click its matching corner icon. In 3D click a linked object. Use **Diagram path** in the header to return along the route and **Context** to inspect nested canvases. Ordinary page links stay on the canvas. Click the current breadcrumb in the header to read the full page. Pin the **pane** with F to keep an overview visible while exploring, or Cmd/Ctrl-click a branch for a split.
- With both panes visible, hover the source node, group or linked sketch shape, or the child pane’s header or edges. Matching numbers and solid outlines trace the connection. The reading area stays quiet. Click the ↖ source label to return to the source block. An offscreen source can show a directional cue with **Back to reading**. Test navigation in a private copy without the live bridge. Never rearrange the reader’s panes to check a link.

### Read pages and export Markdown
```bash
# Page tree as "title [id]" lines (whole workspace, or one subtree with parentId and the next number)
pnpm diaflex tree
pnpm diaflex tree pg-... --depth 0

# Verify a page after writing: links, drills, parent, em-dashes, children missing from the index
pnpm diaflex check pg-... --parent pg-...

# All pages with block summaries (large; prefer tree)
pnpm diaflex pages

# Read a specific page (omit argument to read the currently active page)
pnpm diaflex page
pnpm diaflex page "Visual Grammar"

# Export a page as plain portable Markdown (raw text; add --json for {ok, markdown})
pnpm diaflex markdown "Visual Grammar"
```

### Small edits without resending a block

`pnpm diaflex edit --page pg-... --block blk-... [--tab <id>] --old "<exact text>" --new "<text>"` replaces one fragment of a Markdown block or a diagram tab (default `main`), and `--append "<line>"` adds a line at the end. It refuses with `NOT_FOUND`, `AMBIGUOUS`, `NOT_TEXT` (sketch or scene: use `patchSketch` or `patchScene`), reads the result back and warns about em-dashes, unresolved links and drills on missing nodes. `--new ""` deletes, `-` reads stdin, `--dry-run` writes nothing. Values may start with `--`, so Mermaid edges work.

A numbered child of any index page (a Markdown block with `## Index`, like Study 3): `pnpm diaflex add-page --parent pg-... --title "..." --cue "..." < page.md`. It works like `add-note` below, same flags and refusals.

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

Keep the reader where they are. Store the page, block and tab IDs when you start, since the reader can move on while you work. Bridge writes and `createPage` update live in the background. Only when asked to show the result, use `"reveal": true` or `"newPane": true` on creation, or explicitly invoke `openPage` or `setTab`.

Pass JSON args inline or pipe them on stdin (recommended for multi-line Markdown/Mermaid/JSON):

```bash
# Create a new page with interleaved Markdown, Mermaid, and Excalidraw:
pnpm diaflex cmd createPage <<'JSON'
{
  "title": "CPU vs RAM",
  "parent": null,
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

#### Mixed canvas tabs

A diagram, sketch or scene can be the first tab. When the user says "add a drawing tab", keep the current block ID, including on Mermaid diagrams. Use `addTab` so a duplicate title fails safely. For a follow-up on plain text, add a canvas block after the text.

```bash
pnpm diaflex context --brief       # primaryBlock.id, pageId, activeTab, activeTabType, sibling tabs
pnpm diaflex tabs                  # list the current canvas without reading all drawings
pnpm diaflex tab main              # read a tab by id or title without switching
pnpm diaflex tab "Detail" --page "Topic" --block blk-...
pnpm diaflex cmd addTab '{"pageRef":"Topic","blockId":"blk-...","type":"sketch","title":"Detail","elements":[{"type":"text","x":0,"y":0,"text":"Zoom in"}]}'
pnpm diaflex cmd addTab '{"pageRef":"Topic","blockId":"blk-...","type":"diagram","title":"Flow","mermaid":"flowchart LR\n A --> B"}'
pnpm diaflex cmd setTab '{"pageRef":"Topic","blockId":"blk-...","tab":"main"}'
pnpm diaflex cmd renameTab '{"pageRef":"Topic","blockId":"blk-...","tab":"Detail","title":"Close-up"}'
pnpm diaflex render /tmp/diaflex-check.png --page "Topic" --block blk-... --tab "Close-up"
```

- `tabs`, `tab` and `cmd addTab` return a local `url` for opening that exact tab. Link it when handing a drawing back to the user.
- `context` includes the active tab's source. `page` returns all tab sources, with `type` on each. On a multi-tab block the outer `type` in `page` is the main type. Prefer stable tab IDs for edits. An unqualified write targets `main`, while an unqualified render uses the visible tab.
- To edit, pass `pageRef`, `blockId` and `tab` to `patchSketch`, `upsertSketch` or `upsertDiagram`. An unknown tab title creates a tab. An existing tab of the other type is protected. `addImageToSketch` needs an existing sketch tab. Writes preserve the visible tab. Render and inspect each changed tab by ID.
- `deleteTab` takes the same arguments as `setTab`. Deleting main promotes the next tab. The older `setSketchTab`, `renameSketchTab` and `deleteSketchTab` commands remain aliases. To jump to a specific canvas, use `openPage` with `ref`, `focusedBlockId` and `tab`.
- In the UI use Add (More in narrow panes). Columns also offer pen-plus and flowchart-plus while editing. Double-click a tab to rename, press `[` or `]` in View mode to switch, or use × to remove a follow-up. Drag a sidebar page into the pane grid to open it alongside the current page. The preview shows the drop location. Empty panes are used first, up to four panes.
- In portable Markdown put the fences together. Prefix extra Mermaid fences with `<!-- diagram-tab: Flow -->` and extra Excalidraw fences with `<!-- sketch-tab: Detail -->`. Use `<!-- diagram-main-tab: Overview -->` or `<!-- sketch-main-tab: Overview -->` before the first fence to name the first tab separately.

#### Interactive 3D scenes

Use 3D where rotating the view, changing an input or stepping through motion explains something. See `src/scene/README.md` and `src/scene/examples/*.json`. Use `cmd addTab` with `"type":"scene"` and a `scene` document for a new tab. Use `cmd upsertScene` without blockId and tab for a new block. To edit a 3D tab that exists, use `cmd patchScene` with pageRef, blockId, tab and a `patch` of `update`, `add`, `remove` and `sliders`. It keeps everything it does not name, including what the reader moved since you read the tab. `upsertScene` with blockId and tab replaces the whole scene. A `scene` Markdown fence holds the same document. For a follow-up tab use `<!-- scene-tab: Title -->` directly before the fence.

```sh
pnpm diaflex cmd addTab '{"pageRef":"pg-...","blockId":"blk-...","title":"Shards","type":"scene","scene":{"objects":[{"id":"a","type":"tensor","shape":[4,3,2],"label":"24 values"}]}}'
```

Use stable IDs and drillDownPageId to link objects. Read before editing and preserve existing camera, links, slider values and user changes. A write that would not draw is refused with the object and the fix named. Render and inspect the saved view with `--page`, `--block` and `--tab`. For a timeline, sliders or anything one object could hide, render a sheet with `--frame 0,4,9`, `--view saved,top` (or `all`) and `--set rate=0.5`. `--live` draws the reader's current camera and step. Leave the visible tab unchanged.

Beyond shapes, a scene can color tensor cells (`highlight`), see through an object (`opacity`, or a `wireframe` box), show an object from a step or slider value (`visible`: `"t >= 3"`), join two objects with an arrow that follows them (`from` and `to` on a vector), and keep a path whole on a timeline (`reveal`: false). Leave `camera` out to frame the whole scene. Page + images and Tree exports reference local PNGs. Page .md embeds PNG data URLs for 3D. Copy .md, the CLI and JSON Backup keep editable source.

#### Reuse library drawings

During `pnpm dev`, the canvas Library and CLI share `.diaflex-data/libraries/shared.excalidrawlib` on this server. It is local, Git-ignored and independent of page exports. Existing browser items merge automatically when that browser first accesses the library. Standalone builds use browser IndexedDB. Library **+** saves the selected shapes, while **Import library** adds a pack.

Search by name, pack, ID, text or shape type. For unlabeled items, inspect likely previews. If nothing fits, draw it yourself or browse the [official catalog](https://libraries.excalidraw.com/). Copy its `source` from the catalog results. Check names with `--list` before importing just the items needed. Omit `--items` for the whole pack, or pass a local `./file.excalidrawlib`. Imports merge and skip duplicates. Credit the pack author near the demo when appropriate.

```bash
pnpm diaflex library server
pnpm diaflex catalog network
pnpm diaflex import-library dwelle/network-topology-icons.excalidrawlib --list
pnpm diaflex import-library dwelle/network-topology-icons.excalidrawlib --items 'Server,Client'
pnpm diaflex library server
pnpm diaflex preview <itemId> /tmp/item.png
pnpm diaflex cmd insertLibrary '{"id":"<itemId>","pageRef":"pg-...","blockId":"blk-...","tab":"main","x":40,"y":50}'
```

Open the preview PNG and check the returned scene size. Use an existing sketch tab, creating a blank one with `addTab` if needed. Each insert places the top left of an editable copy at x,y and returns fresh element IDs and dimensions. Reuse these IDs in `patchSketch` to connect two inserted shapes. Render and inspect the resulting tab. The saved library items stay unchanged.

#### Inline drawings

For a tiny picture that belongs in a sentence, put a single compact array in a Markdown block as shown here. Keep normal Excalidraw fences for full canvases, tabs and complex scenes.

```text
The last dot !`sketch [{"type":"ellipse","x":0,"y":0,"width":32,"height":32,"backgroundColor":"#a5d8ff"},{"type":"ellipse","x":44,"y":0,"width":32,"height":32,"backgroundColor":"#ffec99"}]` is yellow.
```

Use `pnpm diaflex render /tmp/inline.png --page pg-... --block blk-... --inline 1` for the first inline drawing in a Markdown block. Count from one. The Markdown editor's Sketch button inserts an empty slot. Click the rendered sketch to enlarge or edit it. Save returns to the paragraph. Use the regular canvas for images or detailed styling.

#### Compose the explanation

- Start from the question the reader is trying to answer. A good diagram shows structure. A sentence should tell them what would be hard to infer, such as why one branch wins. Avoid narrating every box. If words alone answer the question, use them.
- Use one worked case across iterations. For example, keep the same order, receipt and score as you drill down. On the child page, briefly identify which parent step you're unpacking, then show what happens inside. For deeper explanations, change one input to show a boundary case. If the reader says they still don't get it, address the gap instead of appending a longer version.
- When the visual and example need to be read together, start with equal widths unless the user requests a different split. For a new page use `<!-- columns: 50,50 -->`, the picture, `<!-- col -->`, the example, then `<!-- /columns -->` on separate lines. For an existing top-level picture, keep its ID and use the command below. It returns the new Markdown `blockId`. Update that block for follow-ups. For wide graphs, use a short caption below. Respect explicit placement.
- A different perspective goes in a tab. A self-contained deeper topic goes on a nested page. Use an overlay only if drawing directly on this graph clarifies the question, such as marking the path a single order took.

```bash
pnpm diaflex cmd splitBlockIntoColumns '{"pageRef":"pg-...","blockId":"blk-...","content":"The book earned two points. Express shipping missed the last point."}'
pnpm diaflex tab main --page pg-... --block blk-...
pnpm diaflex cmd setOverlay '{"pageRef":"pg-...","blockId":"blk-...","tab":"main","anchor":"Checks","elements":[{"type":"ellipse","x":-14,"y":-12,"width":144,"height":82,"strokeColor":"#e67700"}]}'
```

**Drawings on diagrams.** Read the captured tab by ID and check its `@pos` or `@sg` dimensions. Each `@overlay` group follows one node or subgraph by stable ID. Coordinates start at that object's top left, even after a move. Use compact Excalidraw shapes, lines, arrows, text and freedraw without links or files. `setOverlay` replaces only that anchor's group. Include the old elements you want to keep. An empty elements array clears that group. Inspect the usual render (drawing included), and use `--clean` for the underlying diagram. Leave labels and links legible. Never switch tabs to verify. Use a separate drawing tab for a full scene.

**Exports.** Page + images (.zip) is a reading copy with one Markdown file, Mermaid for plain diagrams and PNG files for drawings and annotated diagrams. Extract it together with its assets. Use the source Markdown or JSON backup to keep editable data.

#### Other available live actions
- `upsertSketch`: `{ "pageRef": "...", "blockId?": "...", "title?": "...", "tab?": "...", "elements": [...] }`
- `renderBlock`: `{ "pageRef?": "...", "blockId?": "...", "tab?": "Matmul", "pdfPage?": 3, "theme?": "light" | "dark" }` (renders a diagram, sketch, OR PDF page to a PNG dataURL; `pnpm diaflex render /tmp/out.png --page "Paper Title" --pdf-page 3` saves it directly so you can visually inspect paper figures and equations)
- `openPdf`: `{ "path": "/abs/path/to/paper.pdf", "title?": "Paper Title", "parent?": "Folder", "newPane?": true }` (opens a local PDF file in a Diaflex PDF reader pane)
- `getPdfText`: `{ "pageRef": "Paper Title", "startPage?": 1, "endPage?": 5 }` (returns extracted text per page from an imported PDF; `pnpm diaflex context` also includes `currentPage`, `visiblePages`, `selectedText`, and `currentPageText` for any open PDF pane)
- `splitBlockIntoColumns`: `{ "pageRef": "...", "blockId": "blk-..." }` (wraps a top-level block in two columns, leaving the right side empty unless `content` supplies Markdown, in which case the new text block ID is returned)
- `unwrapColumns`: `{ "pageRef": "...", "blockId": "blk-..." }` (flattens a columns row back into stacked vertical blocks)
- `openPage`: `{ "ref": "Page Title", "newPane": true, "focusedBlockId": "blk-..." }`
- `closePane`: `{ "paneId?": "pane-..." }` (omit `paneId` to close the active pane)
- `renamePage`: `{ "ref": "Old Title", "title": "New Title" }`
- `movePage`: `{ "ref": "Page Title", "parent": "New Parent Title" }` (re-nests a page with its sub-pages; `"parent": null` makes it top-level)
- `deletePage`: `{ "ref": "Page Title" }` moves the page and its active descendants to Trash for 30 days. Restore via the sidebar. Archive keeps a branch indefinitely. Restore separately archived parents first.
- `deleteBlock`: `{ "pageRef": "Page Title", "blockId": "blk-..." }`
- `addImageToSketch`: `{ "pageRef": "...", "blockId": "...", "dataURL": "data:image/png;base64,...", "x": 80, "y": 80, "width": 360, "height": 240 }`
- `setEditMode`: `{ "editing": true }`

Local HTTP clients can use `GET /__diaflex/health` and `POST /__diaflex/command` on the printed server URL with `Content-Type: application/json` and a body like `{"action":"getContext","args":{"brief":true}}`. The CLI uses HTTP only when you explicitly set `DIAFLEX_URL` to that local origin. Capture files, inbox and listener commands always use this checkout's disk queue. Avoid mixing checkouts.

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
- **Diaflex page links on any element:** Set `"link": "[[Target Page]]"` or `"link": "diaflex://pg-id"`. In View use the shape’s ↘. Cmd/Ctrl-click the arrow to open beside it.
- **Layout hygiene (critical to prevent overlapping text):**
  - Unlabeled arrows need at least **70–90 px** gap between connected shapes.
  - **Labeled arrows** need at least **140–180 px** gap between connected shapes (roughly `label.length * 10 + 70 px`), OR place the arrow vertically / use a short 1-word label so the label never collides with adjacent boxes!
  - Always size boxes generously for multi-line labels (~12 px per character width + 36 px horizontal padding, ~26 px per line + 28 px vertical padding).
  - Always visually verify the rendered PNG via `pnpm diaflex render` before telling the user it's done.
- **More shapes than boxes:** a `line` with several `points` and a `backgroundColor` is a filled polygon (bands, areas, blobs); elements also take `opacity` (0 to 100) and `angle` (radians); `freedraw` works for hand strokes. See `src/utils/sketchCodec.ts` for everything the codec accepts.
- **Font and label gotchas:** the hand-drawn font runs wider than the rule of thumb above, so leave extra room after titles. An arrow `label` is drawn on top of the line and strikes through it: for a caption next to an arrow, use a separate small `text` element beside it. Multi-point arrows with `roundness` come out as S-wiggles, so prefer straight arrows (offset them if they would overlap).
- **Tabs:** render the answer with `--page`, `--block` and `--tab`. Return a link to the answer without changing the visible tab.

---

## 3. Diaflex Mermaid Conventions (for `diagram` blocks)

For **who does what**, use lanes. LR and RL place responsibility in rows, TD and BT in columns. In Edit, select steps, choose Add → Swimlane and run Auto-layout. A person is an actor. Use a separate start shape only when the starting state matters.

```mermaid
flowchart LR
  subgraph staff ["Employee"]
    U["Sam"]
  end
  subgraph help ["Assistant"]
    A["Find policy"] --> B["Cite section"]
  end
  U --> A
  %% @actor U
  %% @lane staff
  %% @lane help
```

For **who calls whom, in what order**, use a native sequence diagram. In an empty diagram choose Edit → Add → Sequence diagram. Select an arrow to move a message Earlier or Later. Layout → Number messages toggles numbering.

```mermaid
sequenceDiagram
  autonumber
  actor U as Sam
  participant A as Assistant
  participant I as Policy index
  U->>A: Can I expense a taxi?
  A->>I: Find rules Sam may read
  I-->>A: Travel policy, section 4
  A-->>U: Yes after 9 pm (section 4)
```

Use one statement per line and simple letter-led IDs with letters, digits or underscores. The supported [Mermaid sequence](https://mermaid.js.org/syntax/sequenceDiagram.html) subset includes the statements above, self messages and lines without arrowheads (`->`, `-->`). Use `%% @participantColor A teal` for color and `%% @drill A pg-...` for a clickable participant. Avoid loops, notes and activation syntax. A fenced import with unsupported sequence statements stays as text.

- Use `flowchart LR` or `flowchart TD` with semantic shapes: `["Process"]`, `("Activity")`, `(["Start/End"])`, `[["Subprocess"]]`, `[("Data Store")]`, `{"Decision?"}`, `[/"Input"/]`, `[\"Output\"\]`.
- Attach Diaflex directives as standard Mermaid comments:
  - `%% @legend <color> <meaning>` (colors: `gray`, `blue`, `teal`, `green`, `yellow`, `orange`, `red`, `purple`)
  - `%% @drill <node_or_subgraph_id> <target_page_id>`
  - `%% @pos <node_id> <x>,<y> <w>x<h>` (optional; omit to let Diaflex auto-layout)

---

## 4. Fallback When Dev Server Is Not Connected

If the user is not running `pnpm dev` (or asks for snippets in chat):
- Output standard Markdown with ` ```mermaid ` fences for flowcharts and sequences and ` ```excalidraw ` fences (using Compact AI JSON) for sketches. Pasting into any Diaflex text block turns both into live blocks when leaving the block.
- To update an existing sketch in place without the dev bridge, give the user a compact `{ "add": [...], "update": [...], "remove": [...] }` JSON patch they can paste into the sketch's `</>` **Excalidraw Source** drawer and apply with `Cmd+Enter`.

---

## 5. Capture notes: what the user asks from inside the app

In the app the user presses **Space** (outside text fields) to capture: highlighted text goes straight to a small Ask box; with no selection they **click pieces** (a list item, paragraph, diagram node, sketch box, PDF line) or drag areas, as many as they like (numbered 1..N), optionally draw pen/arrow/box marks, and then ask. Each capture is a **note** stored on disk in `.diaflex-data/notes/` (`<id>.json` + `<id>.png` with their marks burned in), so every agent (Claude Code, Codex, Antigravity, plain shells) sees the same queue, with or without the dev server. **N** opens the queue panel, where the user can send several notes at once.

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
| `draw/overlay` | Use `setOverlay` on the captured diagram tab. See Drawings on diagrams above. |
| `draw/extend` | `patchSketch` the same sketch tab (or extend the same diagram), adding to what is there. |
| `draw/redraw` | A clearer version of the same picture in a new sketch tab (e.g. "Redraw"). |
| `draw/reframe` | Same idea from a different perspective or metaphor, in a new sketch tab. |
| `draw/nest` or `diagram/nest` | Use `nest` with Markdown containing an Excalidraw or Mermaid fence. It creates a child under the captured page and links the highlighted words. If the selection is ambiguous or overlaps markup, it adds a link below the block. Put the requested visual fence first for a focused destination from a linked canvas. A single picked node, subgraph, sketch shape or 3D object gets a direct link on its original tab if free. Read the source tab back to verify placement. Existing links are preserved. |
| `draw/new-tab` | Use `addTab` with type `sketch` on the captured diagram or sketch. Only start a new block for text. |
| `diagram` | Answer with a Mermaid diagram. `diagram/extend` updates the captured diagram; `redraw`, `reframe` and `new-tab` use `addTab` with type `diagram` on the captured canvas. |
| `write/beside` | Send a short explanation using `splitBlockIntoColumns` with `content`. |
| `write/below` | `addMarkdown` with `afterBlockId` set to the captured block. |
| `diagram/map` or older `write/map` | Follow Mappings above. Use the selected term even when the question is blank. |
| `write/concise` | 2 to 5 sentences of Markdown right below the block. |
| `write/new-page` | `createPage` as a child of the note's page, then answer there. |

Context is layered, lean first: start from the picks and text; open `layers.fullScreen` (the whole window with the picks outlined and numbered) only when the surroundings matter; run `layers.source` (`pnpm diaflex note <id> --source`) when you will edit or extend that block.

Batch `mode` (when the user sends several notes together): `each` = answer every note as its intent says; `overview` = ONE new top-level page that explains them all together (a section per note, `[[links]]` back to the source pages); `concise` = one short page or section with a few sentences per note, so the user can pick which to expand next (they will send those again with a bigger intent).

After answering a note, always run `pnpm diaflex done` with where the answer is, so both "Answer ready" and **N → History** can reopen the exact result. Include the page ID, block ID and tab ID (including `main` for the first canvas tab). Keep the answer in Diaflex; reply in chat with one line at most.

### Listening for "Send to AI" without polling

Only after the user opts in (`/listen` or asking you to listen). Follow the listen skill.

- **Any agent with background commands:** run `pnpm diaflex wait --name "<chat name>"` in the background. It watches local files at zero cost, then claims the sent notes, prints them and exits. Answer, then start `pnpm diaflex wait` again (the name is kept).
- **Claude Code:** `run_in_background: true`. The `.claude/settings.json` Stop hook will not let a turn end while an opted-in listener is down, and a UserPromptSubmit hook mentions unclaimed sent notes. `pnpm diaflex unlisten` opts out.
- **Codex:** `pnpm diaflex subscribe --name "<chat name>"` in the background instead. It uses `codex queue --thread "$CODEX_THREAD_ID" --resume`, stays up across sends and asks the thread to run `pnpm diaflex inbox`. A successful queue can still warn that the local daemon could not resume the chat: check its output.
- **No background wake-ups:** run `pnpm diaflex inbox` at the start of each turn and whenever the user mentions their notes. Set `DIAFLEX_SESSION_ID` if the tool exposes no session id.

Also check `pnpm diaflex notes` for working notes already claimed by an earlier one-shot listener.
