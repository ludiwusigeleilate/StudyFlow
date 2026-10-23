import assert from 'node:assert/strict';
import {suggestSchedule} from '../src/lib/planner.mjs';
import {suggestAdaptivePlan} from '../src/lib/learning.mjs';
import {planningPrompt} from '../src/lib/ai-planner.mjs';
import {createBackup,parseBackup} from '../src/lib/backup.mjs';
import {contentOf,mergeStudySnapshots} from '../electron/sync-merge.cjs';
import {mergeStudySnapshots as mobileMerge} from '../src/mobile/sync-merge.mjs';
import {dayCapacity,isTaskProtected} from '../src/lib/schedule-capacity.mjs';
const day='2026-10-22',now=new Date(2026,9,22,18,30);
const task=(id,extra={})=>({id,title:`任务${id}`,subject:'数学',priority:'中',due:day,minutes:30,actual:0,done:false,start:'',end:'',...extra});
const state={tasks:[task(1)],sessions:[],settings:{dailyBudget:120,studyTimetable:{windows:[
 {id:'study',label:'晚上',kind:'study',weekdays:[4],start:'19:00',end:'22:00'},
 {id:'busy',label:'课程',kind:'busy',weekdays:[4],start:'19:00',end:'20:00'}]}}};
const result=suggestSchedule(state,day,{now});
assert.equal(result.assignments[0].start,'20:10','local planner respects saved busy blocks');
assert.equal(suggestSchedule(state,'2026-10-23',{now}).assignments.length,0,'non-study weekdays stay empty');
assert.equal(suggestSchedule({...state,tasks:[task(1)],settings:{dailyBudget:30,planningBufferPercent:20}},day,{now}).assignments.length,0,'daily buffer reserves capacity');
assert.equal(suggestSchedule({...state,settings:{dailyBudget:120},tasks:[task(1)]},day,{now:new Date(2026,9,22,21,20)}).assignments[0].start,'21:25','never use elapsed time');
assert.equal(suggestSchedule(state,'2026-10-21',{now}).assignments.length,0,'past days cannot be scheduled');
assert.equal(suggestSchedule({...state,tasks:[task(1),task(2)],settings:{dailyBudget:30}},day,{now}).assignments.length,0,'unscheduled flexible tasks still count toward the same day budget');
const overdue={...state,tasks:[task(2,{due:'2026-10-21'}),task(3,{due:'2026-10-21',actual:10})]};
const recovery=suggestAdaptivePlan(overdue,day,{now});
assert.equal(recovery.assignments[0].due,day);
assert(!recovery.assignments.some(a=>a.id===3),'partially studied tasks are protected');
assert.equal(dayCapacity({...state,sessions:[{taskId:1,date:day,minutes:15},{taskId:99,date:day,minutes:20}]},day,{},now).load,50,'task-linked sessions are counted once and orphaned history still consumes capacity');
assert(isTaskProtected(state,task(9,{checklist:[{id:'step',title:'已完成部分',done:true}]})),'completed checklist steps also mean a task has started');
const alreadyOverloaded={tasks:[task(5,{minutes:120,priority:'高'}),task(6,{minutes:30,due:'2026-10-21'})],sessions:[],settings:{dailyBudget:60}};
assert.equal(suggestAdaptivePlan(alreadyOverloaded,day,{now,horizon:1}).assignments.length,0,'a skipped task keeps its original day load reserved');
const fastHistory=Array.from({length:3},(_,i)=>task(20+i,{due:'2026-10-20',done:true,minutes:120,actual:60}));
const calibrated={tasks:[...fastHistory,task(30,{due:'2026-10-21',minutes:90}),task(31,{due:'2026-10-21',minutes:90})],sessions:[],settings:{dailyBudget:100}};
assert.equal(suggestAdaptivePlan(calibrated,day,{now}).assignments.filter(t=>t.due===day).length,1,'calibration must not reserve less than the unchanged saved task duration');
const input={goal:'复习',progress:'',startDate:day,endDate:day,budget:120,weekdays:[4],windows:[{start:'19:00',end:'22:00'}],useTimetable:true};
const ai=JSON.parse(planningPrompt(input,{...state,tasks:[]},now).question);
assert.equal(ai.capacity[0].freeWindows[0],'20:10–22:00','AI uses identical busy boundaries');
assert.equal(JSON.parse(planningPrompt({...input,budget:960},{...state,tasks:[]},now).question).capacity[0].remainingMinutes,110,'explicit AI budget cannot exceed the global limit or actual free time');
assert.equal(JSON.parse(planningPrompt({...input,budget:960},{...state,tasks:[],settings:{dailyBudget:60}},now).question).capacity[0].remainingMinutes,60,'global daily limit also applies to AI');
assert.equal(JSON.stringify(state.tasks),JSON.stringify([task(1)]),'previews never mutate records');
assert.equal(parseBackup(createBackup({...state,settings:{...state.settings,planningBufferPercent:20},notes:[],checkins:[]})).settings.planningBufferPercent,20,'buffer survives backup restoration');
const base=contentOf({...state,settings:{...state.settings,planningBufferPercent:20}});
const oldClient=structuredClone(base);oldClient.contentVersion=2;delete oldClient.settings.planningBufferPercent;
const local=structuredClone(base);local.settings.planningBufferPercent=10;
for(const merge of [mergeStudySnapshots,mobileMerge]){
  const merged=merge(base,local,oldClient);
  assert.equal(merged.conflicts.length,0,'older v2 clients omitting a new buffer setting must not cause false conflicts');
  assert.equal(merged.snapshot.settings.planningBufferPercent,10);
  assert.equal(merge(base,base,{...base,settings:{...base.settings,planningBufferPercent:0}}).snapshot.settings.planningBufferPercent,0,'explicitly disabling the buffer must sync');
}
console.log('PASS shared availability: timetable, busy blocks, future time, daily buffer and started-task protection');
