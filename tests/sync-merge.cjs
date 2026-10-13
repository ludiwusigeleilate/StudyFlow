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
const extracted=contentOf(snap([a]));assert.equal('theme' in extracted,false);
console.log('PASS SYNC MERGE: three-way merge, conflict resolution, deletions and device-local separation');

const baseline=snap([{id:91,title:'并行专注',actual:0}]);
const deviceA=snap([{id:91,title:'并行专注',actual:25}],[],[{id:900,taskId:91,date:'2026-10-13',minutes:25}]);
const deviceB=snap([{id:91,title:'并行专注',actual:25}],[],[{id:901,taskId:91,date:'2026-10-13',minutes:25}]);
const parallel=mergeStudySnapshots(baseline,deviceA,deviceB);
assert.equal(parallel.conflicts.length,0);assert.equal(parallel.snapshot.tasks[0].actual,50,'task total derives from merged unique sessions');
assert.equal(mergeStudySnapshots(parallel.snapshot,parallel.snapshot,parallel.snapshot).snapshot.tasks[0].actual,50,'repeat sync cannot double-count a session');

const compactLocal={...snap([a]),compactSidebar:true};
const expandedRemote={...snap([a]),compactSidebar:false};
assert.equal(mergeStudySnapshots(base,compactLocal,expandedRemote).snapshot.compactSidebar,true,'sidebar choice remains local during cloud merge');
assert.equal('compactSidebar' in contentOf(compactLocal),false,'sidebar preference is not uploaded');
