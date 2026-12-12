import test from 'node:test';
import assert from 'node:assert/strict';
import { planConcepts, conceptList } from '../src/store/concepts.ts';
import { shelve, restoreBranch, expireTrash, DAY } from '../src/store/pageShelf.ts';

const state = { pages: { lesson: { id: 'lesson', title: 'Storage', blocks: [], parentId: null, order: 0 } }, panes: [] };
const db = { title: 'FoundationDB', category: 'Database', summary: 'Stores key-value pairs.' };
const fs = { title: '3FS', aliases: ['Fire-Flyer'], category: 'File system', summary: 'Shared files.',
  sourcePageId: 'lesson', links: [{relation: 'uses', target: db.title}] };

test('one pinned index can reuse aliases, merge sources and preserve personal blocks', () => {
  const {pages, result} = planConcepts(state, [fs, db]);
  const {pageId, indexId} = result;
  assert.equal(pages[pageId].parentId, indexId);
  assert.equal(pages[indexId].conceptIndex, true);
  pages[pageId].blocks.push({type:'markdown',content:'My note'});
  const next = planConcepts({pages}, {...fs, title:'fire-flyer', sourcePageId:indexId, summary:'Updated.'});
  assert.equal(next.result.pageId, pageId);
  assert.equal(next.result.indexId, indexId);
  assert.equal(next.pages[pageId].blocks[0].content,'My note');
  assert.equal(next.pages[pageId].concept.links.length,1);
  assert.deepEqual(next.pages[pageId].concept.sourcePageIds, ['lesson',indexId]);
  assert.equal(conceptList(next.pages, 'fire-flyer')[0].summary,'Updated.');
  assert.equal(pages[pageId].concept.summary, fs.summary);
});

test('links survive moves and renames, can be revised, and honor the recovery period', () => {
  const {pages, result} = planConcepts(state,[fs,db]);
  const target=result.mapped[1].pageId;
  pages[target].parentId='lesson';
  pages[target].title='FDB';
  assert.equal(conceptList(pages,'3FS')[0].links[0].target,'FDB');
  const removed=shelve({...state,pages},target,true,0);
  assert.equal(conceptList(removed.pages)[0].links.length,0);
  assert.throws(()=>planConcepts(removed,{...db,title:'FDB'}),/Restore/);
  assert.equal(conceptList(restoreBranch(removed,target,DAY).pages,'3fs')[0].links.length,1);
  assert.equal(expireTrash(removed,31*DAY).pages[result.pageId].concept.links.length,0);
  assert.equal(planConcepts({pages},{...fs,links:[],replaceLinks:true}).pages[result.pageId].concept.links.length,0);
});

test('reject invalid batches before any concepts are created', () => {
  assert.throws(()=>planConcepts(state,fs),/target/);
  assert.throws(()=>planConcepts(state,[fs,db,{...fs,title:'Fire-Flyer'}]),/duplicate/);
  assert.throws(()=>planConcepts(state,{...db,sources:[{url:'javascript:alert(0)'}]}),/web links/);
  assert.deepEqual(Object.keys(state.pages),['lesson']);
});
