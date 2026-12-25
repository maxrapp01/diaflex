import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';

const skills = '.agents/skills';
const docs = ['README.md', 'AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md', 'src/scene/README.md',
  ...readdirSync(skills, { recursive: true }).filter(f => f.endsWith('.md')).map(f => join(skills, f))];
const read = file => readFileSync(file, 'utf8');
const slug = heading => heading.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');

test('every guide an agent is sent to exists in a clone', () => {
  for (const doc of docs) {
    for (const [, file, anchor] of read(doc).replace(/^(`{3,})[\s\S]*?^\1/gm, '')
      .matchAll(/\]\((?!https?:|diaflex:)([^)#\s]*)(?:#([^)\s]+))?\)/g)) {
      const target = file ? join(dirname(doc), file) : doc;
      assert.ok(existsSync(target), `${doc} links to ${target}`);
      if (anchor) assert.ok(read(target).match(/^#+ .+$/gm).some(h => slug(h.replace(/^#+ /, '')) === anchor), `${doc}: ${target}#${anchor}`);
    }
    for (const [file] of read(doc).matchAll(/\.agents\/skills\/[\w./-]+\.md/g)) assert.ok(existsSync(file), `${doc} names ${file}`);
  }
  for (const name of readdirSync(skills)) {
    assert.match(read(join(skills, name, 'SKILL.md')), new RegExp(`^---\\nname: ${name}\\ndescription:`));
    assert.equal(realpathSync(join('.claude/skills', name)), realpathSync(join(skills, name)));
  }
});

test('the guides only name commands the CLI has', () => {
  const help = execFileSync(process.execPath, ['scripts/diaflex.mjs', 'help'], { encoding: 'utf8' });
  const known = new Set([...[...help.matchAll(/pnpm diaflex ([a-z-]+)/g)].map(m => m[1]), 'help']);
  for (const doc of docs) for (const [, command] of read(doc).matchAll(/pnpm (?:--silent )?diaflex ([a-z][a-z-]+)/g)) {
    assert.ok(known.has(command), `${doc}: ${command}`);
  }
});

test('study data stays out of Git', () => {
  for (const file of ['.diaflex-data/workspace.json', '.diaflex-data/drawing-taste.md', '.diaflex-bridge/x']) {
    assert.equal(execFileSync('git', ['check-ignore', file], { encoding: 'utf8' }).trim(), file);
  }
});
