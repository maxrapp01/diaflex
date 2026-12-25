# Every live action

The full command and JSON reference. The skill covers the common ones.

## Seeing what the user is looking at (run when needed, not every turn)
```bash
# Check connection
pnpm diaflex health

# See active page, all open split panes, scrolled-into-view blocks per pane, armed/focused canvas,
# selected diagram nodes or Excalidraw elements, and full source of the primary block.
# Run at the start of a task or when the user may have navigated elsewhere (skip if staying on the same spot).
pnpm diaflex context
```
With several Diaflex tabs open, commands go to the tab the user last clicked or typed in.
Health returns `result.url` and `result.connectedTabs`. Use the reported URL even when the default port is busy. If no tab is connected, help the reader open that URL or use the last section for pasteable Markdown. Never claim a live edit unless you verified it.

## First lesson from any terminal

Write a UTF-8 Markdown file in a temporary directory, including fenced `mermaid` blocks for diagrams. Use `pnpm diaflex create --title "My lesson" --file path.md` or pipe the Markdown into the same command without `--file`. Add `--parent pg-...` to nest it. This creates a page every time. For revisions, read it back and use `edit` or the patch actions below. A working example is [checkout.md](../../../../examples/checkout.md).

Use `node scripts/diaflex.mjs` or `pnpm --silent diaflex` for scripts. Check the exit status and `ok`, then read `result.pageId` and `result.blockIds` from creation. Some helpers like `check`, `tree` and `render` put fields at the top level. Inspect `problems` and `warnings` even on success. If a command times out, check what was saved before retrying. When your tool cannot inspect a PNG, provide the output path and state that visual checks are outstanding.

## Create or update content live in place (`pnpm diaflex cmd <action>`)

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

## Read pages and export Markdown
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

## Collapsible explanations

When the reader asks for a dropdown, toggle or collapsible explanation, or a detail would crowd the page for most readings, put it after the relevant paragraph. Send a body of ordinary Diaflex Markdown to the command. Use a short, specific title that makes sense when the answer is hidden.

```sh
# From a capture, use its recorded page, block and selection.
pnpm diaflex toggle <noteId> --title "Why does the robot need a clue?" < answer.md

# From a direct request, choose a unique phrase inside the Markdown block.
pnpm diaflex toggle --page pg-... --block blk-... --after-text "the two floors look identical" --title "Why check the sign?" --file answer.md
```

Without `--after-text`, the direct command inserts after the whole block. Omit `--block` to append to the page, or use `--inside <toggleId>` to add a nested toggle. For a captured phrase, the command preserves the complete paragraph, list, code fence or table and splits the Markdown after it. If the selection is ambiguous or stale, read the current source and pass a unique quote with `--after-text`. If another insertion already split the text, use the new block ID with the direct command.

The command returns `pageId`, the toggle's `blockId` for `done`, and `blockIds` for its immediate children. Check `pnpm diaflex page <pageId>` for all nested IDs. Existing `edit`, `render`, `addImageToSketch` and tab commands work by the child's ID even when folded. A sketch holds its image files in the workspace. Use the portable ZIP for a reading copy with image pixels.

For a new page or a pasted lesson, enclose the content in markers on their own lines. Toggles can hold the same blocks as a page.

````markdown
The two floors look identical.

<!-- toggle: Why check the sign? -->
Reading the sign tells the robot which action to take.

```mermaid
flowchart LR
  A[Read sign] --> B{Which floor?}
  B -->|3| C[Ride]
  B -->|4| D[Deliver]
```

<!-- toggle: What if the sign is broken? -->
Try another clue, such as a room number.
<!-- /toggle -->
<!-- /toggle -->

Continue with the next question.
````

## Small edits without resending a block

`pnpm diaflex edit --page pg-... --block blk-... [--tab <id>] --old "<exact text>" --new "<text>"` replaces one fragment of a Markdown block or a diagram tab (default `main`), and `--append "<line>"` adds a line at the end. It refuses with `NOT_FOUND`, `AMBIGUOUS`, `NOT_TEXT` (sketch or scene: use `patchSketch` or `patchScene`), reads the result back and warns about em-dashes, unresolved links and drills on missing nodes. `--new ""` deletes, `-` reads stdin, `--dry-run` writes nothing. Values may start with `--`, so Mermaid edges work.

A numbered child of any index page (a Markdown block with `## Index`, like Study 3): `pnpm diaflex add-page --parent pg-... --title "..." --cue "..." < page.md`. It works like `add-note` below, same flags and refusals.

## Visual Feedback: `render` (single block / PDF page) vs `screenshot` (live viewport)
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

## Other available live actions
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

**Exports.** Page + images (.zip) is a reading copy with one Markdown file, Mermaid for plain diagrams and PNG files for sketches and diagrams with an overlay. Extract it together with its assets. Use the source Markdown or JSON backup to keep editable data.

## Fallback When Dev Server Is Not Connected

If the user is not running `pnpm dev` (or asks for snippets in chat):
- Output standard Markdown with ` ```mermaid ` fences for flowcharts and sequences and ` ```excalidraw ` fences (using Compact AI JSON) for sketches. Pasting into any Diaflex text block turns both into live blocks when leaving the block.
- To update an existing sketch in place without the dev bridge, give the user a compact `{ "add": [...], "update": [...], "remove": [...] }` JSON patch they can paste into the sketch's `</>` **Excalidraw Source** drawer and apply with `Cmd+Enter`.
