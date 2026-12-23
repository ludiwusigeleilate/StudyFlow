import assert from 'node:assert/strict';
import {buildRollingPlan,applyRollingPlan,undoRollingPlan,ROLLING_PLAN_KIND,ROLLING_PLAN_VERSION} from '../src/lib/agent-rolling-plan.mjs';
import {validateTaskFields} from '../src/lib/planner.mjs';
import {taskConstraintError} from '../src/lib/task-constraints.mjs';
import {applyTaskFocusMinutes,removeTaskFocusMinutes,taskRemainingMinutes} from '../src/lib/task-progress.mjs';

const today='2026-10-20';
const now=new Date(2026,9,20,7,55,0);
const ALL_DAYS=[0,1,2,3,4,5,6];
const fullTimetable={windows:[
 {id:'am',label:'上午',kind:'study',weekdays:ALL_DAYS,start:'08:00',end:'12:00'},
 {id:'pm',label:'下午',kind:'study',weekdays:ALL_DAYS,start:'14:00',end:'18:00'},
 {id:'eve',label:'晚上',kind:'study',weekdays:ALL_DAYS,start:'19:00',end:'22:00'},
]};
const task=(id,extra={})=>({id,title:`任务${id}`,subject:'数学',category:'learning',priority:'中',due:today,minutes:60,actual:0,done:false,status:'pending',start:'',end:'',...extra});
const makeState=(tasks,{settings={},subjects=['数学'],...rest}={})=>({tasks,sessions:[],notes:[],goals:[],exams:[],events:[],subjects,settings:{examToolsEnabled:false,studyTimetable:fullTimetable,...settings},...rest});
const frozen=value=>{if(value&&typeof value==='object'&&!Object.isFrozen(value)){Object.freeze(value);for(const key of Object.keys(value))frozen(value[key]);}return value;};
const clone=value=>JSON.parse(JSON.stringify(value));
const find=(plan,id)=>plan.changes.find(change=>change.taskId===id);
const skippedOf=(plan,id)=>plan.skipped.find(item=>item.taskId===id);
const clock=value=>Number(value.slice(0,2))*60+Number(value.slice(3));
const overlap=(a,b)=>clock(a.start)<clock(b.end)&&clock(b.start)<clock(a.end);

