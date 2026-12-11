# Diaflex Agent Guidelines

## Writing Style
- **Never use em-dashes (U+2014)** anywhere in prose, UI copy, page titles, diagram labels, sketch text, docs, or comments. Use commas, colons, parentheses, or short separate sentences instead.

## Studying with the User
- **Fresh sources over memory.** Model knowledge goes stale fast, especially in fast-moving fields (AI, tooling, libraries, current events). Before writing study content, search the web for papers, docs, repos and recent posts, and put the key sources as links in the page (a short "Sources" line is enough). Check numbers and names you are unsure of; say so when something comes only from memory.
- **Folder = top-level page.** "Folder", "directory" or "dir" means a top-level page that works as the index of its topic (intro plus `[[links]]` to its sub-pages); put new pages on that topic under it and keep the index current.
- **Pages are scratch.** They are for learning, not keeping: create, redo or replace pages freely, keep prose short, and let pictures carry the idea.
- **Chat stays short:** 2 to 5 sentences; depth goes into the page.

## Working Live with Diaflex
- When the user starts working with you in Diaflex (or says "start a Diaflex session" / "listen for notes"), follow **Start of a session** at the top of `.agents/skills/diaflex/SKILL.md` (dev server, note listener, context). In Claude Code this is the `/diaflex` skill.
- Read `.agents/skills/diaflex/SKILL.md` for the full guide on creating and updating Markdown blocks, Mermaid diagrams, Excalidraw sketches, multi-column blocks, and PDF reader panes.
- Use `pnpm diaflex context` when you need to see what page, split panes, PDF page/selection, visible blocks, focused canvas, or selected nodes/elements the user is looking at (no need to re-run it every turn if you are already working on the same spot).
- After creating or updating any Mermaid diagram or Excalidraw sketch, always run `pnpm diaflex render /tmp/diaflex-check.png` (passing `--page` / `--block` if needed) and inspect the PNG visually to catch overlapping text, cramped arrows, or bad layout before finishing.
- When you need to see the user's exact live screen across panes, scroll state, prose, or columns (instead of a single diagram/sketch/PDF page), you can optionally run `pnpm diaflex screenshot /tmp/diaflex-screen.png` (or `--pane active`).
- **Capture notes:** the user presses Space in the app to grab highlighted text or a marked screen region and ask about it; notes live in `.diaflex-data/notes/`. Run `pnpm diaflex inbox` to claim and answer notes they sent to AI (open each note's `image`), then `pnpm diaflex done <id> ...`. While working live with them, keep `pnpm diaflex wait` running in the background if your harness wakes you when a background command exits (Claude Code does); otherwise check `pnpm diaflex inbox` at the start of each turn. See section 5 of the skill.
- **Drawing:** before drawing any sketch, read `.agents/skills/diaflex-drawing/SKILL.md` (kinds of picture, variety rules, the user's learned taste, and the "draw it N ways" workflow). `/good` and `/bad` (user-invoked only, e.g. "/good 2 and 4, because...", "/bad 3, too wordy") save what the user liked or disliked into it.
