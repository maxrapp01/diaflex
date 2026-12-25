import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve('.');
const run = (home, cwd, ...args) => {
  try {
    return JSON.parse(execFileSync(process.execPath, [path.join(root, 'scripts/diaflex.mjs'), 'install-skill', ...args],
      { cwd, env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8' }));
  } catch (error) { return JSON.parse(error.stdout); }
};

test('Agents in other repositories get a skill that points at this checkout', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'diaflex-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const files = ['.claude', '.agents'].map(dir => path.join(home, dir, 'skills/use-diaflex/SKILL.md'));

  assert.equal(run(home, home).ok, true);
  assert.ok(fs.lstatSync(path.dirname(files[0])).isSymbolicLink());
  assert.equal(fs.realpathSync(files[0]), fs.realpathSync(files[1]), 'one file, linked for Claude Code');
  const text = fs.readFileSync(files[0], 'utf8');
  assert.match(text, /^---\nname: use-diaflex\ndescription:/);
  // The same name would hide the project's own skill in Claude Code.
  assert.ok(!fs.existsSync('.agents/skills/use-diaflex'));
  const paths = [...text.matchAll(/[`"](\/[^`"]+\.(?:md|mjs))[`"]/g)].map(m => m[1]);
  assert.ok(paths.length >= 3);
  for (const file of paths) assert.ok(file.startsWith(root) && fs.existsSync(file), file);
  for (const [, heading] of text.matchAll(/"((?:Writing|Studying)[^"]+)"/g)) assert.match(fs.readFileSync('AGENTS.md', 'utf8'), new RegExp('^## ' + heading, 'm'));

  assert.equal(run(home, home).ok, true, 'running it again refreshes it');
  assert.equal(run(home, home, '--remove').removed.length, 2);
  for (const file of files) assert.ok(!fs.lstatSync(path.dirname(file), { throwIfNoEntry: false }), file);

  fs.mkdirSync(path.dirname(files[1]), { recursive: true });
  fs.writeFileSync(files[1], 'My own skill');
  assert.match(run(home, home).error, /not written by Diaflex/);
  assert.match(run(home, home, '--remove').error, /not written by Diaflex/);
  assert.equal(fs.readFileSync(files[1], 'utf8'), 'My own skill');
  assert.ok(!fs.existsSync(files[0]), 'nothing is half installed');
});
