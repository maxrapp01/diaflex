# Editable 3D scenes

A sketch or diagram is enough for most ideas. Use a scene when it is asked for, or when depth and motion are the explanation, for example which axis a tensor is partitioned along or how a path crosses a loss surface. Include a short instruction about what to vary and what to look for.

## In Diaflex

Choose **Add → 3D tab**, or **Add 3D** in page edit mode. Pick a built-in from **Objects**. Drag empty space to orbit, right-drag to pan and scroll to zoom after clicking in the scene. Labels keep their reading size as you zoom in, shrink with the scene as you zoom out, and are moved apart where they would overlap in the home view. They hold those places while you orbit. **Reset** returns to the saved camera, or frames the whole scene if none is saved. Click an object, choose **Move or rotate**, then drag an axis or ring. **Details** toggles the inspector. Use the object dropdown if something is hidden. Numeric fields commit on blur or Enter. **Save view** stores the camera and current step. The bookmark in Details saves a reusable object in this browser, with current slider values substituted and the page link and placement cleared.

Focused panes and full screen show a top view. Use **View → Minimap** to toggle it. The arrow shows the view direction at the orbit target. The shaded region is the visible area on that horizontal plane. Click or drag to recenter and double-click to reset.

Select **Nest** and choose Diagram, Sketch, 3D scene or Page for a new child or set an object’s `drillDownPageId` to an existing page ID. In View, click the linked object or Cmd/Ctrl-click to open beside it. Links between canvases open the first diagram, sketch or 3D scene in focus when it starts the target page. Put prose first to show the full page instead.

Use the path in the header to go back along the route. **Context** shows the connected canvases. Click the current breadcrumb in the header to read the full page. To link here from a diagram, put the scene first on its page and add `%% @drill NodeId pg-...` to the source diagram. The cube marks a 3D destination.

## Agent workflow

Read the original tab first. Omit blockId and tab from upsertScene for a new block. Use addTab for an extra tab on any kind of canvas. To change a 3D tab that exists, use patchScene: it names the objects to update, add or remove and keeps everything else, including a move or slider change the reader made after you read the tab. upsertScene with blockId and tab replaces the whole scene. Writes are background operations.

A write is refused if the scene would not draw. The error names the object and the fix: an unknown or misspelled key, a key that belongs to another type, or a formula that fails at the first, saved or last step or at either end of a slider.

```sh
pnpm diaflex context --brief
pnpm diaflex cmd addTab '{"pageRef":"pg-...","blockId":"blk-...","type":"scene","title":"Volume","scene":{"objects":[{"id":"weights","type":"tensor","shape":[4,3,2],"label":"24 weights"}]}}'
pnpm diaflex tab tab-... --page pg-... --block blk-...
pnpm diaflex cmd patchScene '{"pageRef":"pg-...","blockId":"blk-...","tab":"tab-...","patch":{"update":[{"id":"weights","rotation":[0,30,0],"label":null}],"add":[{"id":"bias","type":"box"}],"remove":["old"],"sliders":{"rate":0.5}}}'
pnpm diaflex render /tmp/diaflex-check.png --page pg-... --block blk-... --tab tab-...
pnpm diaflex render /tmp/diaflex-check.png --page pg-... --block blk-... --tab tab-... --frame 0,4,9 --view saved,top --set rate=0.5
```

In a patch, `update` merges keys into an object by ID and null removes a key. `sliders` sets values by ID, or replaces the definitions when given a list. `timeline` merges, `camera` replaces, and null removes either. Remove a connector along with an object it joins.

Open the PNG and check the framing, links and label spacing. The renderer uses the saved camera, slider values and initial step. One view hides what is behind an object and one step hides the motion, so check a sheet: `--frame` takes steps, `--view` takes saved, iso, top, front, side or all, and `--set` tries slider values without saving them. Each combination becomes a captioned panel, up to 12. `--live` draws the reader's current camera and step. To author from Markdown, use a `scene` fence containing JSON, optionally preceded by `<!-- scene: Title -->`. Use `<!-- scene-tab: Title -->` immediately before an adjacent fence to join the previous canvas.

## Document format

