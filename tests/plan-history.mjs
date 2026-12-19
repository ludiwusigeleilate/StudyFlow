import assert from 'node:assert/strict';
import {scheduleVersion,appendPlanRevision,cleanPlanHistory} from '../src/lib/plan-history.mjs';
const before={tasks:[{id:1,title:'数学',due:'2026-11-05',minutes:30,actual:0}],settings:{}};
assert.equal(scheduleVersion(before),scheduleVersion({...before,tasks:[{...before.tasks[0],actual:20}]}));
const after=appendPlanRevision(before,{...before,tasks:[{...before.tasks[0],due:'2026-11-06'}]},'批量改期');
assert.equal(after.settings.planHistory.length,1);assert.equal(after.settings.planHistory[0].changes[0].before.due,'2026-11-05');
assert.equal(after.settings.planHistory[0].changes[0].after.due,'2026-11-06');assert.equal(cleanPlanHistory(after.settings.planHistory).length,1);assert.notEqual(scheduleVersion(before),scheduleVersion(after));
console.log('PASS persisted plan revisions: stable version, actual-time exclusion and before/after differences');

const {createBackup,parseBackup}=await import('../src/lib/backup.mjs');
const {initialState}=await import('../src/lib/initial-state.mjs');
assert.equal(parseBackup(createBackup(initialState(after))).settings.planHistory[0].id,after.settings.planHistory[0].id);

const {previewAssistantActions,applyAssistantActions}=await import('../src/lib/assistant-actions.mjs');
const now=new Date('2026-11-05T07:00:00');
const state={...before,sessions:[],settings:{dailyBudget:240},tasks:[...before.tasks,{id:2,title:'英语',due:'2026-11-10',minutes:30}]};
assert.equal(scheduleVersion(state),scheduleVersion({...state,settings:{dailyBudget:30}}),'legacy dailyBudget changes do not invalidate previews');
const preview=previewAssistantActions(state,{reply:'预览',actions:[{type:'move_tasks',ids:[1],date:'2026-11-06'}]},now);
assert.throws(()=>applyAssistantActions({...state,tasks:state.tasks.map(task=>task.id===2?{...task,title:'英语更新'}:task)},preview,now),/变化/);
console.log('PASS plan version: unrelated schedule changes invalidate an old preview');

const {createRequire}=await import('node:module');
const {rebaseStudyState}=await import('../src/lib/rebase.mjs');
const left=appendPlanRevision(state,{...state,tasks:state.tasks.map(task=>task.id===1?{...task,title:'数学更新'}:task)});
const right=appendPlanRevision(state,{...state,tasks:state.tasks.map(task=>task.id===2?{...task,title:'英语更新'}:task)});
for(const adapter of [createRequire(import.meta.url)('../electron/sync-merge.cjs'),await import('../src/mobile/sync-merge.mjs')]){
 const result=adapter.mergeStudySnapshots(state,left,right);assert.equal(result.conflicts.length,0);assert.equal(result.snapshot.settings.planHistory.length,2);
}
assert.equal(rebaseStudyState(state,left,right).settings.planHistory.length,2);
console.log('PASS concurrent plan history: both devices and save rebasing preserve independent records');

const fs=await import('node:fs'),path=await import('node:path');
const cache=path.resolve('.cache');fs.mkdirSync(cache,{recursive:true});const folder=fs.mkdtempSync(path.join(cache,'revision-test-'));
const {openStudyDatabase}=createRequire(import.meta.url)('../electron/database.cjs');let db;
try{const file=path.join(folder,'state.sqlite');db=openStudyDatabase(file);db.saveState(initialState(after));db.close();db=openStudyDatabase(file);assert.equal(db.loadState().settings.planHistory[0].id,after.settings.planHistory[0].id);}
finally{db?.close();assert.equal(path.dirname(folder),cache);fs.rmSync(folder,{recursive:true,force:true});}
console.log('PASS plan revision survives SQLite close and reopen');
