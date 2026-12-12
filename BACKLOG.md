# Study backlog

## Small drawings alongside text

- [x] Try the existing two-column layout during study. Put a small Excalidraw sketch beside a worked example and check whether both fit comfortably in a split pane.
- [x] If the canvas still takes up too much room, explore an inline sketch that fits inside a paragraph. A reader could click it to zoom or edit, then return to the same line. Keep regular Excalidraw fences working as full drawing blocks.

## Find a page to link

- [x] Replace the long alphabetical “Link a page…” menu in the Markdown editor with a searchable picker. Show a few nearby pages first (parent, children, siblings), then recently opened pages. Typing should search all pages by title and folder path. Show the path under each result so similar titles are easy to tell apart. Support arrow keys and Enter to insert a link.

## Reuse Excalidraw library items with AI

- [x] Keep items saved from the canvas or imported from [Excalidraw Libraries](https://libraries.excalidraw.com/) available across pages, tabs and reloads.
- [x] Let AI search and preview saved items through the Diaflex bridge, then insert editable copies into a sketch. For example, reuse a GPU and a server, then draw the connections needed for the explanation. Keep the originals unchanged.

## Archive and recover pages

- [x] Archive a page or an entire folder with its subpages. Hide it from active navigation and keep it in the Archive until restored. Preserve the hierarchy and links.
- [x] Move deleted pages and folders to Trash for a recovery period. Show how long each item has left and let the user restore it with its subpages to the original location before permanent deletion.

## Fix overlapping controls in columns

- [x] In Edit mode, hover over the add drawing or add diagram tab buttons on a canvas inside a column. The block's move and delete controls appear over them and intercept clicks. Keep both sets of controls accessible without overlap, even in narrow columns. Verify that clicking either plus adds the intended tab without moving or deleting the block.

## Find offscreen connections in split panes

- [x] When a linked node is out of view, hovering over the child pane currently makes its border thicker and animates it without showing where the link leads. Try a small directional cue at the edge of the source pane, such as “↑ Data sources” in Factory Map. Keep both panes still on hover. Let a click reveal the node and offer a way back to the previous scroll position.

## Start columns empty

- [x] Start a new two-column layout with two empty columns. Let the reader choose Text (Markdown), Sketch or Diagram independently in each. When splitting an existing block, keep it on the left and leave the right side empty. Skip the placeholder text blocks and automatic text focus.

## Simplify the diagram toolbar

- [x] Review the combined page and diagram controls for duplicate actions. Even at full width, keep only frequent actions visible. Try keeping Fit, Layers (when available) and Edit or Done one click away. Group secondary tools under expandable menus such as Add (Node, Subgraph, new tab), Layout and View.
- [x] Adapt to the pane width. Move lower-priority groups into More before labels collide or controls get clipped. Check wide and narrow panes in View and Edit, especially the overlapping Node and Subgraph buttons in a focused diagram. Keep the toolbar on one row and every action reachable.
- [x] Remove the persistent “Scroll zooms” reminder from the canvas. Keep scroll-to-zoom behavior unchanged.

## Verification

Checked all 13 items in an isolated Chrome profile with temporary pages. The four-dot example fits alongside its text in a 574 px pane. The same image works inline, opens for editing, and returns to the original scroll position. Both plus buttons added the expected tab. Fresh and split columns kept the empty sides free of text blocks.

The picker found duplicate page titles by folder and linked the keyboard selection by ID. Archive and Trash restored subtrees. Reloading with every page in Trash kept the workspace empty. A simulated expiry removed only the expired branch. Trash lasts 30 days and is checked when the app opens and every minute it stays open.

A personal library item carried over to a second page, a mixed canvas tab and a second browser tab. A test library file survived reload. The bridge previewed a GPU and server, inserted editable copies and connected them with a bound arrow. The library belongs to the browser profile and site origin.

The offscreen cue restored both scroll and pan. Checked wide and narrow View and Edit modes, Node, Subgraph, Layers and wheel zoom. With Layers present, the focused toolbar stayed 35 px tall without horizontal overflow at five widths from 142 to 466 px.

Run `node --test tests/*.test.mjs` and `pnpm build` for the automated checks. The browser checks used fixtures, including an imported test pack, without touching live study notes.