// 1. A 150-minute instance with 40 minutes recorded only schedules the 110
// remaining minutes. Its minutes/actual/session history stays intact and the
// next day's repeated instance still carries its own 150-minute allowance.
{
 const repeated=[
  task(1,{title:'每日数学',minutes:150,actual:40,remainingMinutes:110,due:'2026-10-19',seriesId:'series-math',seriesIndex:0,seriesRule:'daily'}),
  task(2,{title:'每日数学',minutes:150,due:'2026-10-21',seriesId:'series-math',seriesIndex:1,seriesRule:'daily'}),
 ];
 const state=makeState(repeated,{sessions:[{id:11,taskId:1,subject:'数学',date:'2026-10-19',minutes:40,taskProgressMinutes:40}]});
 const snapshot=JSON.stringify(state);
 const plan=buildRollingPlan(frozen(state),{startDate:today,days:7,now});
 assert.equal(plan.kind,ROLLING_PLAN_KIND);
 assert.equal(plan.version,ROLLING_PLAN_VERSION);
 assert.equal(plan.asOf,today);
 assert.equal(plan.generatedAt,now.toISOString());
 assert.deepEqual(plan.range,{startDate:today,endDate:'2026-10-26',days:7});
 assert.equal(plan.days.length,7);
 assert.equal(JSON.stringify(state),snapshot,'building a plan never mutates the passed state');
 assert.deepEqual(JSON.parse(JSON.stringify(plan)),plan,'result is plain JSON and survives round trips');
 assert.deepEqual(buildRollingPlan(state,{startDate:today,days:7,now}),plan,'same state and clock give the same plan');
 assert.equal(plan.changes.length,2);
 assert.equal(plan.skipped.length,0);

 const first=find(plan,1);
 assert.equal(first.remainingMinutes,110);
 assert.equal(first.fixed,false);
 assert.equal(first.changed,true);
 assert.deepEqual(first.before,repeated[0]);
 assert.equal(first.after.due,today,'the overdue instance is rolled forward only to the real gap');
 assert.equal(first.after.minutes,150,'planned total duration is preserved');
 assert.equal(first.after.actual,40,'recorded actual time is preserved');
 assert.equal(first.after.remainingMinutes,110,'only the remaining 110 minutes are registered');
 assert.equal(first.after.start,'');
 assert.equal(first.after.end,'');
 assert.equal(taskRemainingMinutes(first.after),110);
 assert.deepEqual(first.slot,{date:today,start:'08:00',end:'09:50',minutes:110});
 assert.deepEqual(first.preserved,{minutes:150,actual:40,sessionCount:1,sessionMinutes:40});
 assert.equal(first.estimate.source,'explicit');
 assert.match(first.reason,/剩余 110 分钟/);
 assert.match(first.reason,/保留预计总时长与专注历史/);
 assert.match(first.reason,/不变.*开始|不改 start\/end|不改 start\/end 与预计总时长/);

 const second=find(plan,2);
 assert.equal(second.remainingMinutes,150,'the next day instance still gets 150 minutes, never 110');
 assert.equal(second.fixed,true);
 assert.equal(second.changed,true);
 assert.deepEqual(second.before,repeated[1]);
 assert.equal(second.after.minutes,150);
 assert.equal(second.after.actual,0);
 assert.equal(second.after.due,'2026-10-21','a future instance is never pulled before its due date');
 assert.equal(second.after.start,'08:00');
 assert.equal(second.after.end,'10:30');
 assert.equal(clock(second.after.end)-clock(second.after.start),second.after.minutes);
 assert.equal(second.estimate.source,'original');
 assert.match(second.reason,/样本不足/);
 assert.match(second.reason,/沿用原预计时长/);
 assert.equal(validateTaskFields(first.after),'');
 assert.equal(validateTaskFields(second.after),'');
 assert.equal(validateTaskFields(second.before),'');
 assert.equal(plan.days[0].reserved,110);
 assert.equal(plan.days[0].assignments[0].taskId,1);
 assert.equal(plan.days[1].reserved,150);
 assert.equal(plan.days[1].assignments[0].taskId,2);
 assert.equal(plan.days[0].freeWindows[0].start,'10:00','ten-minute break is left after the reserved slot');
 assert.equal(plan.days[0].existingLoad,0,'the moved task is no longer charged as a full 150-minute block');
 assert.equal(plan.days[0].plannedLoad,110);
 assert.equal(plan.review.past.actual,40);
 assert.equal(plan.review.past.due,1);
 assert.equal(plan.review.recentStudy.subjects[0].actualMinutes,40);
 assert.equal(plan.review.counts.recorded,1);

 const applied=applyRollingPlan(frozen(state),plan,{now});
 assert.equal(JSON.stringify(state),snapshot,'applying returns new state without mutating the input');
 assert.deepEqual(applied.sessions,state.sessions,'sessions stay untouched');
 assert.equal(applied.tasks[0].minutes,150);
 assert.equal(applied.tasks[0].actual,40);
 assert.equal(applied.tasks[0].remainingMinutes,110);
 assert.equal(applied.tasks[0].due,today);
 assert.equal(applied.tasks[0].start,'');
 assert.equal(applied.tasks[1].start,'08:00');
 assert.deepEqual(applied.tasks[1],second.after);
 assert.deepEqual(undoRollingPlan(applied,plan).tasks,state.tasks,'undo restores every field of both instances');
 assert.deepEqual([undoRollingPlan(applied,plan).restored,undoRollingPlan(applied,plan).kept],[2,0]);

 // Focus 110 minutes -> completes at the saved 150 total; deleting that focus
 // session restores 40 actual / 110 remaining because minutes was not shrunk.
 const focused=applyTaskFocusMinutes(applied.tasks[0],110);
 assert.deepEqual([focused.actual,focused.remainingMinutes,focused.done,focused.status],[150,0,true,'done']);
 const rolledBack=removeTaskFocusMinutes(focused,{minutes:110,taskProgressMinutes:110});
 assert.deepEqual([rolledBack.actual,rolledBack.remainingMinutes,rolledBack.done,rolledBack.status],[40,110,false,'pending']);
 // Why not rewrite minutes to 110: doing so would make removeTaskFocusMinutes
 // cap the restored remainder at minutes-actual (70) and lose 40 minutes.
 const naive=removeTaskFocusMinutes({...focused,minutes:110},{minutes:110,taskProgressMinutes:110});
 assert.equal(naive.remainingMinutes,70,'shrinking minutes to 110 would lose 40 minutes when the focus session is deleted');

 // Focus progress or a new session after applying must block undo for that task.
 const progressed={...applied,tasks:applied.tasks.map(item=>item.id===1?applyTaskFocusMinutes(item,10):item)};
 const undoProgress=undoRollingPlan(progressed,plan);
 assert.deepEqual([undoProgress.restored,undoProgress.kept],[1,1]);
 assert.equal(undoProgress.tasks[0].actual,50);
 assert.deepEqual(undoProgress.tasks[1],state.tasks[1],'the untouched instance is still safe to undo');
 const extraSession={...applied,sessions:[...applied.sessions,{id:12,taskId:1,subject:'数学',date:today,minutes:5}]};
 const undoSessions=undoRollingPlan(extraSession,plan);
 assert.deepEqual([undoSessions.restored,undoSessions.kept],[1,1]);
 assert.throws(()=>applyRollingPlan(applied,plan,{now}),/已经变化|重新生成/,'an already applied plan cannot be replayed over its own result');
 const changedActual={...state,tasks:state.tasks.map(item=>item.id===1?{...item,actual:50,remainingMinutes:100}:item)};
 assert.throws(()=>applyRollingPlan(changedActual,plan,{now}),/已经变化|重新生成/,'changed focus progress invalidates the old preview');
}
console.log('PASS rolling plan: 150/40 -> 110 remaining, next instance 150, history/validation/undo and focus rollback');