Start with [descent.json](examples/descent.json) or [shards.json](examples/shards.json). [scene.ts](scene.ts) defines the TypeScript schema, validator and expression parser. All objects have a unique short `id` beginning with a letter, a `type`, and optional `label`, `color` (#rrggbb), `opacity` (0.05 to 1, to see what is inside or behind), `visible` (a formula, shown while above zero), `drillDownPageId`, `position` (translation), `rotation` (XYZ degrees), and `at` (animated position added to translation). Coordinates are [x,y,z] with Y up. Keys outside this list and the row for the type are refused.

| Type | Geometry |
| --- | --- |
| box, sphere | size gives width, height and depth. A box with `wireframe` true is an outline, for a region or container |
| tensor | shape gives three cell counts. Optional size sets the outer dimensions. `highlight` colors cells: each entry gives x, y or z cell indices from 0 (numbers or formulas, an omitted axis means all) and an optional color. Later entries win |
| vector | vector is the displacement from the origin of the object. Or give `from` and `to` object IDs for an arrow between two objects, which follows them and has no position of its own |
| surface | height is a formula over local x and z. size sets width and depth, with the middle value ignored |
| path | point gives coordinates at index i from 0 to count - 1. A timeline reveals samples through step t. Set `reveal` false to keep the whole path drawn |
| label | label floats at the given point |

```json
{"timeline":{"steps":6},"sliders":[{"id":"k","label":"Slice","min":0,"max":3,"step":1,"value":1}],"objects":[
  {"id":"w","type":"tensor","shape":[4,3,2],"position":[-2.5,1,0],"highlight":[{"x":"k"},{"x":3,"y":2,"z":1,"color":"#10a69a"}]},
  {"id":"server","type":"box","size":[3,2.4,2.4],"position":[2.5,1.2,0],"opacity":0.25,"label":"Server"},
  {"id":"cache","type":"sphere","position":[2.5,1,0],"label":"Cache","visible":"t >= 3"},
  {"id":"read","type":"vector","from":"w","to":"cache","label":"read"}]}
```

The top level has `objects`, optional `grid`, `camera` with position and target (leave it out to frame the whole scene), `sliders` with id, label, min, max, step and value, and `timeline` with integer steps, initial and fps. Frame numbers start at zero. Use numbers or formula strings inside `at`, `vector` and `point`.

Formulas accept slider IDs, t, pi, +, -, *, /, parentheses, sin, cos, sqrt, abs, exp, log, floor, pow, min and max. A comparison with <, >, <= or >= gives 1 or 0, so `"visible": "t >= 3"` shows an object from step 3, and min or max of two comparisons means both or either. Variables x and z are local to surfaces and i is local to paths. No JavaScript, imports, property access or user loops. Limits per scene are 64 objects, 8192 cells, 4 surfaces, 1024 path samples, 8 sliders and 600 steps. Keep formulas under 241 characters and avoid singularities.

## Integration and storage

[Studio.tsx](Studio.tsx) accepts a document and callbacks for selection, saving, editing and links. [SceneEditor.tsx](SceneEditor.tsx) adapts those callbacks to Diaflex. [Stage.tsx](Stage.tsx) renders on demand with React Three Fiber and Drei. [geometry.ts](geometry.ts) shares geometry, labels and lighting with the PNG exporter. The WebGL renderer is loaded only for scenes. Extend [library.ts](library.ts) for shared built-ins. Personal presets stay in browser storage, separately from workspace documents in the ignored .diaflex-data folder.

**Page + images** and **Export Tree** include local PNG references. The tree also includes scene JSON. **Page .md** embeds PNG data URLs, which some readers block. **Copy .md** and the CLI Markdown output preserve editable fences. **JSON Backup** includes the scene data in each saved page.

### Reuse objects from the 3D library

The Objects panel and agent share the connected browser's local library. List built-ins and saved IDs first. Save a custom object once, or copy one from a scene. Insert by ID into a 3D tab, including one beside diagrams or sketches.

```sh
pnpm diaflex cmd listScenePresets '{}'
pnpm diaflex cmd saveScenePreset '{"object":{"id":"cache","type":"tensor","shape":[4,2,2],"label":"KV cache"}}'
pnpm diaflex cmd saveScenePreset '{"pageRef":"pg-...","blockId":"blk-...","tab":"tab-...","objectId":"weights"}'
pnpm diaflex cmd insertScenePreset '{"pageRef":"pg-...","blockId":"blk-...","tab":"tab-...","id":"saved-...","position":[2,0,0]}'
```

Saving strips placement and page links and freezes slider references at their document values. Each insertion gives the copy a fresh object ID. Omit position to offset from occupied origins. The copy travels in the scene JSON even on browsers without the preset.
