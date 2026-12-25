/**
 * One small skill in the user's home folder, so an agent working in any other repository
 * knows where Diaflex is. It points at the guides in this checkout and copies none of them.
 */
import fs from 'node:fs';
import path from 'node:path';

// Not "diaflex": Claude Code prefers a personal skill over a project skill with the same
// name, so that would hide the full guide inside this checkout.
export const SKILL_NAME = 'use-diaflex';
const MARK = '<!-- Written by `pnpm diaflex install-skill`. Run it again after moving the checkout. -->';
/** Codex, OpenCode and Antigravity read this one. */
const SHARED = '.agents/skills';
/** Claude Code reads only its own folder, so that gets a link to the shared one. */
const CLAUDE = '.claude/skills';

export function skillText(root) {
  const cli = `node ${JSON.stringify(path.join(root, 'scripts/diaflex.mjs'))}`;
  return `---
name: ${SKILL_NAME}
description: >-
  Explain or map something in Diaflex, the user's local study app, while working in any other repository.
  Use when the user says "use Diaflex", "explain this in Diaflex", "make me a Diaflex page", "add to my
  Diaflex notes" or "map this in Diaflex". Inside the Diaflex checkout itself, use its own diaflex skill instead.
---

${MARK}

# Use Diaflex from another repository

Diaflex lives in \`${root}\`. Stay in the repository you are in and run its commands like this:

\`\`\`bash
${cli} start
\`\`\`

Its guides write \`pnpm diaflex <command>\`. Run \`${cli} <command>\` instead. File paths in the guides are relative to \`${root}\`.

1. Run \`start\`. It shows what the reader has open and which guide covers what. If nothing answers, run \`pnpm -C ${JSON.stringify(root)} dev\` once in the background, give the reader the Local URL it prints and wait until \`health\` counts a tab. If a server runs without a tab, ask them to open its URL.
2. Read \`${path.join(root, '.agents/skills/diaflex/SKILL.md')}\` and the sections "Writing Style" and "Studying with the User" in \`${path.join(root, 'AGENTS.md')}\`. They say how the reader likes to learn. Open another guide only when the task needs it.
3. Read the code or document in question before explaining it. Use its real names and values, and say which file each comes from.
4. Run \`find "<topic>"\` first, then extend a page that already covers it or \`create\` one. Pass \`--reveal\` when the reader wants to see it now. Check and render it as the guide says.
5. Reply in 2 to 5 sentences with the page title. The explanation goes in the page.

Write nothing about Diaflex into the current repository, and change nothing in the Diaflex folder by hand. Only start listening for notes when asked.
`;
}

/** Writes one skill and links it for Claude Code, or removes both. A skill of that name from elsewhere is left alone. */
export function installSkill(root, home, { remove = false } = {}) {
  const [shared, claude] = [SHARED, CLAUDE].map(folder => path.join(home, folder, SKILL_NAME));
  const present = dir => fs.lstatSync(dir, { throwIfNoEntry: false });
  const file = dir => path.join(dir, 'SKILL.md');
  // A link whose target is gone is a leftover of ours.
  const ours = dir => fs.existsSync(file(dir)) ? fs.readFileSync(file(dir), 'utf8').includes(MARK)
    : present(dir).isSymbolicLink() && path.resolve(path.dirname(dir), fs.readlinkSync(dir)) === shared;
  const found = [claude, shared].filter(present);
  const foreign = found.find(dir => !ours(dir));
  if (foreign) return { ok: false, error: `${foreign} was not written by Diaflex. Move it away first.` };
  for (const dir of found) {
    if (present(dir).isSymbolicLink()) { fs.unlinkSync(dir); continue; }
    fs.unlinkSync(file(dir));
    // Only the folder this command made. Anything the user added keeps it in place.
    if (!fs.readdirSync(dir).length) fs.rmdirSync(dir);
  }
  if (remove) return { ok: true, removed: found };
  fs.mkdirSync(shared, { recursive: true });
  fs.writeFileSync(file(shared), skillText(root));
  fs.mkdirSync(path.dirname(claude), { recursive: true });
  if (present(claude)) fs.writeFileSync(file(claude), skillText(root));
  else fs.symlinkSync(shared, claude, 'junction');
  return { ok: true, installed: file(shared), linkedFor: { 'Claude Code': claude },
    next: 'Start a new agent session in any repository and ask it to explain something in Diaflex.' };
}
