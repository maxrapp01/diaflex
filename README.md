# Diaflex

Diaflex is a local study workspace. Ask a coding agent to explain something, then follow a step into a closer diagram, compare two examples side by side, or change a value in a 3D scene. The result is a page you can edit, with Markdown, Mermaid diagrams, Excalidraw sketches and links between them.

**Bring your own agent or use the editor on its own.** Diaflex has no built-in model, account or API key. The live connection uses a terminal command in this checkout.

![The Guide beside an editable lesson showing why orders with scores of 69 and 70 take different paths](docs/checkout.png)

## Run it locally

Use Git, **Node.js 24**, **pnpm 10** and a desktop browser. If you have Node but no pnpm, run `npm install --global pnpm@10.30.3`. If you forked Diaflex, use your fork's clone URL below.

```sh
git clone https://github.com/maxrapp01/diaflex.git
cd diaflex
pnpm install --frozen-lockfile
pnpm dev
```

Open the **Local** URL printed by Vite, usually [localhost:5173](http://localhost:5173). Leave the terminal running and the browser tab open. You should see **Guide** beside **Order Platform**. Double-click **Order Engine** to find the rule that decides which orders need review.

In a second terminal in the same folder, try the [sample lesson](examples/checkout.md).

```sh
pnpm diaflex start
pnpm diaflex create --title "Who reviews the order?" --file examples/checkout.md --reveal
```

The first command shows what an agent sees: the page you have open, what is on your screen and which guide covers which task. The second opens the lesson shown above. It creates a new page each time.

## Ask for an explanation

Open this **same folder** in an agent that can read files and run local commands. Paste this into its chat, replacing the topic with your own.

> Read AGENTS.md and .agents/skills/diaflex/SKILL.md. In Diaflex, create and show me a page about why the second lookup for a book can be faster than the first. Trace the same book through both requests. Draw the cache hit and miss, then check the diagram.

For a follow-up, try “Add a sequence diagram in another tab showing both requests” or “Show me what happens if the price changes.” The agent can inspect the open page and edit it in place. Click the browser tab you want it to follow if several are open.

Everything an agent needs in this folder comes with the clone, with nothing to install or configure. The instructions are plain Markdown, and the live connection is a terminal command.

| Tool | What it picks up by itself |
| --- | --- |
| Claude Code | `CLAUDE.md`, `.claude/skills/` (links to `.agents/skills/`) and the optional hooks in `.claude/settings.json` |
| Codex, OpenCode, Antigravity | `AGENTS.md` and `.agents/skills/` |
| Gemini CLI | `GEMINI.md`, which includes `AGENTS.md` |
| GitHub Copilot | `.github/copilot-instructions.md` |
| Anything else that can run commands | Ask it to read `AGENTS.md`, as in the prompt above |

### Use it from another repository

Run this once. It adds one small skill, `use-diaflex`, to `~/.agents/skills`, where Codex, OpenCode and Antigravity look for skills that work everywhere. Claude Code reads only `~/.claude/skills`, so that folder gets a link to it.

```sh
pnpm diaflex install-skill
```

Then open an agent in any project and ask “Explain how login works here, in Diaflex.” The skill points to this folder, so updates here apply right away. Run it again if you move the folder, or add `--remove` to undo it. The agent may ask for permission to read and run files outside its project.

### Ask about one part of a page or PDF

1. Highlight text and press **Space**, or press **Space** and mark a region. To ask about anything else, press **Space** twice with nothing selected. It works for a new topic or a follow-up such as “I’m lost”. Type a question and choose **Send**. **Queue** saves a draft for later.
2. **Send saves a local request.** If no chat is listening, tell your agent “Read AGENTS.md and answer my sent Diaflex notes.” It can do this once without a background process.
3. Press **N** for the queue. Open **History** to jump to the answer. The pinned **Notes** page is a separate study index. Ask “add this to Notes” for a reminder or “map this” for a concept in **Mappings**.

For automatic pickup, explicitly ask the agent to “listen for my Diaflex notes” or use `/listen` if available. Background support varies by tool. See the [listener instructions](.agents/skills/listen/SKILL.md) for setup and stopping.

### Keep an explanation folded into the page

Highlight a phrase and press **Space**. Choose **Write**, **Sketch** or **Diagram**, then **Toggle**. Ask your agent to answer the sent note. The answer appears collapsed below the selected paragraph. Click the chevron or open the answer from History.

To make one yourself, switch to **Edit** and choose **Add Toggle**. Name it, press **Enter**, then use **+** beside the title to add text, diagrams, sketches, 3D scenes, columns or another toggle. Add images in the sketch editor. **Wrap in toggle** folds an existing block, and **Unwrap toggle** puts the contents back on the page. Each pane remembers which toggles you opened during this session.

[See a Markdown example and the command for inserting an explanation](.agents/skills/diaflex/references/actions.md#collapsible-explanations).

### Using a chat without terminal access

Ask for “Markdown with a fenced mermaid flowchart, one statement per line, using simple node IDs.” Click **+** beside **Pages**, paste the Markdown including the fence into the text editor, then press **Esc**. You can also use **Import file** beside **Pages** to load a `.md` file. Diaflex supports flowcharts and a [subset of sequence diagrams](.agents/skills/diaflex/references/diagrams.md#diaflex-mermaid-conventions-for-diagram-blocks).

## Where your work goes

- `pnpm dev` saves the workspace, imported files, shared sketch library, captured questions and your drawing preferences under **`.diaflex-data/`**. The CLI exchanges commands in **`.diaflex-bridge/`**. Git ignores both. Forks and clones start with the example pages.
- Stop the server and copy `.diaflex-data/` before deleting a checkout. The browser also stores local state, including preferences and 3D presets. An empty checkout can import existing browser data from the same origin. Use a separate browser profile or a separate port for an independent workspace.
- Keep the dev server local. Tools with access to the project can read and change the workspace. A region capture can include a screenshot of the whole Diaflex window. Only share material you want your chosen agent to process.
- **Export → Copy .md** gives editable page source. Review exports, screenshots and changes to agent instructions before sharing them.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The CLI cannot load a `.ts` file | Check `node -v` in the agent's terminal too. Use Node 24 and rerun the install. |
| Health fails or reports zero tabs | Use `pnpm dev` in this checkout and open the URL in `result.url`. Keep one server per checkout. A static build or `pnpm preview` lacks the live bridge and capture queue. |
| Port 5173 is busy | Open the actual Local URL, or choose a free port with `pnpm dev --port 5180 --strictPort`. The CLI finds this checkout through files. |
| Send seems stuck | Ask the agent to run `pnpm diaflex inbox --peek`. Check **N** for drafts and `pnpm diaflex notes` for questions already claimed by a chat. |
| The agent works in a different sandbox | Give it the same checkout and local terminal, or use the Markdown workflow. A cloud clone cannot see your browser or queue. |

## For agents and contributors

Start with [AGENTS.md](AGENTS.md). The [Diaflex skill](.agents/skills/diaflex/SKILL.md) documents the CLI, JSON actions, diagrams and capture workflow. The [drawing guide](.agents/skills/diaflex-drawing/SKILL.md) and [3D reference](src/scene/README.md) cover the other canvases. You can read these files directly in any tool. Run `pnpm diaflex help` for the command list.

To check a change, install the test browser once, then run the suite and build.

```sh
pnpm exec playwright install chromium --only-shell
pnpm test
pnpm build
```

On Linux machines missing browser libraries, use `pnpm exec playwright install --with-deps chromium --only-shell`. The first-run test starts an isolated server, submits a question, writes an answer through the CLI and reopens it from disk.