// A recorded task due today with its 110 minutes already registered needs no
// field change at all; the plan still reports the real 110-minute slot.
{
 const sameDayTask=task(5,{title:'今日已学',minutes:150,actual:40,remainingMinutes:110});
 const state=makeState([sameDayTask],{sessions:[{id:21,taskId:5,subject:'数学',date:today,minutes:40,taskProgressMinutes:40}]});
 const plan=buildRollingPlan(state,{startDate:today,days:7,now});
 assert.equal(plan.changes.length,1);
 const change=plan.changes[0];
 assert.equal(change.changed,false);
 assert.equal(change.fixed,false);
 assert.deepEqual(change.after,sameDayTask);
 assert.deepEqual(change.slot,{date:today,start:'08:00',end:'09:50',minutes:110});
 assert.equal(change.remainingMinutes,110);
 const applied=applyRollingPlan(state,plan,{now});
 assert.deepEqual(applied.tasks,state.tasks);
 assert.deepEqual([undoRollingPlan(applied,plan).restored,undoRollingPlan(applied,plan).kept],[0,0]);
}
console.log('PASS rolling plan: no-op recommendation still exposes its real slot and is ignored by undo');

// 2. Fixed and locked arrangements are never moved or overlapped; fixed busy
// classes, breaks and the planning buffer all reduce the real capacity.
{
 const timetable={windows:[
  {id:'am',label:'上午',kind:'study',weekdays:[2],start:'08:00',end:'12:00'},
  {id:'busy',label:'课程',kind:'busy',weekdays:[2],start:'09:00',end:'10:00'},
 ]};
 const tasks=[
  task(1,{title:'固定',start:'08:00',end:'09:00',minutes:60}),
  task(2,{title:'锁定',locked:true,minutes:30}),
  task(3,{title:'A',due:'2026-10-19',minutes:60,priority:'高'}),
  task(4,{title:'B',due:'2026-10-19',minutes:30,priority:'高'}),
  task(5,{title:'C',due:'2026-10-19',minutes:20,priority:'高'}),
 ];
 const state=makeState(tasks,{settings:{studyTimetable:timetable}});
 const snapshot=JSON.stringify(state);
 const plan=buildRollingPlan(frozen(state),{startDate:today,days:1,now});
 assert.equal(JSON.stringify(state),snapshot);
 assert.deepEqual(plan.changes.map(change=>[change.taskId,change.slot.start,change.slot.end,change.remainingMinutes]),[[3,'10:10','11:10',60],[4,'11:20','11:50',30]]);
 assert.equal(find(plan,1),undefined,'a fixed task is not changed');
 assert.equal(find(plan,2),undefined,'a locked task is not changed');
 assert.equal(skippedOf(plan,1).code,'fixed');
 assert.equal(skippedOf(plan,1).title,'固定');
 assert.match(skippedOf(plan,1).reason,/固定/);
 assert.equal(skippedOf(plan,2).code,'locked');
 assert.match(skippedOf(plan,2).reason,/锁定/);
 assert.equal(skippedOf(plan,5).code,'no-capacity');
 assert.match(skippedOf(plan,5).reason,/容量不足/);
 assert.deepEqual(tasks[0],state.tasks[0],'the original fixed task object is untouched');
 assert.deepEqual(tasks[1],state.tasks[1],'the original locked task object is untouched');
 const day=plan.days[0];
 assert.equal(day.budget,180,'240 study minutes minus the 60-minute fixed class');
 assert.equal(day.existingLoad,90,'fixed 60 + locked 30 remain charged');
 assert.equal(day.reserved,90);
 assert.equal(day.plannedLoad,180);
 assert.equal(day.remaining,0);
 assert.deepEqual(day.fixedBusy,[{start:'08:00',end:'09:00'},{start:'09:00',end:'10:00'}]);
 assert.deepEqual(day.freeWindows,[]);
 for(const change of plan.changes){
  assert.equal(overlap({start:change.slot.start,end:change.slot.end},{start:'08:00',end:'09:00'}),false);
  assert.equal(overlap({start:change.slot.start,end:change.slot.end},{start:'09:00',end:'10:00'}),false);
  assert(change.slot.start>='10:10'&&change.slot.end<='12:00');
  assert.equal(validateTaskFields(change.after),'');
 }

 const buffered=makeState(tasks.filter(item=>item.id!==2),{settings:{studyTimetable:timetable,planningBufferPercent:20}});
 const bufferedPlan=buildRollingPlan(buffered,{startDate:today,days:1,now});
 assert.equal(bufferedPlan.days[0].budget,144,'180 free minutes minus the 20% buffer');
 assert.equal(bufferedPlan.days[0].existingLoad,60);
 assert.equal(bufferedPlan.days[0].reserved,80,'60 + 20 minutes fit; the 30-minute task cannot');
 assert.equal(bufferedPlan.days[0].remaining,4);
 assert.deepEqual(bufferedPlan.days[0].freeWindows,[{start:'11:50',end:'12:00'}]);
 assert.deepEqual(bufferedPlan.changes.map(change=>[change.taskId,change.slot.start,change.slot.end]),[[3,'10:10','11:10'],[5,'11:20','11:40']]);
 assert.equal(skippedOf(bufferedPlan,4).code,'no-capacity');
 assert.match(skippedOf(bufferedPlan,4).reason,/缓冲/);
 assert.equal(bufferedPlan.review.preferences.planningBufferPercent,20);
}
console.log('PASS rolling plan: fixed/locked protection, busy classes, breaks and buffer');

