import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {initialState} from '../src/lib/initial-state.mjs';
import {rebaseStudyState} from '../src/lib/rebase.mjs';
import {parseBackup,createBackup} from '../src/lib/backup.mjs';
const base=initialState(),left={requestId:'left',name:'list_tasks',workspaceId:'local',status:'success',at:'2026-11-03T01:00:00Z'},right={requestId:'right',idempotencyKey:'apply-right',name:'update_task',workspaceId:'local',at:'2026-11-03T02:00:00Z'};
const a={...base,settings:{...base.settings,agentToolRuns:[left]}},b={...base,settings:{...base.settings,agentToolRuns:[right]}};
for(const adapter of [createRequire(import.meta.url)('../electron/sync-merge.cjs'),await import('../src/mobile/sync-merge.mjs')]){const result=adapter.mergeStudySnapshots(base,a,b);assert.equal(result.conflicts.length,0);assert.deepEqual(result.snapshot.settings.agentToolRuns,[left,right]);assert.equal(adapter.mergeStudySnapshots(base,base,base).needsUpload,false);}
assert.deepEqual(rebaseStudyState(base,a,b).settings.agentToolRuns,[left,right]);
assert.equal(parseBackup(createBackup({...a,settings:{...a.settings,taskReminders:[{taskId:1,minutesBefore:15}]}})).settings.agentToolRuns[0].name,'list_tasks');
console.log('PASS audit persistence: desktop/mobile concurrent union, save rebasing, no empty upload and backup');
