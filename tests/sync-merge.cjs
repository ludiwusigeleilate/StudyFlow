'use strict';
const assert=require('node:assert/strict');
const {mergeStudySnapshots,contentOf}=require('../electron/sync-merge.cjs');
const snap=(tasks=[],notes=[],sessions=[],checkins=[])=>({tasks,notes,sessions,checkins,
  profile:{nickname:'甲',examYear:2028},settings:{reminderEnabled:true,reminderTime:'10:00'},
  examDate:'',mode:'flex',theme:'dark',page:'plan'});
const a={id:1,title:'高数',done:false};const b={id:2,title:'408',done:false};
const base=snap([a]);
let result=mergeStudySnapshots(base,snap([a,b]),snap([{...a,done:true}]));
assert.equal(result.conflicts.length,0);assert.equal(result.snapshot.tasks.length,2);
assert.equal(result.snapshot.tasks[0].done,true);
assert.equal(result.snapshot.theme,'dark');
const editLocal=snap([{...a,title:'数学一'}]);
const editRemote=snap([{...a,title:'数学二'}]);
result=mergeStudySnapshots(base,editLocal,editRemote);
assert.equal(result.conflicts[0].key,'tasks:1:title','same field concurrent edits must not silently overwrite');
result=mergeStudySnapshots(base,editLocal,editRemote,{resolutions:{'tasks:1:title':'remote'}});
assert.equal(result.conflicts.length,0);assert.equal(result.snapshot.tasks[0].title,'数学二');
result=mergeStudySnapshots(base,editLocal,snap([{...a,done:true}]));
assert.equal(result.conflicts.length,0,'independent fields on the same task must auto-merge');
assert.equal(result.snapshot.tasks[0].title,'数学一');assert.equal(result.snapshot.tasks[0].done,true);
assert.equal(mergeStudySnapshots(base,snap([]),snap([{...a,done:true}])).conflicts.length,1,'delete-vs-edit must conflict');
assert.equal(mergeStudySnapshots(null,snap([a]),snap([a,b])).snapshot.tasks.length,2,'first sync can union disjoint data');
assert.equal(mergeStudySnapshots(base,snap([a],[],[],['2026-10-12']),snap([a],[],[],['2026-10-11'])).snapshot.checkins.length,2);
assert.equal(mergeStudySnapshots(base,snap([{...a}],[],[],[]),snap([{...a}],[],[],[])).needsUpload,false);
// 远端 JSONB 打乱对象键顺序但内容相同时，不得误判为任何一方修改。
const ordered={id:1,title:'高数',done:false,seriesId:'series-1',dependsOn:[7]};
const reordered={done:false,dependsOn:[7],seriesId:'series-1',title:'高数',id:1};
const keyBase=snap([ordered]);
const keyResult=mergeStudySnapshots(keyBase,snap([{...reordered}]),snap([{...reordered}]));
assert.equal(keyResult.conflicts.length,0,'same content with different key order must not conflict');
assert.equal(keyResult.needsUpload,false,'key order alone must not trigger an upload');
assert.equal(keyResult.needsDownload,false,'key order alone must not trigger a download');
const extracted=contentOf(snap([a]));assert.equal('theme' in extracted,false);
console.log('PASS SYNC MERGE: three-way merge, conflict resolution, deletions, JSON key order and device-local separation');
