import { parseMermaidToDiagram } from '../mermaid/parser';
import type { PageItem, WorkspaceState } from '../types/model';
import { GUIDE_ID, guidePages, spiralSketch } from './guidePages';
import {
  makeAiCodrawSketch,
  makeImageAnnotationSketch,
  makeMemoryLayoutSketch,
} from './seedSketches';

const NOW = 1764060000000;
export const exampleTeamKey = { blue: 'Orders team', teal: 'Platform team', orange: 'Data team', purple: 'Third-party' };

export function createSeedWorkspace(): WorkspaceState {
  const pages: Record<string, PageItem> = {
    ...structuredClone(guidePages),
    'pg-notes': {
      id: 'pg-notes',
      title: 'Notes',
      parentId: null,
      order: 1,
      createdAt: NOW,
      updatedAt: NOW,
      blocks: [{
        id: 'blk-notes-index',
        type: 'markdown',
        content: `Keep short reminders here. Ask your agent to “add this to Notes” to save a numbered page with a link below.

For questions you captured with **Space**, press **N** to open the queue and history.

## Index`,
      }],
    },
    'pg-mappings': {
      id: 'pg-mappings',
      title: 'Mappings',
      parentId: null,
      order: 2,
      createdAt: NOW,
      updatedAt: NOW,
      blocks: [{
        id: 'blk-mappings-intro',
        type: 'markdown',
        content: `Connect ideas as you learn. Try asking your agent to “map queues and show where the fulfillment worker fits”. Or add a diagram here in **Edit**.

**Overview** brings together the diagrams on this page and its subpages. Press **/** there to find a concept.`,
      }],
    },
    'pg-grammar': {
      id: 'pg-grammar',
      title: 'Visual Grammar',
      parentId: GUIDE_ID,
      order: 0,
      icon: 'compass',
      createdAt: NOW,
      updatedAt: NOW,
      blocks: [
        {
          id: 'blk-gram-intro',
          type: 'markdown',
          content: `**Try the map.** Keep this pane pinned (**Pin as sticky pane**) and double-click anywhere on **Shapes**. Or Cmd/Ctrl-click the box for a one-time split. Hover either the box or the new pane’s header or edges. The matching outlines turn solid.

**Click a corner icon once.** Branches open a diagram, a pen opens a sketch and a cube opens a 3D scene. The ↘ on **Colors & Subgraphs** opens the whole page. When a canvas fills the pane, click the current breadcrumb in the header to see the rest of the page.`,
        },
        {
          id: 'blk-gram-map',
          type: 'diagram',
          title: 'Grammar Index',
          diagram: {
            direction: 'LR',
            legend: { blue: 'Reference page (has a drill-down)' },
            subgraphs: [
              {
                id: 'sg_spec',
                title: 'Specification Pages',
                color: 'gray',
                x: 248,
                y: 26,
                width: 248,
                height: 264,
              },
            ],
            nodes: [
              {
                id: 'source',
                label: 'Spatial Canvas',
                shape: 'stadium',
                color: 'gray',
                x: 28,
                y: 128,
                width: 156,
                height: 48,
              },
              {
                id: 'shapes',
                label: 'Shapes (15)',
                shape: 'subroutine',
                color: 'blue',
                x: 280,
                y: 66,
                width: 184,
                height: 52,
                subgraphId: 'sg_spec',
                drillDownPageId: 'pg-shapes',
              },
              {
                id: 'arrows',
                label: 'Arrows & Flow (9)',
                shape: 'subroutine',
                color: 'blue',
                x: 280,
                y: 140,
                width: 184,
                height: 52,
                subgraphId: 'sg_spec',
                drillDownPageId: 'pg-arrows',
              },
              {
                id: 'colors',
                label: 'Colors & Subgraphs',
                shape: 'subroutine',
                color: 'blue',
                x: 280,
                y: 214,
                width: 184,
                height: 52,
                subgraphId: 'sg_spec',
                drillDownPageId: 'pg-colors',
              },
              {
                id: 'md_out',
                label: 'Portable .md',
                shape: 'parallelogram-alt',
                color: 'gray',
                x: 560,
                y: 125,
                width: 164,
                height: 54,
              },
            ],
            edges: [
              { id: 'e_g1', source: 'source', target: 'shapes', kind: 'solid' },
              { id: 'e_g2', source: 'source', target: 'arrows', kind: 'solid' },
              { id: 'e_g3', source: 'source', target: 'colors', kind: 'solid' },
              { id: 'e_g4', source: 'shapes', target: 'md_out', kind: 'dashed' },
              { id: 'e_g5', source: 'arrows', target: 'md_out', kind: 'dashed' },
              { id: 'e_g6', source: 'colors', target: 'md_out', kind: 'dashed' },
            ],
          },
        },
        {
          id: 'blk-gram-keys',
          type: 'markdown',
          content: `### Read the picture

[[Shapes]] tell you what each thing is. [[Arrows & Flow]] show how the parts interact. [[Colors & Subgraphs]] explain the local key and boundaries. Connection numbers and outlines pair open panes independently of that key.

**Follow one request two ways.** In [[pg-arrows|Arrows & Flow]], compare the **Sequence** and **Swimlanes** tabs. Find the employee in both. An **actor** shows who asks. A **terminal** marks where a process starts or ends.

**Try a whole group.** In [[pg-order|Order Platform]], Cmd/Ctrl-click the **Data Layer** group title. Its border and blank background work too. To go two levels deep, follow **Order Engine** and then **Payment Saga**. In the **Diagram path** in the header, click **Order Engine** to return one level.

**Where am I?** Open **Context** beside the path to see connected diagrams, sketches and 3D scenes. Ordinary page links stay on the canvas. Tab and Shift+Tab cycle panes. F toggles pinning. T toggles the active pane as the target for middle-click links. The ↖ label goes back to the source. If that source is offscreen, click its directional cue, then **Back to reading**.

### Make a branch

In **Edit**, select a node or group. Under **Drill-Down Page**, pick an existing page or use **Nest** on an unlinked item to create a diagram, sketch, 3D scene or text page. A canvas at the top of the destination opens in focus. Text first opens the full page.

**Want another view of the same idea?** Use **Add → Sketch tab** or **Add → 3D tab** on the diagram. In View, click the canvas and press [ or ] to switch tabs. For instance, a diagram can show the order of steps while a 3D tab shows a path through space.

In text, a link such as \`[[Shapes]]\` works too. Clicking a missing page link creates a child.

**View → Mermaid source** shows the [Mermaid flowchart](https://mermaid.js.org/syntax/flowchart.html). Use these Diaflex comments to control links, colors and layout.

| Comment | Effect |
| --- | --- |
| \`%% @drill api_gw pg-api-gw\` | Link the entire API Gateway node |
| \`%% @drill sg_data pg-data-layer\` | Link the Data Layer group |
| \`%% @legend blue Orders team\` | Explain a color |
| \`%% @pos\` / \`%% @sg\` | Save node or group geometry. Omit for automatic layout. |

### Work with an AI

Use **Export → Copy .md** for editable source, including 3D scenes. Downloading Markdown embeds a still image for each 3D scene. Paste a fenced \`mermaid\` flowchart or \`excalidraw\` sketch into a text block and leave it to create a canvas. [[pg-sketch-ai|Sketch with AI]] shows how to patch a sketch without replacing existing strokes or images. During \`pnpm dev\`, agents can edit in place using \`.agents/skills/diaflex/SKILL.md\` and \`/__diaflex/command\`.

### Quick controls

- Double-click text or a table cell to edit it. Tab advances to the next cell.
- Cmd/Ctrl + E toggles View and Edit. In Edit, drag to move a node or Shift-drag to select a group.
- Click a diagram to activate it. Drag the background to pan, scroll to zoom, press 0 to fit or E to expand.
- Cmd/Ctrl + Z undoes a change. Add Shift to redo. Cmd/Ctrl + [ or ] moves through pane history. Cmd/Ctrl + K opens search.`,
        },
      ],
    },

    'pg-shapes': {
      id: 'pg-shapes',
      title: 'Shapes',
      parentId: 'pg-grammar',
      order: 0,
      icon: 'shapes',
      createdAt: NOW,
      updatedAt: NOW,
      blocks: [
        {
          id: 'blk-shapes-diag',
          type: 'diagram',
          title: '15 shapes and their roles',
          diagram: {
            direction: 'LR',
            subgraphs: [
              { id: 'sg_core', title: 'Core', color: 'gray', x: 24, y: 24, width: 224, height: 344 },
              { id: 'sg_io', title: 'Data & I/O', color: 'gray', x: 274, y: 24, width: 224, height: 344 },
              { id: 'sg_ctrl', title: 'Control & Events', color: 'gray', x: 524, y: 24, width: 224, height: 420 },
              { id: 'sg_ops', title: 'Operations', color: 'gray', x: 774, y: 24, width: 224, height: 358 },
            ],
            nodes: [
              { id: 's_rect', label: 'Process', shape: 'rect', color: 'gray', x: 52, y: 70, width: 168, height: 50, subgraphId: 'sg_core' },
              { id: 's_round', label: 'Activity / State', shape: 'rounded', color: 'gray', x: 52, y: 144, width: 168, height: 50, subgraphId: 'sg_core' },
              { id: 's_stad', label: 'Start / End', shape: 'stadium', color: 'gray', x: 56, y: 218, width: 160, height: 48, subgraphId: 'sg_core' },
              { id: 's_sub', label: 'Subprocess', shape: 'subroutine', color: 'gray', x: 48, y: 290, width: 176, height: 54, subgraphId: 'sg_core' },

              { id: 's_cyl', label: 'Data Store', shape: 'cylinder', color: 'gray', x: 310, y: 70, width: 152, height: 66, subgraphId: 'sg_io' },
              { id: 's_in', label: 'Input Payload', shape: 'parallelogram', color: 'gray', x: 300, y: 166, width: 172, height: 52, subgraphId: 'sg_io' },
              { id: 's_out', label: 'Output Artifact', shape: 'parallelogram-alt', color: 'gray', x: 300, y: 248, width: 172, height: 52, subgraphId: 'sg_io' },

              { id: 's_dia', label: 'Decision?', shape: 'diamond', color: 'gray', x: 562, y: 66, width: 148, height: 76, subgraphId: 'sg_ctrl' },
              { id: 's_hex', label: 'Policy / Prep', shape: 'hexagon', color: 'gray', x: 552, y: 164, width: 168, height: 54, subgraphId: 'sg_ctrl' },
              { id: 's_cir', label: 'Event', shape: 'circle', color: 'gray', x: 590, y: 238, width: 88, height: 88, subgraphId: 'sg_ctrl' },
              { id: 's_dcir', label: 'Halt', shape: 'double-circle', color: 'gray', x: 588, y: 340, width: 92, height: 92, subgraphId: 'sg_ctrl' },

              { id: 's_actor', label: 'Employee', shape: 'actor', color: 'gray', x: 800, y: 70, width: 172, height: 58, subgraphId: 'sg_ops' },
              { id: 's_trap', label: 'Manual Review', shape: 'trapezoid', color: 'gray', x: 800, y: 152, width: 172, height: 52, subgraphId: 'sg_ops' },
              { id: 's_trapa', label: 'Batch / ETL', shape: 'trapezoid-alt', color: 'gray', x: 800, y: 230, width: 172, height: 52, subgraphId: 'sg_ops' },
              { id: 's_asym', label: 'Signal / Flag', shape: 'asymmetric', color: 'gray', x: 802, y: 308, width: 168, height: 50, subgraphId: 'sg_ops' },
            ],
            edges: [],
          },
        },
        {
          id: 'blk-shapes-table',
          type: 'markdown',
          content: `In **Edit**, click a node and choose **Actor** under **Shape** for a person. A pill marks the start or end of a process, a circle marks an event, and a diamond marks a decision. The corner icon tells you what opens, so any shape can lead to a diagram, sketch, 3D scene or page.

| Visual | Shape | Role | Mermaid Syntax | Convention | Semantic Meaning |
| --- | --- | --- | --- | --- | --- |
| [[shape:actor]] | Person card | **Actor** | \`id["Employee"]\` then \`%% @actor id\` on a new line | Diaflex | Person using a system, such as an employee |
| [[shape:rect]] | Rectangle | **Process** | \`id["Label"]\` | ISO 5807 Process | Compute step, service, handler, or transformation |
| [[shape:rounded]] | Rounded rectangle | **Activity** | \`id("Label")\` | UML Activity | Lifecycle state, screen, or soft action |
| [[shape:stadium]] | Stadium (pill) | **Terminal** | \`id(["Label"])\` | ISO 5807 Terminator | Entry trigger or terminal end state |
| [[shape:subroutine]] | Double-bordered rectangle | **Subprocess** | \`id[["Label"]]\` | ISO 5807 Predefined | Encapsulated module, ideal drill-down node |
| [[shape:cylinder]] | Cylinder | **Data Store** | \`id[("Label")]\` | ISO Disk / C4 DB | Database, cache, object store, or ledger |
| [[shape:parallelogram]] | Parallelogram (right-leaning) | **Input** | \`id[/"Label"/]\` | ISO I/O (right lean) | Incoming request, payload, or stream ingestion |
| [[shape:parallelogram-alt]] | Parallelogram (left-leaning) | **Output** | \`id[\\"Label"\\]\` | Diaflex I/O (left lean) | Emitted artifact, report, response, or export |
| [[shape:diamond]] | Diamond | **Decision** | \`id{"Label"}\` | ISO 5807 Decision | Conditional branch, router, or boolean gate |
| [[shape:hexagon]] | Hexagon | **Policy / Prep** | \`id{{"Label"}}\` | ISO 5807 Preparation | Auth policy, rate limit, schema, or initialization |
| [[shape:circle]] | Circle | **Event** | \`id(("Label"))\` | BPMN Event | Domain event, webhook, or connector |
| [[shape:double-circle]] | Double circle | **Barrier / Stop** | \`id((("Label")))\` | BPMN End Event | Hard stop, SLA breach, or sync barrier |
| [[shape:trapezoid]] | Trapezoid | **Manual Op** | \`id[/"Label"\\]\` | ISO Manual Operation | Human approval, ops intervention, or review |
| [[shape:trapezoid-alt]] | Inverted trapezoid | **Batch / Job** | \`id[\\"Label"/]\` | Diaflex Automated | Scheduled worker, ETL transform, or compiler |
| [[shape:asymmetric]] | Flag (notched) | **Signal / Flag** | \`id>"Label"]\` | UML Send Signal | Broadcast alert, feature flag, or notification |`,
        },
      ],
    },

    'pg-arrows': {
      id: 'pg-arrows',
      title: 'Arrows & Flow',
      parentId: 'pg-grammar',
      order: 1,
      icon: 'git-commit',
      createdAt: NOW,
      updatedAt: NOW,
      blocks: [
        {
          id: 'blk-arrows-diag',
          type: 'diagram',
          title: '9 flowchart connectors',
          tabs: [
            {
              id: 'tab-b253a608',
              title: 'Sequence',
              diagram: parseMermaidToDiagram(`sequenceDiagram
  autonumber
  actor Sam as Employee
  participant Help as Assistant
  participant Docs as Policy index
  Sam->>Help: Can I expense a taxi?
  Help->>Docs: Find rules Sam may read
  Docs-->>Help: Travel policy, section 4
  Help-->>Sam: Yes after 9 pm (section 4)`).diagram,
            },
            {
              id: 'tab-1e7314b3',
              title: 'Swimlanes',
              diagram: parseMermaidToDiagram(`flowchart LR
  subgraph staff ["Employee"]
    ask["Ask about taxis"]
    read["Read answer"]
  end
  subgraph assistant ["Assistant"]
    check["Check access"]
    cite["Cite section 4"]
  end
  subgraph index ["Policy index"]
    find["Find taxi rule"]
  end
  ask --> check
  check --> find
  find --> cite
  cite --> read
  %% @lane staff
  %% @lane assistant
  %% @lane index`).diagram,
            },
          ],
          diagram: {
            direction: 'LR',
            subgraphs: [],
            nodes: [
              { id: 'a1', label: 'Client', shape: 'rounded', color: 'gray', x: 36, y: 27, width: 128, height: 42 },
              { id: 'b1', label: 'API', shape: 'rect', color: 'gray', x: 310, y: 27, width: 128, height: 42 },

              { id: 'a2', label: 'Producer', shape: 'rect', color: 'gray', x: 36, y: 107, width: 128, height: 42 },
              { id: 'b2', label: 'Consumer', shape: 'circle', color: 'gray', x: 334, y: 89, width: 78, height: 78 },

              { id: 'a3', label: 'Ingest', shape: 'parallelogram', color: 'gray', x: 36, y: 187, width: 128, height: 42 },
              { id: 'b3', label: 'Warehouse', shape: 'cylinder', color: 'gray', x: 310, y: 180, width: 128, height: 56 },

              { id: 'a4', label: 'Editor', shape: 'rounded', color: 'gray', x: 36, y: 267, width: 128, height: 42 },
              { id: 'b4', label: 'Sync Server', shape: 'rect', color: 'gray', x: 310, y: 267, width: 128, height: 42 },

              { id: 'a5', label: 'Watcher', shape: 'rect', color: 'gray', x: 510, y: 27, width: 128, height: 42 },
              { id: 'b5', label: 'State', shape: 'cylinder', color: 'gray', x: 784, y: 21, width: 128, height: 54 },

              { id: 'a6', label: 'Guard', shape: 'hexagon', color: 'gray', x: 510, y: 107, width: 128, height: 42 },
              { id: 'b6', label: 'Blocked', shape: 'double-circle', color: 'gray', x: 808, y: 89, width: 78, height: 78 },

              { id: 'a7', label: 'Order', shape: 'rect', color: 'gray', x: 510, y: 187, width: 128, height: 42 },
              { id: 'b7', label: 'Invoice', shape: 'rect', color: 'gray', x: 784, y: 187, width: 128, height: 42 },

              { id: 'a8', label: 'Service', shape: 'rect', color: 'gray', x: 510, y: 267, width: 128, height: 42 },
              { id: 'b8', label: 'Metrics', shape: 'asymmetric', color: 'gray', x: 784, y: 267, width: 128, height: 42 },

              { id: 'a9', label: 'Assistant', shape: 'rect', color: 'gray', x: 208, y: 340, width: 148, height: 100 },
              { id: 'b9', label: 'Policy index', shape: 'rect', color: 'gray', x: 592, y: 340, width: 148, height: 100 },
            ],
            edges: [
              { id: 'ea1', source: 'a1', target: 'b1', kind: 'solid', label: 'sync call' },
              { id: 'ea2', source: 'a2', target: 'b2', kind: 'dashed', label: 'async event' },
              { id: 'ea3', source: 'a3', target: 'b3', kind: 'thick', label: 'hot stream' },
              { id: 'ea4', source: 'a4', target: 'b4', kind: 'bidirectional', label: 'duplex' },
              { id: 'ea5', source: 'a5', target: 'b5', kind: 'circle', label: 'observes' },
              { id: 'ea6', source: 'a6', target: 'b6', kind: 'cross', label: '429 reject' },
              { id: 'ea7', source: 'a7', target: 'b7', kind: 'open-solid', label: '1:1 link' },
              { id: 'ea8', source: 'a8', target: 'b8', kind: 'open-dashed', label: 'trace' },
              { id: 'ea9', source: 'a9', target: 'b9', kind: 'dependency', label: 'depends on for search' },
              { id: 'ea10', source: 'b9', target: 'a9', kind: 'solid', label: 'matching passage' },
            ],
          },
        },
        {
          id: 'blk-arrows-table',
          type: 'markdown',
          content: `### Who answered Sam’s question?

**Sequence** shows when each message travels. Read from top to bottom. Each vertical line is one participant’s lifeline. Sam asks about taxis. The index returns a passage to the assistant, which replies to Sam. Dashed arrows mark replies here. The 9 pm rule and section number come from a fictional travel policy.

**Swimlanes** show who does each step. Follow the same question left to right. Each time an arrow crosses a row, responsibility changes hands. The assistant checks access before the index looks up a rule.

### Try it in Edit

- **Sequence.** On an empty diagram, choose **Add → Sequence diagram**. Click a message arrow and choose **Earlier** or **Later** to move it. Toggle **Layout → Number messages** to see the order.
- **Swimlanes.** In a flowchart, select the steps one person or service owns. Choose **Add → Swimlane**. Repeat for each owner, then use **Layout → Auto-layout**. Left-to-right flows get rows. Top-to-bottom flows get columns.

**View → Mermaid source** shows the same instructions in text. In the sequence, \`actor Sam as Employee\` names the person. Compare \`Sam->>Help: Question\` with \`Help-->>Sam: Answer\`. In the flowchart, \`%% @lane staff\` on its own line turns the top-level \`staff\` subgraph into a Diaflex swimlane.

[Mermaid sequences](https://mermaid.js.org/syntax/sequenceDiagram.html) · [Flowchart subgraphs](https://mermaid.js.org/syntax/flowchart.html#subgraphs)

### Flowchart connector reference

Diaflex suggests these meanings. Mermaid draws the line style you choose. For example, a dashed arrow can show an asynchronous message, but a label like \`order queued\` tells the reader what happened.

| Visual | Connector | Mermaid Token | Meaning |
| --- | --- | --- | --- |
| [[arrow:solid]] | **Sync Flow** | \`-->\` | Blocking call, data transfer, or primary control path |
| [[arrow:dashed]] | **Async / Event** | \`-.->\` | Fire-and-forget event, queue message, or optional path |
| [[arrow:dependency]] | **Dependency** | \`%% @dependency\` above \`-.->\` | Points from a component to the provider it needs |
| [[arrow:thick]] | **Hot Path / Data** | \`==>\` | High-throughput data stream, critical path, or main payload |
| [[arrow:bidirectional]] | **Duplex Sync** | \`<-->\` | Bidirectional channel, RPC request-response, or state replication |
| [[arrow:circle]] | **Observe / Ref** | \`--o\` | Non-owning subscription, read-only observer, or aggregation |
| [[arrow:cross]] | **Reject / Abort** | \`--x\` | Error path, circuit breaker trip, dropped request, or denial |
| [[arrow:open-solid]] | **Association** | \`---\` | Undirected structural relationship or shared boundary |
| [[arrow:open-dashed]] | **Trace / Note** | \`-.-\` | Telemetry span, annotation link, or soft reference |`,
        },
      ],
    },

    'pg-colors': {
      id: 'pg-colors',
      title: 'Colors & Subgraphs',
      parentId: 'pg-grammar',
      order: 2,
      icon: 'palette',
      createdAt: NOW,
      updatedAt: NOW,
      blocks: [
        {
          id: 'blk-colors-intro',
          type: 'markdown',
          content:
'Colors have plain names and **no built-in meaning**. The shape already says what kind of thing a node is, so color is free to answer one *other* question. Use **View → Color key** to show or hide the key. In **Edit**, type a meaning beside a swatch on the canvas.\n\n**The workspace has a default key** (*Color key* at the bottom of the sidebar) that every diagram inherits, so blue means the same thing from page to page. A diagram can override any single color in its own key when it needs a different question; the rest keep the workspace meaning. Red, green and yellow already read as status to most people, so prefer teal, orange, blue and purple for teams, layers and categories.\n\n> If a color always shows up with the same shape (every database teal, every decision yellow) it is repeating the shape. Drop it, or pick a different question.',
        },
        {
          id: 'blk-colors-nodes-diag',
          type: 'diagram',
          title: 'Color = who owns it (see the key)',
          diagram: {
            direction: 'LR',
            legend: { ...exampleTeamKey },
            subgraphs: [
              { id: 'sg_same_shape', title: 'Same shape, four colors: four databases, four owners', color: 'gray', x: 20, y: 20, width: 690, height: 136 },
              { id: 'sg_same_color', title: 'Same color, four shapes: one owner, four kinds of thing', color: 'gray', x: 20, y: 176, width: 690, height: 126 },
            ],
            nodes: [
              { id: 'db_owned', label: 'Orders DB', shape: 'cylinder', color: 'blue', x: 42, y: 66, width: 146, height: 68, subgraphId: 'sg_same_shape' },
              { id: 'db_3p', label: 'Stripe Ledger', shape: 'cylinder', color: 'purple', x: 210, y: 66, width: 146, height: 68, subgraphId: 'sg_same_shape' },
              { id: 'db_cache', label: 'Session Cache', shape: 'cylinder', color: 'teal', x: 378, y: 66, width: 146, height: 68, subgraphId: 'sg_same_shape' },
              { id: 'db_pii', label: 'Warehouse', shape: 'cylinder', color: 'orange', x: 546, y: 66, width: 146, height: 68, subgraphId: 'sg_same_shape' },

              { id: 'own_svc', label: 'Checkout API', shape: 'rect', color: 'blue', x: 42, y: 226, width: 146, height: 50, subgraphId: 'sg_same_color' },
              { id: 'own_dec', label: 'Eligible?', shape: 'diamond', color: 'blue', x: 226, y: 214, width: 132, height: 74, subgraphId: 'sg_same_color' },
              { id: 'own_job', label: 'Nightly Sync', shape: 'trapezoid-alt', color: 'blue', x: 396, y: 226, width: 146, height: 50, subgraphId: 'sg_same_color' },
              { id: 'own_evt', label: 'OrderPaid', shape: 'circle', color: 'blue', x: 584, y: 212, width: 78, height: 78, subgraphId: 'sg_same_color' },
            ],
            edges: [
              { id: 'eo_c1', source: 'own_svc', target: 'own_dec', kind: 'solid' },
              { id: 'eo_c2', source: 'own_dec', target: 'own_job', kind: 'dashed' },
              { id: 'eo_c3', source: 'own_job', target: 'own_evt', kind: 'solid' },
            ],
          },
        },
        {
          id: 'blk-colors-table',
          type: 'markdown',
          content: `### The eight colors (\`id["Label"]:::blue\`)
| Visual | Name | Hex | Often used for |
| --- | --- | --- | --- |
| [[color:gray]] | \`gray\` | \`#64748b\` | The default: context, nothing special |
| [[color:blue]] | \`blue\` | \`#2563eb\` | Ours, or the main subject |
| [[color:teal]] | \`teal\` | \`#0d9488\` | A second team, layer or category |
| [[color:green]] | \`green\` | \`#16a34a\` | Done, healthy, the goal |
| [[color:yellow]] | \`yellow\` | \`#ca8a04\` | In progress, needs attention |
| [[color:orange]] | \`orange\` | \`#ea580c\` | A third team, layer or category |
| [[color:red]] | \`red\` | \`#dc2626\` | Broken, risky, sensitive |
| [[color:purple]] | \`purple\` | \`#9333ea\` | Third-party, external |

The last column is habit, not a rule. What a color means in a diagram is whatever its key says.

### Good questions for color to answer
| Question | Example key |
| --- | --- |
| Who owns it? | blue = our team · teal = platform team · purple = third-party |
| How is it doing? | green = healthy · yellow = degraded · red = down |
| Which layer is it in? | blue = app · teal = data · orange = infrastructure |
| What does this proposal change? | green = new · yellow = modified · gray = untouched |`,
        },
        {
          id: 'blk-subgraphs-diag',
          type: 'diagram',
          title: 'Subgraphs: any color, solid or dashed',
          diagram: {
            direction: 'LR',
            subgraphs: [
              { id: 'sg_b', title: 'gray', color: 'gray', x: 24, y: 24, width: 192, height: 114 },
              { id: 'sg_s', title: 'blue', color: 'blue', x: 236, y: 24, width: 192, height: 114 },
              { id: 'sg_p', title: 'teal', color: 'teal', x: 448, y: 24, width: 192, height: 114 },
              { id: 'sg_sec', title: 'red · dashed', color: 'red', dashed: true, x: 120, y: 158, width: 204, height: 114 },
              { id: 'sg_ext', title: 'purple · dashed', color: 'purple', dashed: true, x: 344, y: 158, width: 204, height: 114 },
            ],
            nodes: [
              { id: 'n_b', label: 'Any nodes', shape: 'rect', color: 'gray', x: 44, y: 74, width: 152, height: 42, subgraphId: 'sg_b' },
              { id: 'n_s', label: 'Any nodes', shape: 'rect', color: 'gray', x: 256, y: 74, width: 152, height: 42, subgraphId: 'sg_s' },
              { id: 'n_p', label: 'Any nodes', shape: 'rect', color: 'gray', x: 472, y: 68, width: 144, height: 54, subgraphId: 'sg_p' },
              { id: 'n_sec', label: 'Any nodes', shape: 'rect', color: 'gray', x: 144, y: 206, width: 156, height: 46, subgraphId: 'sg_sec' },
              { id: 'n_ext', label: 'Any nodes', shape: 'rect', color: 'gray', x: 368, y: 208, width: 156, height: 44, subgraphId: 'sg_ext' },
            ],
            edges: [
            ],
          },
        },
        {
          id: 'blk-subgraphs-table',
          type: 'markdown',
          content: `### Subgraphs (\`%% @sg <id> x,y WxH color=<color> [dashed]\`)
A subgraph is a container in any of the same eight colors, so it follows the same color key as the nodes. The border is the only extra: **solid** for a firm grouping, **dashed** for a looser one (outside your control, optional, planned).

| Visual | Directive | Reads as |
| --- | --- | --- |
| [[subgraph:gray]] | \`color=gray\` | A plain grouping |
| [[subgraph:blue]] | \`color=blue\` | A group that is the key's blue |
| [[subgraph:red-dashed]] | \`color=red dashed\` | A looser group that is the key's red |

**Try a linked subgraph.** Open [[pg-order|Order Platform]] and Cmd/Ctrl-click the **Data Layer** title or empty area inside its frame. Hover the child’s numbered badge to trace the whole group. Nodes inside still have their own targets.

In **Edit**, select a group and choose an existing **Drill-Down Page**. For an unlinked group, **Nest → Diagram** copies its contents into a child diagram. **Collapse into one node** moves the detail there and leaves a linked subprocess. Gray neighbors show where the flow enters or leaves.`,
        },
      ],
    },

    'pg-order': {
      id: 'pg-order',
      title: 'Order Platform',
      parentId: null,
      order: 3,
      icon: 'layers',
      createdAt: NOW,
      updatedAt: NOW,
      blocks: [
        {
          id: 'blk-order-md',
          type: 'markdown',
          content: `**Try three branches.** Double-click the [[API Gateway]] or [[Order Engine]] box, or the title of the [[Data Layer]] group. Click the branching icon once to open the diagram in focus. Click its current breadcrumb to see the caption. Pin this pane or Cmd/Ctrl-click a branch to keep both diagrams visible. Hover the matching number in the child header to trace its source. Node colors show team ownership.`,
        },
        {
          id: 'blk-order-diag',
          type: 'diagram',
          title: 'L1: System Topology',
          diagram: {
            direction: 'LR',
            legend: { ...exampleTeamKey },
            subgraphs: [
              {
                id: 'sg_edge',
                title: 'Edge / DMZ',
                color: 'teal',
                x: 214,
                y: 52,
                width: 224,
                height: 220,
              },
              {
                id: 'sg_core_svc',
                title: 'Core Platform',
                color: 'blue',
                x: 474,
                y: 36,
                width: 244,
                height: 286,
              },
              {
                id: 'sg_data',
                title: 'Data Layer',
                color: 'orange',
                x: 758,
                y: 36,
                width: 214,
                height: 286,
                drillDownPageId: 'pg-data-layer',
              },
            ],
            nodes: [
              {
                id: 'web_client',
                label: 'Web / Mobile',
                shape: 'parallelogram',
                color: 'gray',
                x: 20,
                y: 136,
                width: 152,
                height: 52,
              },
              {
                id: 'api_gw',
                label: 'API Gateway',
                shape: 'subroutine',
                color: 'teal',
                x: 238,
                y: 134,
                width: 176,
                height: 56,
                subgraphId: 'sg_edge',
                drillDownPageId: 'pg-api-gw',
              },
              {
                id: 'order_engine',
                label: 'Order Engine',
                shape: 'subroutine',
                color: 'blue',
                x: 508,
                y: 96,
                width: 176,
                height: 56,
                subgraphId: 'sg_core_svc',
                drillDownPageId: 'pg-order-engine',
              },
              {
                id: 'fulfillment',
                label: 'Fulfillment Worker',
                shape: 'trapezoid-alt',
                color: 'blue',
                x: 508,
                y: 218,
                width: 176,
                height: 54,
                subgraphId: 'sg_core_svc',
              },
              {
                id: 'pg_db',
                label: 'Orders DB',
                shape: 'cylinder',
                color: 'orange',
                x: 790,
                y: 88,
                width: 150,
                height: 68,
                subgraphId: 'sg_data',
              },
              {
                id: 'event_bus',
                label: 'Order\nEvents',
                shape: 'circle',
                color: 'orange',
                x: 816,
                y: 202,
                width: 96,
                height: 96,
                subgraphId: 'sg_data',
              },
            ],
            edges: [
              { id: 'eo1', source: 'web_client', target: 'api_gw', kind: 'solid', label: 'HTTPS' },
              { id: 'eo2', source: 'api_gw', target: 'order_engine', kind: 'solid', label: 'gRPC' },
              { id: 'eo3', source: 'order_engine', target: 'pg_db', kind: 'thick', label: 'ACID tx' },
              { id: 'eo4', source: 'order_engine', target: 'event_bus', kind: 'dashed', label: 'OrderPaid' },
              { id: 'eo5', source: 'event_bus', target: 'fulfillment', kind: 'dashed', label: 'dispatch' },
            ],
          },
        },
      ],
    },

    'pg-api-gw': {
      id: 'pg-api-gw',
      title: 'API Gateway',
      parentId: 'pg-order',
      order: 0,
      icon: 'shield',
      createdAt: NOW,
      updatedAt: NOW,
      blocks: [
        {
          id: 'blk-gw-diag',
          type: 'diagram',
          title: 'L2: Request Guard & Routing',
          diagram: {
            direction: 'LR',
            legend: { green: 'Request goes through', red: 'Request rejected' },
            subgraphs: [
              { id: 'sg_guard', title: 'Policy Chain', color: 'gray', dashed: true, x: 210, y: 30, width: 416, height: 266 },
            ],
            nodes: [
              { id: 'req', label: 'HTTP Request', shape: 'parallelogram', color: 'gray', x: 24, y: 112, width: 148, height: 52 },
              { id: 'jwt', label: 'Verify JWT', shape: 'hexagon', color: 'gray', x: 238, y: 110, width: 152, height: 56, subgraphId: 'sg_guard' },
              { id: 'quota', label: 'Within Quota?', shape: 'diamond', color: 'gray', x: 446, y: 98, width: 148, height: 80, subgraphId: 'sg_guard' },
              { id: 'reject429', label: '401 / 429', shape: 'double-circle', color: 'red', x: 478, y: 208, width: 84, height: 84, subgraphId: 'sg_guard' },
              { id: 'upstream', label: 'Order Engine', shape: 'subroutine', color: 'green', x: 678, y: 110, width: 164, height: 56, drillDownPageId: 'pg-order-engine' },
              { id: 'otel', label: 'OTel Traces', shape: 'asymmetric', color: 'gray', x: 678, y: 216, width: 164, height: 48 },
            ],
            edges: [
              { id: 'eg1', source: 'req', target: 'jwt', kind: 'solid' },
              { id: 'eg2', source: 'jwt', target: 'quota', kind: 'solid', label: 'valid' },
              { id: 'eg3', source: 'jwt', target: 'reject429', kind: 'cross', label: 'invalid' },
              { id: 'eg4', source: 'quota', target: 'reject429', kind: 'cross', label: 'exceeded' },
              { id: 'eg5', source: 'quota', target: 'upstream', kind: 'thick', label: 'forward' },
              { id: 'eg6', source: 'quota', target: 'otel', kind: 'open-dashed', label: 'span' },
            ],
          },
        },
        {
          id: 'blk-gw-md',
          type: 'markdown',
          content:
            'Level 2 ingress pipeline inside `Edge / DMZ`. Enforces JWT verification, token-bucket rate limiting, and upstream routing to the [[Order Engine]]. Here color shows **what happens to the request**.',
        },
      ],
    },

    'pg-order-engine': {
      id: 'pg-order-engine',
      title: 'Order Engine',
      parentId: 'pg-order',
      order: 1,
      icon: 'cpu',
      createdAt: NOW,
      updatedAt: NOW,
      blocks: [
        {
          id: 'blk-oe-diag',
          type: 'diagram',
          title: 'L2: Checkout Workflow',
          diagram: {
            direction: 'LR',
            legend: { blue: 'Automated', yellow: 'Needs a person' },
            subgraphs: [],
            nodes: [
              { id: 'start_chk', label: 'CreateOrder', shape: 'stadium', color: 'blue', x: 24, y: 132, width: 146, height: 48 },
              { id: 'risk', label: 'Risk Score < 70?', shape: 'diamond', color: 'blue', x: 224, y: 116, width: 154, height: 80 },
              { id: 'manual_rev', label: 'Fraud Review', shape: 'trapezoid', color: 'yellow', x: 216, y: 254, width: 170, height: 52 },
              { id: 'pay_saga', label: 'Payment Saga', shape: 'subroutine', color: 'blue', x: 446, y: 128, width: 174, height: 56, drillDownPageId: 'pg-payment-saga' },
              { id: 'commit_db', label: 'Orders DB', shape: 'cylinder', color: 'blue', x: 684, y: 122, width: 146, height: 68 },
              { id: 'done_evt', label: 'OrderPaid', shape: 'circle', color: 'blue', x: 684, y: 242, width: 88, height: 88 },
            ],
            edges: [
              { id: 'eoe1', source: 'start_chk', target: 'risk', kind: 'solid' },
              { id: 'eoe2', source: 'risk', target: 'pay_saga', kind: 'solid', label: 'auto' },
              { id: 'eoe3', source: 'risk', target: 'manual_rev', kind: 'dashed', label: 'flagged' },
              { id: 'eoe4', source: 'manual_rev', target: 'pay_saga', kind: 'solid', label: 'approved' },
              { id: 'eoe5', source: 'pay_saga', target: 'commit_db', kind: 'thick', label: 'persist' },
              { id: 'eoe6', source: 'pay_saga', target: 'done_evt', kind: 'dashed', label: 'emit' },
            ],
          },
        },
        {
          id: 'blk-oe-md',
          type: 'markdown',
          content:
            'Level 2 checkout orchestration. Open the [[Payment Saga]] diagram to see when inventory is released. Here color shows **which steps need a person**.',
        },
      ],
    },

    'pg-payment-saga': {
      id: 'pg-payment-saga',
      title: 'Payment Saga',
      parentId: 'pg-order-engine',
      order: 0,
      icon: 'credit-card',
      createdAt: NOW,
      updatedAt: NOW,
      blocks: [
        {
          id: 'blk-ps-diag',
          type: 'diagram',
          title: 'L3: Reserve, Capture & Compensate',
          diagram: {
            direction: 'LR',
            legend: { blue: 'Our code', purple: 'Stripe (third-party)' },
            subgraphs: [
              { id: 'sg_stripe', title: 'Stripe API', color: 'purple', dashed: true, x: 432, y: 34, width: 212, height: 148 },
            ],
            nodes: [
              { id: 'res_inv', label: 'Reserve Stock', shape: 'rect', color: 'blue', x: 28, y: 84, width: 152, height: 52 },
              { id: 'auth_card', label: 'Idempotency Key', shape: 'hexagon', color: 'blue', x: 226, y: 84, width: 158, height: 52 },
              { id: 'stripe_cap', label: 'Charge Card', shape: 'rect', color: 'purple', x: 460, y: 84, width: 156, height: 52, subgraphId: 'sg_stripe' },
              { id: 'captured', label: 'Settled', shape: 'stadium', color: 'blue', x: 696, y: 86, width: 136, height: 48 },
              { id: 'release_inv', label: 'Release Stock', shape: 'rect', color: 'blue', x: 226, y: 226, width: 158, height: 52 },
              { id: 'saga_fail', label: 'Abort', shape: 'double-circle', color: 'blue', x: 492, y: 210, width: 88, height: 88 },
            ],
            edges: [
              { id: 'eps1', source: 'res_inv', target: 'auth_card', kind: 'solid' },
              { id: 'eps2', source: 'auth_card', target: 'stripe_cap', kind: 'bidirectional', label: 'POST /charges' },
              { id: 'eps3', source: 'stripe_cap', target: 'captured', kind: 'thick', label: '200 OK' },
              { id: 'eps4', source: 'stripe_cap', target: 'release_inv', kind: 'cross', label: 'declined' },
              { id: 'eps5', source: 'release_inv', target: 'saga_fail', kind: 'solid', label: 'compensated' },
            ],
          },
        },
        {
          id: 'blk-ps-md',
          type: 'markdown',
          content:
            'Level 3 distributed saga coordinating inventory reservation and external Stripe capture with automatic rollback. Color shows **whose code it is**; the failure path is already told by the `--x` arrows, so color does not repeat it.',
        },
      ],
    },

    'pg-data-layer': {
      id: 'pg-data-layer',
      title: 'Data Layer',
      parentId: 'pg-order',
      order: 2,
      icon: 'database',
      createdAt: NOW,
      updatedAt: NOW,
      blocks: [
        {
          id: 'blk-dl-diag',
          type: 'diagram',
          title: 'L2: OLTP, Cache & Analytics Pipeline',
          diagram: {
            direction: 'LR',
            legend: { blue: 'Live traffic (OLTP)', teal: 'Streaming', orange: 'Analytics / batch' },
            subgraphs: [],
            nodes: [
              { id: 'pg_primary', label: 'Postgres Primary', shape: 'cylinder', color: 'blue', x: 36, y: 74, width: 162, height: 68 },
              { id: 'redis', label: 'Redis Cache', shape: 'cylinder', color: 'blue', x: 36, y: 196, width: 162, height: 68 },
              { id: 'cdc', label: 'Debezium CDC', shape: 'parallelogram', color: 'teal', x: 274, y: 82, width: 164, height: 52 },
              { id: 'kafka', label: 'Kafka Topics', shape: 'circle', color: 'teal', x: 532, y: 54, width: 112, height: 112 },
              { id: 'dbt', label: 'Warehouse ETL', shape: 'trapezoid-alt', color: 'orange', x: 774, y: 82, width: 166, height: 52 },
              { id: 'bq', label: 'Analytics Store', shape: 'cylinder', color: 'orange', x: 782, y: 196, width: 150, height: 68 },
            ],
            edges: [
              { id: 'edl1', source: 'pg_primary', target: 'cdc', kind: 'thick', label: 'WAL' },
              { id: 'edl2', source: 'cdc', target: 'kafka', kind: 'dashed', label: 'events' },
              { id: 'edl3', source: 'kafka', target: 'dbt', kind: 'thick', label: 'micro-batch' },
              { id: 'edl4', source: 'dbt', target: 'bq', kind: 'solid' },
              { id: 'edl5', source: 'redis', target: 'pg_primary', kind: 'circle', label: 'read-through' },
            ],
          },
        },
        {
          id: 'blk-dl-md',
          type: 'markdown',
          content:
            'Level 2 persistence & streaming topology linked directly from the `Data Layer` subgraph of the [[Order Platform]]. Color shows the **kind of workload**.',
        },
      ],
    },

    'pg-sketches': {
      id: 'pg-sketches',
      title: 'Sketches',
      parentId: GUIDE_ID,
      order: 1,
      icon: 'pen-tool',
      createdAt: NOW,
      updatedAt: NOW,
      blocks: [
        {
          id: 'blk-sk-intro',
          type: 'markdown',
          content: `**Try a nested sketch.** Pin this pane with **Pin as sticky pane**, then double-click **Freeform Sketching** or click its pen icon. Cmd/Ctrl-click the box for a one-time split. Hover the box or the other pane’s header or edges to highlight both ends.

The sketch opens in focus. Click the current breadcrumb to read the full [[Freeform Sketching]] guide. The ↘ links open [[Images & Annotations]] and [[Sketch with AI]] as full pages.

Try [[pg-aaa7b6d1|Diagram overlays]] to hide and reveal a worked example on a diagram.`,
        },
        {
          id: 'blk-sk-map',
          type: 'diagram',
          title: 'Sketches Guide Index',
          diagram: {
            direction: 'LR',
            legend: { blue: 'Guide (double-click or use icon)', teal: 'Export / storage output' },
            subgraphs: [
              {
                id: 'sg_sk_guides',
                title: 'Sketch Capabilities',
                color: 'gray',
                x: 244,
                y: 26,
                width: 264,
                height: 264,
              },
            ],
            nodes: [
              {
                id: 'sk_entry',
                label: '+ Sketch Block',
                shape: 'stadium',
                color: 'gray',
                x: 28,
                y: 128,
                width: 156,
                height: 48,
              },
              {
                id: 'sk_canvas',
                label: 'Freeform Sketching',
                shape: 'subroutine',
                color: 'blue',
                x: 276,
                y: 66,
                width: 200,
                height: 52,
                subgraphId: 'sg_sk_guides',
                drillDownPageId: 'pg-sketch-canvas',
              },
              {
                id: 'sk_images',
                label: 'Images & Annotations',
                shape: 'subroutine',
                color: 'blue',
                x: 276,
                y: 140,
                width: 200,
                height: 52,
                subgraphId: 'sg_sk_guides',
                drillDownPageId: 'pg-sketch-images',
              },
              {
                id: 'sk_ai',
                label: 'Sketch with AI',
                shape: 'subroutine',
                color: 'blue',
                x: 276,
                y: 214,
                width: 200,
                height: 52,
                subgraphId: 'sg_sk_guides',
                drillDownPageId: 'pg-sketch-ai',
              },
              {
                id: 'sk_svg_out',
                label: '.excalidraw.svg\n& IndexedDB',
                shape: 'parallelogram-alt',
                color: 'teal',
                x: 568,
                y: 122,
                width: 172,
                height: 60,
              },
            ],
            edges: [
              { id: 'esk1', source: 'sk_entry', target: 'sk_canvas', kind: 'solid' },
              { id: 'esk2', source: 'sk_entry', target: 'sk_images', kind: 'solid' },
              { id: 'esk3', source: 'sk_entry', target: 'sk_ai', kind: 'solid' },
              { id: 'esk4', source: 'sk_canvas', target: 'sk_svg_out', kind: 'dashed' },
              { id: 'esk5', source: 'sk_images', target: 'sk_svg_out', kind: 'dashed' },
              { id: 'esk6', source: 'sk_ai', target: 'sk_svg_out', kind: 'dashed' },
            ],
          },
        },
        {
          id: 'blk-sk-demo',
          type: 'sketch',
          title: 'Live sketch: When to use each block',
          sketch: structuredClone(spiralSketch),
        },
        {
          id: 'blk-sk-controls',
          type: 'markdown',
          content: `### Try the sketch above

**Why does the sketch show only one circle?** In View, Cmd/Ctrl-click the purple **3D Scene** corner icon to open [[pg-ce474050|3D Scenes]] beside it. Look straight down, then tilt the camera to see the two turns separate.

- **Follow a link.** Click a corner icon or double-click a linked shape. The green heading opens a sketch. The blue heading opens Visual Grammar. Hover a linked shape or the other pane’s header to highlight the pair.
- **Make a link.** In Edit, select one unlinked shape and choose **Nest**. Choose Diagram, Sketch, 3D scene or Page. For a different view of the same example, add a tab instead.
- **Share.** Open the sketch menu and choose **Download editable SVG**.`,
        },
      ],
    },

    'pg-sketch-canvas': {
      id: 'pg-sketch-canvas',
      title: 'Freeform Sketching',
      parentId: 'pg-sketches',
      order: 0,
      icon: 'pen-tool',
      createdAt: NOW,
      updatedAt: NOW,
      blocks: [
        {
          id: 'blk-skc-demo',
          type: 'sketch',
          title: 'Example: Call Stack & Heap Memory Layout',
          sketch: makeMemoryLayoutSketch(),
        },
        {
          id: 'blk-skc-intro',
          type: 'markdown',
          content: `**Try moving the heap object.** In Edit, drag the green box and watch the connector follow. Double-click a box to change its label.

Use a sketch when placement matters. Use a diagram to trace a decision, or a 3D scene when changing the viewing angle reveals something.

**Reuse a picture.** Select the shapes, open **Library** and use **+** to save the selection. **Browse libraries** adds ready-made packs from the official Excalidraw catalog, and the library menu imports a file. Click or drag a saved item to place an editable copy.`,
        },
        {
          id: 'blk-skc-keys',
          type: 'markdown',
          content: `| Shortcut (in Edit mode) | Action |
| --- | --- |
| \`1\` – \`8\` | Select, Rectangle, Diamond, Ellipse, Arrow, Line, Freedraw Pen, Text |
| \`9\` / \`Cmd+V\` | Insert or paste an image directly onto the canvas |
| \`0\` | Eraser |
| \`Double-click shape\` | Add or edit text bound inside the shape or arrow |
| \`Space + Drag\` | Pan the canvas · \`Cmd/Ctrl + Scroll\`: zoom |
| \`Alt + Drag\` | Duplicate selected elements · \`Cmd/Ctrl + G\`: group |
| **Nest** | Select one unlinked shape and choose the type of child to create. In View, Cmd/Ctrl-click its corner icon to open it beside the sketch. |`,
        },
      ],
    },

    'pg-sketch-images': {
      id: 'pg-sketch-images',
      title: 'Images & Annotations',
      parentId: 'pg-sketches',
      order: 1,
      icon: 'image',
      createdAt: NOW,
      updatedAt: NOW,
      blocks: [
        {
          id: 'blk-ski-intro',
          type: 'markdown',
          content: `**Try a screenshot.** In Edit, paste a figure with Cmd/Ctrl + V or press 9 to insert an image. Draw an arrow to the part you want explained. The arrow remains editable separately from the image.

**Taking it elsewhere?** Choose **Download editable SVG** to carry the sketch and pasted image together. A compact JSON snippet alone can reference image files that exist only in your workspace.`,
        },
        {
          id: 'blk-ski-demo',
          type: 'sketch',
          title: 'Annotated Figure Pattern',
          sketch: makeImageAnnotationSketch(),
        },
        {
          id: 'blk-ski-table',
          type: 'markdown',
          content: `| Export / Import path | How sketches & images are handled |
| --- | --- |
| **Download icon on sketch** | Exports \`<title>.excalidraw.svg\` with embedded scene + images (renders anywhere and re-imports cleanly) |
| **Export Tree (.zip)** | Writes \`./assets/<sketch>.excalidraw.svg\` files and links them from Markdown via \`![Title](./assets/...)\` |
| **Copy / Download Page .md** | Includes compact \`excalidraw\` JSON fences |
| **JSON Backup** | Bundles workspace pages + all IndexedDB \`sketchFiles\` for a lossless backup |
| **Import** | Accepts \`.md\`, \`.mmd\`, \`.excalidraw\`, \`.excalidraw.svg\`, and \`.json\` backups |`,
        },
      ],
    },

    'pg-sketch-ai': {
      id: 'pg-sketch-ai',
      title: 'Sketch with AI',
      parentId: 'pg-sketches',
      order: 2,
      icon: 'sparkles',
      createdAt: NOW,
      updatedAt: NOW,
      blocks: [
        {
          id: 'blk-ska-intro',
          type: 'markdown',
          content: `**Ask for a small change.** Try “Highlight the green box and draw a second arrow from it to the original sketch.” The agent can read this tab and change just those elements using their IDs.

An agent can also place ready-made pictures. Try “Sketch a person, a server and a database, then connect them.” What it finds joins the same Library you see in the sketch editor. It can draw new shapes or add a 3D scene as a separate tab. For a close-up attached to one shape, use Nest.`,
        },
        {
          id: 'blk-ska-demo',
          type: 'sketch',
          title: 'Sketching with AI, step by step',
          sketch: makeAiCodrawSketch(),
        },
        {
          id: 'blk-ska-ref',
          type: 'markdown',
          content: `### Nest a detail where it belongs

Pick one free shape with Space, press Enter and choose **Sketch → Nest**. Ask for a close-up of that step. Send the request to an agent to link the child to that shape on this tab. An existing link is kept. To link an existing page, use a patch such as \`{"update":[{"id":"ai_you","link":"diaflex://pg-sketch-canvas"}]}\` in the source drawer. In View, click the new corner icon.

### Two ways to sketch with an AI

1. **Live in place (while \`pnpm dev\` is open):** Your AI agent uses \`.agents/skills/diaflex/SKILL.md\` to read \`/__diaflex/page\` and call \`POST /__diaflex/command\` (\`createPage\`, \`upsertDiagram\`, \`upsertSketch\`, \`patchSketch\`, \`addImageToSketch\`) so changes appear live on screen as you talk.
2. **Copy / paste anywhere:** Click \`</>\` on any sketch to copy its compact JSON, or paste a fenced \`excalidraw\` block into Markdown.

### In-place patch format (preserves your sketch & pasted images)
Paste this into a sketch's \`</>\` drawer (or let your AI send it via \`patchSketch\`):

\`\`\`json
{
  "update": [
    { "id": "ai_you", "backgroundColor": "#ffec99", "label": "Your Annotated Notes" }
  ],
  "add": [
    { "id": "new_box", "type": "rectangle", "x": 540, "y": 210, "width": 160, "height": 56, "backgroundColor": "#ffd8a8", "label": "Key Insight" },
    { "type": "arrow", "start": "ai_agent", "end": "new_box", "strokeStyle": "dashed" }
  ],
  "remove": []
}
\`\`\``,
        },
      ],
    },
  };

  return {
    pages,
    pinnedPageIds: [GUIDE_ID, 'pg-notes', 'pg-mappings'],
    panes: [
      {
        id: 'pane-grammar',
        pageId: GUIDE_ID,
        sticky: true,
        width: 460,
      },
      {
        id: 'pane-order',
        pageId: 'pg-order',
        sticky: false,
        width: 680,
      },
    ],
    activePaneId: 'pane-order',
    layoutMode: 'cols-2',
    splitColRatio: 0.38,
    splitRowRatio: 0.5,
    expandedPageIds: {
      [GUIDE_ID]: true,
      'pg-order': true,
      'pg-order-engine': true,
    },
    sidebarWidth: 256,
    sidebarCollapsed: false,
    colorKey: {},
    colorKeyVersion: 1,
  };
}
