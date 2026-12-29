# Sketches, tabs and 3D

Read this before making a sketch, adding a canvas tab or using library items.

## Compact AI Excalidraw Format Reference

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

## Use ready-made pictures

For a person, server, database, cloud, laptop or another familiar thing, place one from the library. Name it in plain words, with an optional `=label`. Saved items come first, then the official Excalidraw catalog.

```bash
pnpm diaflex library "server" --png /tmp/pick.png    # optional: a numbered sheet of choices with IDs
pnpm diaflex insert "person=Reader" "server=API" "database=Orders DB" --page pg-... --title "Lookup"
pnpm diaflex cmd patchSketch '{"pageRef":"pg-...","blockId":"blk-...","patch":{"add":[{"type":"arrow","start":"reader","end":"api","label":"asks"}]}}'
pnpm diaflex render /tmp/check.png --page pg-... --block blk-...
```

- `insert` returns a readable ID, position and size for each picture (`reader`, `api`, `orders-db`). Use the ID as an arrow's `start` or `end`, or to `link` it to a page. The picture moves as one piece.
- Without `--block` it adds a new sketch to the page. With `--block` and `--tab` it adds to that sketch, and a new tab title creates the tab. `--size` sets the longer side (default 120), `--x` and `--y` the place.
- To choose the exact one, look at the sheet and pass its ID instead of a word. For a pack whose items have no names, use `library --pack <source> --png /tmp/pack.png`.
- **Save your own.** When you draw something worth using again (a GPU node, the lesson's robot), keep it with `pnpm diaflex save-item "gpu node" --page pg-... --block blk-... --ids "box,chip1,chip2"`. Omit `--ids` for the whole sketch. Labels and grouped shapes come along. From then on `insert "gpu node=Node 1"` places a copy in any sketch, and the reader finds it in the editor. Search first, and pass `--replace` to improve one you saved. Reusing the same picture for the same thing helps the reader recognize it across lessons.
- `catalog <words>` lists whole packs and `import-library <source>` saves one for the reader. A local `./file.excalidrawlib` works too.
- The reader sees the same library in the sketch editor, stored in `.diaflex-data/libraries/`, private to this checkout. Credit the pack's author when it matters. If nothing fits, draw it yourself.

## Inline sketches

“Inline drawing” and “inline sketch” mean a sketch embedded directly in Markdown. Put the token on one line with a compact JSON array. For a walkthrough, give it its own paragraph below the relevant text in the same Markdown block. The preview stays compact on wide panes and can shrink to fit narrow ones. Skip `upsertSketch` and fenced Excalidraw blocks for inline requests because they create separate canvases.

For a tiny symbol, place the same token inside a sentence.

```text
The last dot !`sketch [{"type":"ellipse","x":0,"y":0,"width":32,"height":32,"backgroundColor":"#a5d8ff"},{"type":"ellipse","x":44,"y":0,"width":32,"height":32,"backgroundColor":"#ffec99"}]` is yellow.
```

Use `pnpm diaflex render /tmp/inline.png --page pg-... --block blk-... --inline 1` for the first inline sketch in a Markdown block. Count from one. The Markdown editor's Sketch button inserts an empty slot. Click the rendered sketch to enlarge or edit it. Save returns to the paragraph. Use the regular canvas for images or detailed styling.

## Mixed canvas tabs

A diagram, sketch or scene can be the first tab. When the user says "add a sketch tab" or "add a drawing", keep the current block ID, including on Mermaid diagrams. Use `addTab` so a duplicate title fails safely. For a follow-up on plain text, add a canvas block after the text.

```bash
pnpm diaflex context --brief       # primaryBlock.id, pageId, activeTab, activeTabType, sibling tabs
pnpm diaflex tabs                  # list the current canvas without reading every tab
pnpm diaflex tab main              # read a tab by id or title without switching
pnpm diaflex tab "Detail" --page "Topic" --block blk-...
pnpm diaflex cmd addTab '{"pageRef":"Topic","blockId":"blk-...","type":"sketch","title":"Detail","elements":[{"type":"text","x":0,"y":0,"text":"Zoom in"}]}'
pnpm diaflex cmd addTab '{"pageRef":"Topic","blockId":"blk-...","type":"diagram","title":"Flow","mermaid":"flowchart LR\n A --> B"}'
pnpm diaflex cmd setTab '{"pageRef":"Topic","blockId":"blk-...","tab":"main"}'
pnpm diaflex cmd renameTab '{"pageRef":"Topic","blockId":"blk-...","tab":"Detail","title":"Close-up"}'
pnpm diaflex render /tmp/diaflex-check.png --page "Topic" --block blk-... --tab "Close-up"
```

- `tabs`, `tab` and `cmd addTab` return a local `url` for opening that exact tab. Link it when handing a sketch back to the user.
- `context` includes the active tab's source. `page` returns all tab sources, with `type` on each. On a multi-tab block the outer `type` in `page` is the main type. Prefer stable tab IDs for edits. An unqualified write targets `main`, while an unqualified render uses the visible tab.
- To edit, pass `pageRef`, `blockId` and `tab` to `patchSketch`, `upsertSketch` or `upsertDiagram`. An unknown tab title creates a tab. An existing tab of the other type is protected. `addImageToSketch` needs an existing sketch tab. Writes preserve the visible tab. Render and inspect each changed tab by ID.
- To change a drawing, write to its existing tab. The reader stays on it. Never delete a tab and add it again: that takes the reader to the first tab.
- `deleteTab` takes the same arguments as `setTab`. Deleting main promotes the next tab. The older `setSketchTab`, `renameSketchTab` and `deleteSketchTab` commands remain aliases. To jump to a specific canvas, use `openPage` with `ref`, `focusedBlockId` and `tab`.
- In the UI use Add (More in narrow panes). Columns also offer pen-plus and flowchart-plus while editing. Double-click a tab to rename, press `[` or `]` in View mode to switch, or use × to remove a follow-up. Drag a sidebar page into the pane grid to open it alongside the current page. The preview shows the drop location. Empty panes are used first, up to four panes.
- In portable Markdown put `<!-- diagram: Title -->` or `<!-- sketch: Title -->` before a fence to title the block. Put the fences of one tab strip together. Prefix extra Mermaid fences with `<!-- diagram-tab: Flow -->` and extra Excalidraw fences with `<!-- sketch-tab: Detail -->`. Use `<!-- diagram-main-tab: Overview -->` or `<!-- sketch-main-tab: Overview -->` before the first fence to name the first tab separately.

## Interactive 3D scenes

Use 3D where rotating the view, changing an input or stepping through motion explains something. See `src/scene/README.md` and `src/scene/examples/*.json`. Use `cmd addTab` with `"type":"scene"` and a `scene` document for a new tab. Use `cmd upsertScene` without blockId and tab for a new block. To edit a 3D tab that exists, use `cmd patchScene` with pageRef, blockId, tab and a `patch` of `update`, `add`, `remove` and `sliders`. It keeps everything it does not name, including what the reader moved since you read the tab. `upsertScene` with blockId and tab replaces the whole scene. A `scene` Markdown fence holds the same document. For a follow-up tab use `<!-- scene-tab: Title -->` directly before the fence.

```sh
pnpm diaflex cmd addTab '{"pageRef":"pg-...","blockId":"blk-...","title":"Shards","type":"scene","scene":{"objects":[{"id":"a","type":"tensor","shape":[4,3,2],"label":"24 values"}]}}'
```

Use stable IDs and drillDownPageId to link objects. Read before editing and preserve existing camera, links, slider values and user changes. A write that would not draw is refused with the object and the fix named. Render and inspect the saved view with `--page`, `--block` and `--tab`. For a timeline, sliders or anything one object could hide, render a sheet with `--frame 0,4,9`, `--view saved,top` (or `all`) and `--set rate=0.5`. `--live` draws the reader's current camera and step. Leave the visible tab unchanged.

Beyond shapes, a scene can color tensor cells (`highlight`), see through an object (`opacity`, or a `wireframe` box), show an object from a step or slider value (`visible`: `"t >= 3"`), join two objects with an arrow that follows them (`from` and `to` on a vector), and keep a path whole on a timeline (`reveal`: false). Leave `camera` out to frame the whole scene. Page + images and Tree exports reference local PNGs. Page .md embeds PNG data URLs for 3D. Copy .md, the CLI and JSON Backup keep editable source.
