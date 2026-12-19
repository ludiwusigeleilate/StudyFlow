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
const firstUpgrade=mergeStudySnapshots(base,snap([{...a}],[],[],[]),snap([{...a}],[],[],[]));
assert.equal(firstUpgrade.needsUpload,true,'a legacy cloud snapshot uploads its v2 capability marker once');
const upgraded=contentOf(firstUpgrade.snapshot);
assert.equal(upgraded.contentVersion,2);
assert.equal(mergeStudySnapshots(firstUpgrade.snapshot,firstUpgrade.snapshot,upgraded).needsUpload,false,'the upgraded snapshot does not upload again without changes');
const extracted=contentOf(snap([a]));assert.equal('theme' in extracted,false);
const optionalExamBase=snap(),optionalExamLocal=snap(),optionalExamRemote=snap();optionalExamBase.settings.examToolsEnabled=false;optionalExamLocal.settings.examToolsEnabled=true;optionalExamRemote.settings.examToolsEnabled=false;
assert.equal(mergeStudySnapshots(optionalExamBase,optionalExamLocal,optionalExamRemote).snapshot.settings.examToolsEnabled,true,'optional exam-tool preference syncs with the workspace');
console.log('PASS SYNC MERGE: three-way merge, conflict resolution, deletions and device-local separation');

const baseline=snap([{id:91,title:'并行专注',actual:0}]);
const deviceA=snap([{id:91,title:'并行专注',actual:25}],[],[{id:900,taskId:91,date:'2026-10-13',minutes:25}]);
const deviceB=snap([{id:91,title:'并行专注',actual:25}],[],[{id:901,taskId:91,date:'2026-10-13',minutes:25}]);
const parallel=mergeStudySnapshots(baseline,deviceA,deviceB);
assert.equal(parallel.conflicts.length,0);assert.equal(parallel.snapshot.tasks[0].actual,50,'task total derives from merged unique sessions');
assert.equal(mergeStudySnapshots(parallel.snapshot,parallel.snapshot,parallel.snapshot).snapshot.tasks[0].actual,50,'repeat sync cannot double-count a session');

const focusTask={id:92,title:'专注剩余量',minutes:150,actual:0,remainingMinutes:150,done:false};
const focusBase=snap([focusTask]);
const focusA=snap([{...focusTask,actual:40,remainingMinutes:110}],[],[{id:920,taskId:92,date:'2026-10-13',minutes:40,taskProgressMinutes:40}]);
const focusB=snap([{...focusTask,actual:40,remainingMinutes:110}],[],[{id:921,taskId:92,date:'2026-10-13',minutes:40,taskProgressMinutes:40}]);
const focusMerged=mergeStudySnapshots(focusBase,focusA,focusB);
assert.equal(focusMerged.conflicts.length,0);
assert.equal(focusMerged.snapshot.tasks[0].actual,80);
assert.equal(focusMerged.snapshot.tasks[0].remainingMinutes,70,'unique focus sessions from both devices reduce remaining time once each');
const focusRepeated=mergeStudySnapshots(focusMerged.snapshot,focusMerged.snapshot,focusMerged.snapshot);
assert.equal(focusRepeated.snapshot.tasks[0].remainingMinutes,70,'replaying the merged snapshot cannot reduce remaining time again');

const compactLocal={...snap([a]),compactSidebar:true};
const expandedRemote={...snap([a]),compactSidebar:false};
assert.equal(mergeStudySnapshots(base,compactLocal,expandedRemote).snapshot.compactSidebar,true,'sidebar choice remains local during cloud merge');
assert.equal('compactSidebar' in contentOf(compactLocal),false,'sidebar preference is not uploaded');

const avatarBase=snap([{...a,description:'范围',checklist:[{id:'read',title:'读书',done:false}]}]);
avatarBase.profile.avatar='data:image/jpeg;base64,/9j/AA==';
const avatarLocal=JSON.parse(JSON.stringify(avatarBase)),avatarRemote=JSON.parse(JSON.stringify(avatarBase));
avatarRemote.profile.avatar='data:image/jpeg;base64,/9j/AQ==';
avatarLocal.tasks[0].checklist[0].done=true;
avatarRemote.tasks[0].description='新范围';
const avatarMerged=mergeStudySnapshots(avatarBase,avatarLocal,avatarRemote);
assert.equal(avatarMerged.conflicts.length,0);
assert.equal(avatarMerged.snapshot.profile.avatar,avatarRemote.profile.avatar);
assert.equal(avatarMerged.snapshot.tasks[0].checklist[0].done,true);
assert.equal(avatarMerged.snapshot.tasks[0].description,'新范围');
assert.equal(contentOf(avatarMerged.snapshot).profile.avatar,avatarRemote.profile.avatar);

const orderedBase=snap([{...a,checklist:[{id:'read',title:'读书',done:false}]}]);
const orderedLocal=snap([{...a,checklist:[{id:'read',title:'读书',done:true}]}]);
const reorderedCloud=snap([{...a,checklist:[{done:false,title:'读书',id:'read'}]}]);
const reorderedMerge=mergeStudySnapshots(orderedBase,orderedLocal,reorderedCloud);
assert.equal(reorderedMerge.conflicts.length,0,'cloud object key order is not a concurrent edit');
assert.equal(reorderedMerge.snapshot.tasks[0].checklist[0].done,true);
const orderedUpgrade=mergeStudySnapshots(orderedBase,orderedBase,reorderedCloud);
assert.equal(orderedUpgrade.needsUpload,true,'legacy cloud data receives the v2 marker even when its record content matches');
assert.equal(mergeStudySnapshots(orderedUpgrade.snapshot,orderedUpgrade.snapshot,contentOf(orderedUpgrade.snapshot)).needsUpload,false,'upgraded equivalent data does not upload repeatedly');

const profileBase={...snap(),settings:{learningProfile:{school:'甲校'}}};
const profileRemoved=mergeStudySnapshots(profileBase,profileBase,{...snap(),contentVersion:2});
assert.equal(profileRemoved.snapshot.settings.learningProfile,undefined,'deleting a synced preference must clear the local field');