// 3. Events block their time; the current clock hides elapsed time; study
// weekdays are respected instead of the removed legacy daily budget.
{
 const afternoon={windows:[{id:'pm',label:'下午',kind:'study',weekdays:[2],start:'14:00',end:'18:00'}]};
 const eventState=makeState([task(10,{title:'事件任务',minutes:60,due:'2026-10-19'})],{
  sessions:[],events:[{id:'e1',title:'会议',date:today,time:'15:00',minutesBefore:10,done:false,sound:true}],
  settings:{studyTimetable:afternoon},
 });
 const eventPlan=buildRollingPlan(eventState,{startDate:today,days:1,now});
 assert.deepEqual(find(eventPlan,10).slot,{date:today,start:'15:15',end:'16:15',minutes:60});
 assert.equal(find(eventPlan,10).after.start,'15:15');
 assert.deepEqual(eventPlan.days[0].events.map(event=>[event.title,event.time]),[['会议','15:00']]);
 assert(eventPlan.days[0].fixedBusy.some(slot=>slot.start==='15:00'&&slot.end==='15:05'));
 assert.deepEqual(eventPlan.days[0].freeWindows,[{start:'14:00',end:'14:50'},{start:'16:25',end:'18:00'}]);

 const morning={windows:[{id:'am',label:'上午',kind:'study',weekdays:[2,3],start:'08:00',end:'12:00'}]};
 const clockState=makeState([task(11,{title:'现在之后',minutes:60})],{settings:{studyTimetable:morning}});
 const later=new Date(2026,9,20,9,30,0);
 const clockPlan=buildRollingPlan(clockState,{startDate:today,days:2,now:later});
 assert.equal(clockPlan.days[0].minStart,'09:35','elapsed time is rounded up to the next five minutes');
 assert.deepEqual(find(clockPlan,11).slot,{date:today,start:'09:35',end:'10:35',minutes:60});
 const late=new Date(2026,9,20,11,30,0);
 const latePlan=buildRollingPlan(clockState,{startDate:today,days:2,now:late});
 assert.equal(latePlan.days[0].minStart,'11:35');
 assert.deepEqual(find(latePlan,11).slot,{date:'2026-10-21',start:'08:00',end:'09:00',minutes:60},'only 25 minutes remain today, so the task rolls to the next study day');
 assert.equal(find(latePlan,11).after.due,'2026-10-21');
 assert.equal(find(latePlan,11).after.start,'08:00');

 const wednesdayOnly={windows:[{id:'wed',label:'周三',kind:'study',weekdays:[3],start:'08:00',end:'12:00'}]};
 const weekdayState=makeState([task(12,{title:'按课表顺延',minutes:60,due:'2026-10-19'})],{settings:{studyTimetable:wednesdayOnly}});
 const weekdayPlan=buildRollingPlan(weekdayState,{startDate:today,days:3,now});
 assert.deepEqual(weekdayPlan.days.map(day=>day.enabled),[false,true,false]);
 assert.deepEqual(find(weekdayPlan,12).slot,{date:'2026-10-21',start:'08:00',end:'09:00',minutes:60});
 assert.equal(weekdayPlan.skipped.length,0);
}
console.log('PASS rolling plan: events, the real current clock and study-weekday gaps');

