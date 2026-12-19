import assert from 'node:assert/strict';
import {validateWriteToolScope} from '../src/lib/agent-tool-scope.mjs';
const learning={tasks:[{id:1}]};
assert.throws(()=>validateWriteToolScope({tool:'apply_schedule_changes',args:{actions:[{type:'move_tasks',ids:[99],date:'2026-11-04'}]}},learning));
assert.throws(()=>validateWriteToolScope({tool:'save_user_preference',args:{values:{dailyBudget:600}}},learning));
assert.throws(()=>validateWriteToolScope({tool:'update_task',args:{taskId:1,values:{dependsOn:[99]}}},learning));
assert.throws(()=>validateWriteToolScope({tool:'start_study_session',args:{taskId:99}},learning));
assert.doesNotThrow(()=>validateWriteToolScope({tool:'create_task',args:{values:{dependsOn:[1]}}},learning));
assert.doesNotThrow(()=>validateWriteToolScope({tool:'create_task_series',args:{values:{title:'每日数学'},rule:'daily',count:14}},learning));
console.log('PASS write scope: hidden references and unreviewable nested writes rejected');

assert.throws(()=>validateWriteToolScope({tool:'create_task_series',args:{items:[{dependsOn:[99]}]}},learning));
