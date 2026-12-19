import assert from 'node:assert/strict';
import { copyStudySnapshot, createSaveQueue } from '../src/lib/save-queue.mjs';

const original = { tasks: [{ id: 1, title: '考研数学' }], notes: [], sessions: [], checkins: [] };
const reactiveLike = new Proxy(original, {});
assert.throws(() => structuredClone(reactiveLike), /cloned|clone/i);
const plain = copyStudySnapshot(reactiveLike);
assert.deepEqual(structuredClone(plain), original);
original.tasks[0].title = '408';
assert.equal(plain.tasks[0].title, '考研数学', 'clone must not observe future mutation');

let releaseFirst;
let calls = [];
let failed = '';
let first = true;
const queue = createSaveQueue(async snapshot => {
  calls.push(snapshot.tasks[0].title);
  if (first) {
    first = false;
    await new Promise(resolve => { releaseFirst = resolve; });
  }
  return { ok: true };
}, error => { failed = error.message; });
queue.enqueue({ ...plain, tasks: [{ id: 1, title: '首次修改' }] });
queue.enqueue({ ...plain, tasks: [{ id: 1, title: '中间修改' }] });
queue.enqueue({ ...plain, tasks: [{ id: 1, title: '最终修改' }] });
releaseFirst();
await queue.flush();
assert.deepEqual(calls, ['首次修改', '最终修改'], 'rapid edits should coalesce only pending snapshots');
assert.equal(failed, '');

let attempts = 0;
const broken = createSaveQueue(async () => {
  attempts++;
  return attempts === 1 ? { ok: false, error: '磁盘不可写' } : { ok: true };
}, error => { failed = error.message; });
broken.enqueue(plain);
await broken.flush();
assert.equal(failed, '磁盘不可写');
assert.equal(broken.failed, true);
broken.retry(plain);
await broken.flush();
assert.equal(attempts, 2);
assert.equal(broken.failed, false);
console.log('PASS SAVE QUEUE: Vue Proxy isolation, coalescing, error recovery');

const syncCalls=[];
const syncFailure=createSaveQueue((snapshot,base)=>{
  syncCalls.push([snapshot,base]);
  if(syncCalls.length===1)throw Error('本地桥接失败');
  return {ok:true};
},error=>{failed=error.message;});
syncFailure.enqueue({v:1},{v:0});
syncFailure.enqueue({v:2},{v:1});
await syncFailure.flush();
assert.equal(failed,'本地桥接失败');
syncFailure.retry({v:2});
await syncFailure.flush();
assert.deepEqual(syncCalls,[[{v:1},{v:0}],[{v:2},{v:0}]]);
assert.equal(syncFailure.failed,false);