// 4. Sample size is honest: fewer than three same-subject completed tasks with
// actual>0 keeps the original estimate. Enough fast samples reduce the scheduled
// remaining effort without changing minutes; slower samples are reported but do
// not silently inflate the saved total/remaining amount.
{
 const fast2=[task(20,{done:true,status:'done',minutes:100,actual:50,due:'2026-10-13'}),task(21,{done:true,status:'done',minutes:100,actual:50,due:'2026-10-14'})];
 const insufficient=buildRollingPlan(makeState([...fast2,task(22,{title:'不足样本',minutes:90,priority:'高'})]),{startDate:today,days:7,now});
 const small=find(insufficient,22);
 assert.equal(small.remainingMinutes,90,'two samples are not enough to shorten a 90-minute estimate');
 assert.equal(small.fixed,true);
 assert.equal(small.after.minutes,90);
 assert.equal(small.after.start,'08:00');
 assert.equal(small.after.end,'09:30');
 assert.deepEqual(small.estimate,{source:'original',samples:2,factor:1,applied:false,calibrationApplied:false,fallback:true,rawRemaining:90,originalRemaining:90});
 assert.match(small.reason,/样本不足/);
 assert.match(small.reason,/沿用原预计时长/);
 assert.match(small.reason,/2 项/);
 assert.deepEqual(insufficient.sampleNotes,[ '同科「数学」样本不足（已完成且 actual>0 的 2 项，少于 3 项），沿用原预计时长，不做用时校准。' ]);
 assert.deepEqual(insufficient.review.calibration.map(item=>[item.subject,item.samples,item.factor,item.enough]),[['数学',2,1,false]]);

 const fast3=[...fast2,task(23,{done:true,status:'done',minutes:120,actual:60,due:'2026-10-15'})];
 const calibrated=buildRollingPlan(makeState([...fast3,task(24,{title:'校准快',minutes:100,priority:'高'})]),{startDate:today,days:7,now});
 const faster=find(calibrated,24);
 assert.equal(faster.remainingMinutes,50);
 assert.equal(faster.fixed,false);
 assert.deepEqual(faster.estimate,{source:'calibrated',samples:3,factor:0.5,applied:true,calibrationApplied:true,fallback:false,rawRemaining:50,originalRemaining:100});
 assert.equal(faster.after.minutes,100,'the expected total is still 100 minutes');
 assert.equal(faster.after.remainingMinutes,50,'the calibrated remaining amount is registered explicitly');
 assert.equal(faster.after.start,'');
 assert.equal(faster.after.end,'');
 assert.deepEqual(faster.slot,{date:today,start:'08:00',end:'08:50',minutes:50});
 assert.equal(taskRemainingMinutes(faster.after),50);
 assert.equal(validateTaskFields(faster.after),'');
 assert.match(faster.reason,/样本充足/);
 assert.match(faster.reason,/中位比例 50%/);
 assert.match(faster.reason,/本次按校准安排 50 分钟/);
 assert.match(calibrated.sampleNotes[0],/样本充足/);
 assert.equal(taskRemainingMinutes(applyTaskFocusMinutes(faster.after,50)),0);
 const fasterRollback=removeTaskFocusMinutes(applyTaskFocusMinutes(faster.after,50),{minutes:50,taskProgressMinutes:50});
 assert.deepEqual([fasterRollback.actual,fasterRollback.remainingMinutes,fasterRollback.done,fasterRollback.status],[0,50,false,'pending']);

 const slow=[task(30,{done:true,status:'done',minutes:60,actual:120,due:'2026-10-13'}),task(31,{done:true,status:'done',minutes:60,actual:120,due:'2026-10-14'}),task(32,{done:true,status:'done',minutes:60,actual:120,due:'2026-10-15'})];
 const slowerPlan=buildRollingPlan(makeState([...slow,task(33,{title:'校准慢',minutes:60,priority:'高'})]),{startDate:today,days:7,now});
 const slower=find(slowerPlan,33);
 assert.equal(slower.remainingMinutes,60,'a slower estimate does not silently grow the saved total');
 assert.equal(slower.after.minutes,60);
 assert.equal(slower.after.remainingMinutes,undefined);
 assert.equal(slower.fixed,true);
 assert.deepEqual(slower.estimate,{source:'original',samples:3,factor:2,applied:false,calibrationApplied:false,fallback:false,rawRemaining:120,originalRemaining:60});
 assert.match(slower.reason,/样本充足/);
 assert.match(slower.reason,/估计需约 120 分钟/);
 assert.match(slower.reason,/不自动上调|仍按 60 分钟/);
 assert.match(slower.reason,/可手动修订剩余量/);
 assert.equal(slowerPlan.sampleNotes.some(note=>note.includes('样本不足')),false,'three slow samples are sufficient, so they are not reported as missing samples');
 assert.equal(slowerPlan.review.calibration[0].enough,true);

 // An explicit remainingMinutes wins over same-subject calibration: 150 total,
 // 40 actual and 110 registered stays 110 even with three fast samples.
 const explicit=task(26,{title:'显式优先',minutes:150,actual:40,remainingMinutes:110});
 const explicitPlan=buildRollingPlan(makeState([...fast3,explicit],{sessions:[{id:260,taskId:26,subject:'数学',date:today,minutes:40,taskProgressMinutes:40}]}),{startDate:today,days:7,now});
 const explicitChange=find(explicitPlan,26);
 assert.equal(explicitChange.remainingMinutes,110,'explicit remaining work beats the calibrated 35 minutes');
 assert.deepEqual(explicitChange.estimate,{source:'explicit',samples:3,factor:0.5,applied:true,calibrationApplied:false,fallback:false,rawRemaining:110,originalRemaining:110});
 assert.equal(explicitChange.after.minutes,150);
 assert.equal(explicitChange.fixed,false);
 assert.deepEqual(explicitChange.slot,{date:today,start:'08:00',end:'09:50',minutes:110});
}
console.log('PASS rolling plan: honest sample threshold, calibrated reduction, slower-estimate guard and explicit remaining precedence');

