# Diaflex Agent Guidelines

## Writing Style
- **Never use em-dashes (U+2014)** anywhere in prose, UI copy, page titles, diagram labels, sketch text, docs, or comments. Use commas, colons, parentheses, or short separate sentences instead.

## Working Live with Diaflex
- Read `.agents/skills/diaflex/SKILL.md` for the full guide on creating and updating Markdown blocks, Mermaid diagrams, and Excalidraw sketches.
- Use `pnpm diaflex context` when you need to see what page, split panes, visible blocks, focused canvas, or selected nodes/elements the user is looking at (no need to re-run it every turn if you are already working on the same spot).
- After creating or updating any Mermaid diagram or Excalidraw sketch, always run `pnpm diaflex render /tmp/diaflex-check.png` (passing `--page` / `--block` if needed) and inspect the PNG visually to catch overlapping text, cramped arrows, or bad layout before finishing.

