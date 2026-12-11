---
name: like
description: >-
  /like: save what the user liked (or did not like) about Diaflex drawings into the diaflex-drawing guide
  as general, transferable lessons. Only when the user invokes it, e.g. "/like 2 and 4, the arrows tell
  the story" or "/like not 3, too wordy".
disable-model-invocation: true
---

# Learn from the user's picks

Only run this when the user invoked it (`/like ...`). Dislikes count too ("/like not 3, too wordy"). It edits `.agents/skills/diaflex-drawing/SKILL.md`.

1. **Gather the evidence.** Take the user's words verbatim. Find the drawings they mean (the latest "N ways" page or the tabs they name; `pnpm diaflex context` shows where they are). Render each one they refer to, liked and disliked, and look at it.
2. **Find the reason, not the look.** For each pick, ask what made it work for understanding (it showed change over time, the quantity was visible at a glance, the metaphor matched the mechanism, there was one focal point, ...). Phrase each lesson so it applies to a different kind of picture too. Never write a rule like "use a 2x2 grid" or "draw a kitchen".
3. **Update the guide**, in `diaflex-drawing`:
   - **Learned preferences:** add or strengthen a principle (with today's date and a few words of evidence). If it overlaps an existing one, merge them. Keep about 15 at most; drop or merge the weakest.
   - **Disliked:** add what did not work and why, if the user said so.
   - **Recent rounds:** fill in the "Picked (and why)" cell of that round.
   - Leave the kinds-of-picture table and the variety rules alone unless the user explicitly asks; liking one kind is not a reason to drop others.
4. **Report** in 2 to 4 lines: what you added, merged or changed.

No em-dashes anywhere.