// 5. Generic work/life tasks and non-kaoyan subjects do not inherit kaoyan
// assumptions; a saved exam date only constrains the plan while exam tools are on.
{
 const genericTasks=[
  task(61,{title:'写周报',category:'work',subject:'',minutes:45,due:'2026-10-22'}),
  task(62,{title:'整理房间',category:'life',subject:'',minutes:30,due:'2026-10-22'}),
  task(63,{title:'日语朗读',subject:'日语',minutes:60,priority:'高'}),
  task(64,{title:'日语完成1',subject:'日语',done:true,status:'done',minutes:40,actual:20,due:'2026-10-13'}),
  task(65,{title:'日语完成2',subject:'日语',done:true,status:'done',minutes:40,actual:20,due:'2026-10-14'}),
 ];
 const genericState=makeState(genericTasks,{subjects:['日语'],examDate:'2026-10-20'});
 const genericPlan=buildRollingPlan(genericState,{startDate:today,days:7,now});
 assert.deepEqual(genericPlan.changes.map(change=>change.taskId),[63,61,62]);
 assert.deepEqual(find(genericPlan,63).slot,{date:today,start:'08:00',end:'09:00',minutes:60});
 assert.equal(find(genericPlan,63).after.minutes,60);
 assert.equal(find(genericPlan,63).after.remainingMinutes,undefined);
 assert.equal(find(genericPlan,61).after.start,'08:00');
 assert.equal(find(genericPlan,61).after.end,'08:45');
 assert.equal(find(genericPlan,61).after.category,'work');
 assert.equal(find(genericPlan,61).after.subject,'');
 assert.equal(find(genericPlan,62).due,'2026-10-22');
 assert.equal(validateTaskFields(find(genericPlan,62).after),'');
 assert.equal(genericPlan.skipped.length,0);
 assert.match(find(genericPlan,63).reason,/样本不足/);
 assert.match(find(genericPlan,63).reason,/日语/);
 assert.match(find(genericPlan,61).reason,/通用任务/);
 assert.match(find(genericPlan,61).reason,/沿用原预计时长/);
 assert(genericPlan.sampleNotes.some(note=>note.includes('通用任务')&&note.includes('样本不足')));
 assert(genericPlan.sampleNotes.some(note=>note.includes('日语')&&note.includes('样本不足')));
 assert.equal(genericPlan.review.learningProfile.courses.length,0);
 const genericJson=JSON.stringify(genericPlan);
 assert.equal(genericJson.includes('考研'),false,'no kaoyan assumption leaks into generic planning');
 assert.equal(genericJson.includes('408'),false);
 assert.equal(genericJson.includes('政治'),false);
 assert.equal(genericJson.includes('数学'),false);

 const bareGenericState={tasks:[task(66,{title:'取快递',category:'life',subject:'',minutes:20})],settings:{}};
 const bareGeneric=buildRollingPlan(bareGenericState,{startDate:today,days:7,now});
 assert.equal(bareGeneric.changes.length,1);
 assert.equal(bareGeneric.changes[0].after.subject,'');
 assert.equal(bareGeneric.changes[0].after.minutes,20);
 assert.deepEqual(bareGeneric.review.past.subjects,[],'no default exam subjects are invented for a generic-only state');
 for(const name of ['数学','英语','408','政治','考研'])assert.equal(JSON.stringify(bareGeneric).includes(name),false,`generic-only state does not leak ${name}`);
 assert(bareGeneric.sampleNotes.some(note=>note.includes('通用任务')&&note.includes('样本不足')));

 const examOn=buildRollingPlan({...genericState,settings:{...genericState.settings,examToolsEnabled:true}},{startDate:today,days:7,now});
 assert.deepEqual(examOn.changes.map(change=>change.taskId),[63]);
 assert.equal(skippedOf(examOn,61).code,'deadline');
 assert.equal(skippedOf(examOn,62).code,'deadline');
 assert.match(skippedOf(examOn,61).reason,/考试日期（2026-10-20）/);
 assert.equal(examOn.days.length,7);

 const profile={school:'某大学',major:'计算机',score:'380',courses:[{subject:'数学',level:'基础',targetScore:'120',books:[{title:'高数',chapter:'第三章',practice:'课后题',weakness:'积分',chapterTasks:[{taskId:80,chapter:'第二章 极限'},{taskId:81,chapter:'第三章 积分'}]}],weakness:'计算'}]};
 const profileState=makeState([
  task(80,{title:'极限复习',done:true,status:'done',minutes:30,actual:30,due:'2026-10-13'}),
  task(81,{title:'积分练习',minutes:60,priority:'高'}),
 ],{settings:{planningBufferPercent:10,learningProfile:{...profile,preferences:'晚上先做数学'}}});
 const profilePlan=buildRollingPlan(profileState,{startDate:today,days:7,now});
 const profileChange=find(profilePlan,81);
 assert.match(profileChange.reason,/关联学习档案「高数」章节：第三章 积分/);
 assert.deepEqual(profilePlan.review.chapterProgress,[{subject:'数学',book:'高数',chapter:'第三章',practice:'课后题',weakness:'积分',completedChapters:['第二章 极限'],pendingChapters:['第三章 积分']}]);
 assert.equal(profilePlan.days[0].budget,594,'10% buffer applies to the 660-minute default study windows');
 assert.equal(profilePlan.review.preferences.studyPreference,'晚上先做数学');
 assert.equal(profilePlan.review.preferences.planningBufferPercent,10);
 assert(profilePlan.assumptions.some(item=>item.includes('晚上先做数学')));
 assert.equal(profilePlan.review.learningProfile.courses[0].books[0].title,'高数');
}
console.log('PASS rolling plan: generic work/life tasks, non-kaoyan subjects, exam toggle and learning profile/chapter/preference evidence');

