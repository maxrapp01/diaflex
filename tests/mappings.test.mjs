import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateMappings } from '../src/store/migrateMappings.ts';

test('Mappings preserves page IDs, personal content and references on repeated loads', () => {
  const personal = { id: 'my-note', type: 'markdown', content: 'Keep my note' };
  const old = {
    root: { id: 'root', title: 'Concepts', conceptIndex: true, blocks: [] },
    fs: { id: 'fs', parentId: 'root', title: '3FS', blocks: [personal], concept: {
      category: 'File system', aliases: ['Fire-Flyer'], summary: 'Shared files.',
      links: [{relation: 'uses', target: 'db'}], sourcePageIds: ['lesson'],
      sources: [{ title: 'Docs', url: 'https://example.org/' }],
    } },
    db: { id: 'db', title: 'FoundationDB', blocks: [] },
    lesson: { id: 'lesson', title: 'Training', blocks: [] },
  };
  const pages = migrateMappings(old);
  assert.equal(pages.root.title, 'Mappings');
  assert.equal(pages.fs.parentId, 'root');
  assert.equal(pages.fs.blocks[1], personal);
  assert.equal(pages.fs.concept, undefined);
  const text = pages.fs.blocks[0].content;
  for (const ref of ['[[db|FoundationDB]]','[[lesson|Training]]','[Docs](https://example.org/)','Fire-Flyer']) {
    assert.ok(text.includes(ref));
  }
  assert.deepEqual(migrateMappings(pages), pages);
  assert.equal(old.fs.blocks.length, 1);
});
