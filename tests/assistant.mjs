import assert from 'node:assert/strict';
import {offlineAdvice,todaySummary,nextStudyTask} from '../src/lib/assistant.mjs';
const state={tasks:[{id:1,title:'408 网络',due:'2026-10-12',done:false,priority:'高',subject:'408',minutes:50}],notes:[{type:'mistake',nextReview:'2026-10-11'}],sessions:[{date:'2026-10-12',minutes:25}]};
assert.match(offlineAdvice(state,'2026-10-12'),/408 网络/);
assert.match(offlineAdvice(state,'2026-10-12'),/到期错题/);
assert.match(todaySummary(state,'2026-10-12'),/25 分钟/);
assert.match(todaySummary(state,'2026-10-12'),/408 网络/);
console.log('PASS ASSISTANT: local private summary and actionable offline advice');

assert.equal(nextStudyTask(state,'2026-10-12').id,1);
assert.equal(nextStudyTask(state,'2026-10-13'),null);
assert.equal(nextStudyTask({...state,tasks:[{...state.tasks[0],done:true}]},'2026-10-12'),null);
assert.match(offlineAdvice({tasks:[],notes:[{type:'mistake',reviewed:false}]},'2026-10-12'),/1 道到期错题/);