// 6. Dependencies are honoured, fixed dependents cap their prerequisite, and
// cycle/missing/paused prerequisites, task deadlines and goal deadlines explain skips.
{
 const tasks=[
  task(41,{title:'前置A',priority:'低',minutes:30}),
  task(42,{title:'后续B',priority:'高',minutes:30,dependsOn:[41]}),
  task(43,{title:'缺失前置',dependsOn:[999]}),
  task(44,{title:'暂停前置',dependsOn:[45],minutes:30}),
  task(45,{title:'暂停任务',status:'paused',minutes:30}),
  task(46,{title:'循环1',dependsOn:[47],minutes:30}),
  task(47,{title:'循环2',dependsOn:[46],minutes:30}),
  task(48,{title:'过期截止',minutes:30,due:'2026-10-19',deadline:'2026-10-19'}),
  task(49,{title:'目标过期',minutes:30,goalId:501}),
  task(50,{title:'固定后续前置',minutes:30}),
  task(51,{title:'固定后续',minutes:30,start:'09:00',end:'09:30',dependsOn:[50]}),
 ];
 const state=makeState(tasks,{goals:[{id:501,title:'目标一',subject:'数学',deadline:'2026-10-19',chapters:[]}]});
 const plan=buildRollingPlan(state,{startDate:today,days:7,now});
 assert.deepEqual(plan.changes.map(change=>[change.taskId,change.slot.start,change.slot.end]),[[50,'08:00','08:30'],[41,'09:40','10:10'],[42,'10:20','10:50']]);
 assert.equal(find(plan,51),undefined,'the fixed dependent is preserved');
 assert.equal(skippedOf(plan,51).code,'fixed');
 assert.ok(plan.changes.findIndex(change=>change.taskId===41)<plan.changes.findIndex(change=>change.taskId===42),'the prerequisite is scheduled before its dependent');
 assert(clock(find(plan,42).slot.start)>=clock(find(plan,41).slot.end)+10,'ten-minute break between a prerequisite and its dependent');
 assert(clock(find(plan,50).slot.end)<=clock('09:00'),'the prerequisite ends before its fixed dependent starts');
 assert.equal(validateTaskFields(find(plan,50).after),'');
 assert.equal(validateTaskFields(find(plan,42).after),'');
 const byId=new Map(tasks.map(item=>[item.id,item]));
 const nextTasks=tasks.map(item=>{const change=find(plan,item.id);return change?change.after:item;});
 assert.equal(taskConstraintError(nextTasks.find(item=>item.id===42),nextTasks),'');
 assert.equal(taskConstraintError(nextTasks.find(item=>item.id===51),nextTasks),'');
 assert.equal(taskConstraintError(nextTasks.find(item=>item.id===50),nextTasks),'');
 assert.equal(skippedOf(plan,43).code,'dependency');
 assert.match(skippedOf(plan,43).reason,/循环|不存在/);
 assert.equal(skippedOf(plan,44).code,'dependency');
 assert.match(skippedOf(plan,44).reason,/暂停|跳过/);
 assert.equal(skippedOf(plan,46).code,'dependency');
 assert.equal(skippedOf(plan,47).code,'dependency');
 assert.match(skippedOf(plan,46).reason,/循环|不存在/);
 assert.equal(skippedOf(plan,48).code,'deadline');
 assert.match(skippedOf(plan,48).reason,/任务截止日期（2026-10-19）/);
 assert.equal(skippedOf(plan,49).code,'deadline');
 assert.match(skippedOf(plan,49).reason,/目标「目标一」截止日期（2026-10-19）/);
 assert.equal(find(plan,45),undefined,'a paused task is not scheduled');
 assert.equal(byId.get(45).status,'paused');

 // A started prerequisite only gets a flexible remaining slot, so an unfinished
 // dependent cannot be pinned and is kept for manual follow-up.
 const recordedParent=makeState([
  task(60,{title:'已学前置',minutes:60,actual:20,remainingMinutes:40,due:'2026-10-19',priority:'高'}),
  task(61,{title:'依赖它的后续',minutes:30,dependsOn:[60]}),
 ],{sessions:[{id:601,taskId:60,subject:'数学',date:'2026-10-19',minutes:20,taskProgressMinutes:20}]});
 const recordedParentPlan=buildRollingPlan(recordedParent,{startDate:today,days:7,now});
 assert.deepEqual(find(recordedParentPlan,60).slot,{date:today,start:'08:00',end:'08:40',minutes:40});
 assert.equal(find(recordedParentPlan,60).fixed,false);
 assert.equal(find(recordedParentPlan,60).after.start,'');
 assert.equal(find(recordedParentPlan,61),undefined);
 assert.equal(skippedOf(recordedParentPlan,61).code,'dependency');
 assert.match(skippedOf(recordedParentPlan,61).reason,/仅安排剩余量|未固定时段/);
}
console.log('PASS rolling plan: dependency ordering, fixed-dependent caps, cycles/missing/paused prerequisites and deadlines');

