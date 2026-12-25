# Mermaid diagrams

Read this before writing or changing a flowchart or sequence diagram.

## Diaflex Mermaid Conventions (for `diagram` blocks)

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

- Use `flowchart TD` or `flowchart LR`. A chain of more than four or five steps usually reads better as `TD`, since a wide one shrinks to fit the pane. Changing the direction lays the diagram out again. Keep labels short. Semantic shapes: `["Process"]`, `("Activity")`, `(["Start/End"])`, `[["Subprocess"]]`, `[("Data Store")]`, `{"Decision?"}`, `[/"Input"/]`, `[\"Output\"\]`.
- Ordinary Mermaid shorthand works: `A --> B --> C`, `A & B --> C`, `A -- label --> B`. Arrows join boxes, not groups. Hyphens and dots in IDs become underscores. Check `warnings` in the reply for any line the canvas could not show.
- Attach Diaflex directives as standard Mermaid comments:
  - `%% @legend <color> <meaning>` (colors: `gray`, `blue`, `teal`, `green`, `yellow`, `orange`, `red`, `purple`)
  - `%% @drill <node_or_subgraph_id> <target_page_id>`
  - `%% @pos <node_id> <x>,<y> <w>x<h>` (optional; omit to let Diaflex auto-layout)

**Overlay: strokes on top of a diagram.** Read the captured tab by ID and check its `@pos` or `@sg` dimensions. Each `@overlay` group follows one node or subgraph by stable ID. Coordinates start at that object's top left, even after a move. Use compact Excalidraw shapes, lines, arrows, text and freedraw without links or files. `setOverlay` replaces only that anchor's group. Include the old elements you want to keep. An empty elements array clears that group. Inspect the usual render (overlay included), and use `--clean` for the underlying diagram. Leave labels and links legible. Never switch tabs to verify. Use a separate sketch tab for a full scene.