// 7. Every skip category carries a concrete reason; no study days, fragmented
// gaps, zero/complete remaining work, focus drafts and invalid options are safe.
{
 const saturdayOnly={windows:[{id:'sat',label:'周六',kind:'study',weekdays:[6],start:'08:00',end:'12:00'}]};
 const noDaysState=makeState([task(70,{title:'无课表',minutes:30,due:'2026-10-19'})],{settings:{studyTimetable:saturdayOnly}});
 const noDays=buildRollingPlan(noDaysState,{startDate:today,days:2,now});
 assert.equal(noDays.changes.length,0);
 assert.equal(skippedOf(noDays,70).code,'no-time');
 assert.match(skippedOf(noDays,70).reason,/没有可用学习时段/);
 assert.deepEqual(noDays.days.map(day=>[day.date,day.enabled,day.budget,day.freeMinutes]),[[today,false,0,0],['2026-10-21',false,0,0]]);

 const fragmented={windows:[
  {id:'am',label:'上午',kind:'study',weekdays:[2],start:'08:00',end:'12:00'},
  {id:'b1',label:'课1',kind:'busy',weekdays:[2],start:'09:00',end:'09:30'},
  {id:'b2',label:'课2',kind:'busy',weekdays:[2],start:'10:00',end:'10:30'},
  {id:'b3',label:'课3',kind:'busy',weekdays:[2],start:'11:00',end:'11:30'},
 ]};
 const fragmentedState=makeState([task(71,{title:'无连续空档',minutes:100,due:'2026-10-19'})],{settings:{studyTimetable:fragmented}});
 const fragmentedPlan=buildRollingPlan(fragmentedState,{startDate:today,days:1,now});
 assert.equal(fragmentedPlan.changes.length,0);
 assert.equal(skippedOf(fragmentedPlan,71).code,'no-slot');
 assert.match(skippedOf(fragmentedPlan,71).reason,/没有可容纳 100 分钟的连续空档/);
 assert.equal(fragmentedPlan.days[0].budget,150);
 assert.deepEqual(fragmentedPlan.days[0].freeWindows,[{start:'08:00',end:'08:50'},{start:'09:40',end:'09:50'},{start:'10:40',end:'10:50'},{start:'11:40',end:'12:00'}]);

 const emptyRemaining=makeState([
  task(72,{title:'已完成剩余量',minutes:60,actual:60,remainingMinutes:0}),
  task(73,{title:'实际已达预计',minutes:60,actual:60}),
  task(74,{title:'正在专注',minutes:30}),
  task(75,{title:'时间无效',due:'not-a-day',minutes:30}),
 ],{focusDraft:{taskId:74,status:'running'}});
 const emptyPlan=buildRollingPlan(emptyRemaining,{startDate:today,days:7,now});
 assert.equal(emptyPlan.changes.length,0);
 assert.equal(skippedOf(emptyPlan,72).code,'remaining-zero');
 assert.match(skippedOf(emptyPlan,72).reason,/剩余工作量为 0/);
 assert.equal(skippedOf(emptyPlan,73).code,'actual-reached');
 assert.match(skippedOf(emptyPlan,73).reason,/已达到或超过原预计时长/);
 assert.equal(skippedOf(emptyPlan,74).code,'focus');
 assert.match(skippedOf(emptyPlan,74).reason,/专注/);
 assert.equal(skippedOf(emptyPlan,75).code,'invalid-date');
 assert.match(skippedOf(emptyPlan,75).reason,/日期/);

 // A candidate that cannot fit keeps its original workload on its due day.
 // It must not free that day's budget for a later candidate.
 const squeezedState=makeState([
  task(76,{title:'失败的大任务',minutes:70,priority:'高'}),
  task(77,{title:'不能借用的容量',minutes:60,priority:'中'}),
 ],{settings:{studyTimetable:{windows:[{id:'one-hour',label:'一小时',kind:'study',weekdays:[2],start:'08:00',end:'09:00'}]}}});
 const squeezed=buildRollingPlan(squeezedState,{startDate:today,days:1,now});
 assert.equal(squeezed.changes.length,0,'neither task may rely on capacity freed by the other failing');
 assert.equal(skippedOf(squeezed,76).code,'no-capacity');
 assert.equal(skippedOf(squeezed,77).code,'no-capacity');
 assert.equal(squeezed.days[0].existingLoad,130,'both unfinished tasks keep charging their original day');
 assert.equal(squeezed.days[0].reserved,0);
 assert.equal(squeezed.days[0].remaining,0);

 assert.throws(()=>buildRollingPlan(noDaysState,{startDate:'2026-10-19',days:7,now}),/开始日期不能早于今天/);
 assert.throws(()=>buildRollingPlan(noDaysState,{startDate:'2026-02-30',days:7,now}),/开始日期无效/);
 assert.throws(()=>buildRollingPlan(noDaysState,{startDate:today,days:0,now}),/排程天数/);
 assert.throws(()=>buildRollingPlan(noDaysState,{startDate:today,days:31,now}),/排程天数/);
 assert.throws(()=>buildRollingPlan(noDaysState,{startDate:today,days:7,now:new Date('not-a-date')}),/当前时间无效/);
 assert.throws(()=>buildRollingPlan(null,{now}),/学习状态无效/);
 assert.throws(()=>applyRollingPlan(noDaysState,{kind:'other',changes:[]},{now}),/滚动计划无效/);
 assert.throws(()=>undoRollingPlan(noDaysState,{kind:ROLLING_PLAN_KIND,version:1,changes:'bad'}),/滚动计划无效/);

 const empty=buildRollingPlan({tasks:[],sessions:[],settings:{}},{startDate:today,days:7,now});
 assert.deepEqual(empty.changes,[]);
 assert.deepEqual(empty.skipped,[]);
 assert.deepEqual(empty.range,{startDate:today,endDate:'2026-10-26',days:7});
 assert.equal(empty.days.length,7);
 assert.equal(empty.days[0].budget,660,'legacy default windows are 08–12, 14–18 and 19–22');
 assert.match(empty.summary,/未来 7 天/);
 assert.equal(empty.review.counts.scheduled,0);
 assert.equal(empty.sampleNotes.length,1);
}
console.log('PASS rolling plan: reason-bearing skips for no time/gap/remaining/focus/date, invalid options and empty state');
console.log('PASS ROLLING PLAN: all pure rolling-plan checks passed');
