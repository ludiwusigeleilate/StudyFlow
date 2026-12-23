import assert from 'node:assert/strict';
import {explainScheduleConflict,suggestConflictAlternatives,findNearestSlot,CONFLICT_KINDS} from '../src/lib/agent-conflict.mjs';

// Pure conflict engine for explicit user-requested times. All fixtures are
// synthetic. 2026-12-24 is a Thursday (weekday 4), 2026-12-25 a Friday.
const D='2026-12-24',NEXT='2026-12-25';
const NOW=new Date(2026,11,23,12,0,0);
const clone=value=>JSON.parse(JSON.stringify(value));
const json=value=>JSON.parse(JSON.stringify(value));
const task=(id,extra={})=>({id,title:`任务${id}`,subject:'英语',priority:'中',due:D,minutes:60,actual:0,done:false,start:'',end:'',...extra});
const state=(tasks,settings={},events=[],extra={})=>({tasks,sessions:[],goals:[],events,settings,...extra});
const timetable=windows=>({studyTimetable:{windows}});
const EVENING={id:'study-evening',label:'晚间学习',kind:'study',weekdays:[4,5],start:'18:00',end:'23:00'};
const CLASS={id:'class-evening',label:'晚课',kind:'busy',weekdays:[4],start:'19:00',end:'20:00'};
const ENGLISH=task(1,{title:'英语阅读'});
const ACCEPT=state([ENGLISH],timetable([EVENING,CLASS]));
const REQ19={date:D,start:'19:00',end:'20:00'};
const req=(extra={})=>({date:D,start:'19:00',end:'20:00',...extra});
const source=(result,kind,code)=>result.sources.find(item=>item.kind===kind&&(code===undefined||item.code===code));
const serializable=(value,label)=>assert.deepEqual(json(value),value,`${label} must be JSON serializable`);

assert.deepEqual(CONFLICT_KINDS,['task','class','event','capacity']);
console.log('PASS exports: explainScheduleConflict, suggestConflictAlternatives, findNearestSlot, CONFLICT_KINDS');

// ---- Acceptance: tomorrow 19:00-20:00 has a class; English wants 19:00 + 60 min ----
{
  const before=clone(ACCEPT);
  const explanation=explainScheduleConflict(ACCEPT,ENGLISH,req(),{now:NOW});
  assert.equal(explanation.conflict,true);
  assert.equal(explanation.code,'class');
  assert.deepEqual(explanation.requested,{date:D,start:'19:00',end:'20:00',minutes:60});
  assert.equal(explanation.taskId,1);
  assert.equal(explanation.blocked,false);
  assert.equal(explanation.movable,true);
  assert.equal(explanation.unsupported,false);
  assert.equal(explanation.deadline,null);
  assert.equal(explanation.sources.length,1,'the class is the only blocker');
  const clash=source(explanation,'class','class');
  assert.ok(clash);
  assert.equal(clash.id,'class-evening');
  assert.equal(clash.title,'晚课');
  assert.equal(clash.date,D);
  assert.equal(clash.start,'19:00');
  assert.equal(clash.end,'20:00');
  assert.equal(clash.weekPattern,'weekly');
  assert.match(clash.reason,/与课表固定占用「晚课」冲突/);
  assert.match(clash.reason,/19:00–20:00/);
  assert.match(explanation.reason,/晚课/);
  assert.equal(source(explanation,'task'),undefined,'the moved task itself is not an occupancy source');
  assert.deepEqual(explanation.gaps,[{start:'20:10',end:'23:00'}],'free gap after class keeps the 10-minute break');
  serializable(explanation,'explain');

  const suggested=suggestConflictAlternatives(ACCEPT,ENGLISH,req(),{now:NOW});
  assert.equal(suggested.conflict,true);
  assert.equal(suggested.allowNextDay,false);
  assert.equal(suggested.lookahead,7);
  assert.deepEqual(suggested.searchedDates,[D]);
  assert.equal(suggested.shortage,null);
  assert.equal(suggested.explanation,'');
  assert.equal(suggested.candidates.length,1);
  assert.deepEqual(suggested.candidates[0],{
    date:D,start:'20:10',end:'21:10',minutes:60,tier:'same-day',offsetMinutes:70,
    reason:'同日 20:10–21:10 可用（较请求晚 70 分钟）',
  });
  assert.equal(suggested.candidates[0].start>='20:00',true,'the same-day candidate starts after the class ends');
  assert.equal(suggested.sources.length,1);
  assert.deepEqual(suggested.gaps,[{start:'20:10',end:'23:00'}]);
  serializable(suggested,'suggest');

  // A request may start exactly when the class ends: explicit times are not
  // forced to keep the 10-minute rest buffer.
  assert.equal(explainScheduleConflict(ACCEPT,ENGLISH,{date:D,start:'20:00',end:'21:00'},{now:NOW}).conflict,false);
  // {date,start} falls back to the task duration; {date,start,minutes} is equivalent.
  assert.deepEqual(explainScheduleConflict(ACCEPT,ENGLISH,{date:D,start:'19:00'},{now:NOW}).requested,{date:D,start:'19:00',end:'20:00',minutes:60});
  assert.deepEqual(explainScheduleConflict(ACCEPT,ENGLISH,{date:D,start:'19:00',minutes:60},{now:NOW}).requested,{date:D,start:'19:00',end:'20:00',minutes:60});
  assert.equal(explainScheduleConflict(ACCEPT,ENGLISH,{date:D,start:'19:00',minutes:60},{now:NOW}).conflict,true);

  // allowNextDay is opt-in. Same-day stays first, the next day is added after it.
  const withNext=suggestConflictAlternatives(ACCEPT,ENGLISH,req(),{now:NOW,allowNextDay:true});
  assert.deepEqual(withNext.searchedDates,[D,NEXT]);
  assert.equal(withNext.candidates.length,3);
  assert.equal(withNext.candidates[0].tier,'same-day');
  assert.equal(withNext.candidates[0].start,'20:10');
  const nextDay=withNext.candidates.filter(item=>item.tier==='next-day');
  assert.deepEqual(nextDay.map(item=>[item.date,item.start,item.end,item.offsetMinutes]),[
    [NEXT,'19:00','20:00',1440],
    [NEXT,'18:00','19:00',1380],
  ]);
  assert.equal(nextDay[0].minutes,60);
  assert.equal(withNext.shortage,null);
  serializable(withNext,'suggest allowNextDay');

  // Choosing a candidate and applying it produces a conflict-free task.
  const chosen=suggested.candidates[0];
  const moved={...ENGLISH,due:chosen.date,start:chosen.start,end:chosen.end};
  const movedState={...ACCEPT,tasks:[moved]};
  assert.equal(explainScheduleConflict(movedState,moved,{date:chosen.date,start:chosen.start,end:chosen.end},{now:NOW}).conflict,false);
  assert.equal(explainScheduleConflict(movedState,moved,{date:chosen.date,start:chosen.start,end:chosen.end},{now:NOW}).sources.length,0);
  assert.deepEqual(ACCEPT,before,'explain/suggest never mutate state or task');
  assert.deepEqual(ENGLISH,task(1,{title:'英语阅读'}),'task input stays untouched');
}
console.log('PASS acceptance: class conflict explained, same-day 20:10 candidate, opt-in next day, no silent move');

// ---- Events: unfinished reminder time inside [start,end); boundaries and done events ----
{
  const STUDY_EVENT={id:'study-event',label:'晚间学习',kind:'study',weekdays:[4],start:'19:00',end:'22:00'};
  const event=(extra={})=>({id:'event-meeting',title:'线上会议',date:D,time:'19:30',minutesBefore:15,done:false,...extra});
  const EVENT_STATE=state([ENGLISH],timetable([STUDY_EVENT]),[event()]);
  const explanation=explainScheduleConflict(EVENT_STATE,ENGLISH,req(),{now:NOW});
  assert.equal(explanation.conflict,true);
  assert.equal(explanation.code,'event');
  const hit=source(explanation,'event','event');
  assert.ok(hit);
  assert.equal(hit.id,'event-meeting');
  assert.equal(hit.title,'线上会议');
  assert.equal(hit.start,'19:30');
  assert.equal(hit.end,'19:30');
  assert.equal(hit.time,'19:30');
  assert.equal(hit.date,D);
  assert.match(hit.reason,/与未完成提醒事件「线上会议」冲突（19:30）/);
  assert.deepEqual(explanation.gaps,[{start:'19:00',end:'22:00'}]);
  const suggested=suggestConflictAlternatives(EVENT_STATE,ENGLISH,req(),{now:NOW});
  assert.equal(suggested.candidates.length,1);
  assert.deepEqual(suggested.candidates[0],{
    date:D,start:'19:35',end:'20:35',minutes:60,tier:'same-day',offsetMinutes:35,
    reason:'同日 19:35–20:35 可用（较请求晚 35 分钟）',
  },'candidates skip the 19:30 reminder point even though it is not a busy interval');

  // start boundary is included (same as editTimes), end boundary is not.
  const startEvent={...EVENT_STATE,events:[event({id:'e-start',title:'开始会议',time:'19:00',minutesBefore:0})]};
  assert.equal(explainScheduleConflict(startEvent,ENGLISH,req(),{now:NOW}).conflict,true);
  assert.equal(source(explainScheduleConflict(startEvent,ENGLISH,req(),{now:NOW}),'event','event').time,'19:00');
  assert.deepEqual(suggestConflictAlternatives(startEvent,ENGLISH,req(),{now:NOW}).candidates.map(item=>[item.start,item.end,item.offsetMinutes]),[['19:05','20:05',5]]);
  const endEvent={...EVENT_STATE,events:[event({id:'e-end',title:'结束会议',time:'20:00'})]};
  assert.equal(explainScheduleConflict(endEvent,ENGLISH,req(),{now:NOW}).conflict,false,'an event at the requested end time does not overlap');
  assert.equal(suggestConflictAlternatives(endEvent,ENGLISH,req(),{now:NOW}).candidates[0].offsetMinutes,0,'the exact requested slot is offered when available');
  // Completed events no longer block anything.
  const doneEvent={...EVENT_STATE,events:[event({done:true})]};
  assert.equal(explainScheduleConflict(doneEvent,ENGLISH,req(),{now:NOW}).conflict,false);
  assert.equal(suggestConflictAlternatives(doneEvent,ENGLISH,req(),{now:NOW}).candidates.length,1);
  assert.equal(suggestConflictAlternatives(doneEvent,ENGLISH,req(),{now:NOW}).candidates[0].offsetMinutes,0);
}
console.log('PASS events: unfinished reminder inside/at start of window, boundaries, completed events, candidate skipping');

// ---- Existing tasks, self exclusion, locked/in-progress/done occupiers ----
{
  const MATH=task(2,{title:'数学刷题',due:D,start:'19:00',end:'20:00',minutes:60});
  const SELF_STATE=state([MATH],timetable([EVENING]));
  // Moving a task onto its own current block is not a conflict: its old block is released first.
  assert.equal(explainScheduleConflict(SELF_STATE,MATH,req(),{now:NOW}).conflict,false);
  assert.equal(explainScheduleConflict(SELF_STATE,MATH,{date:D,start:'19:30',end:'20:30'},{now:NOW}).conflict,false,'old block never conflicts with the moved task itself');
  assert.equal(explainScheduleConflict(SELF_STATE,MATH,{date:D,start:'20:00',end:'21:00'},{now:NOW}).conflict,false);
  assert.deepEqual(explainScheduleConflict(SELF_STATE,MATH,{date:D,start:'20:00',end:'21:00'},{now:NOW}).gaps,[{start:'18:00',end:'23:00'}]);
  const exact=suggestConflictAlternatives(SELF_STATE,MATH,{date:D,start:'20:00',end:'21:00'},{now:NOW});
  assert.equal(exact.conflict,false);
  assert.equal(exact.shortage,null);
  assert.deepEqual(exact.candidates.map(item=>[item.date,item.start,item.end,item.offsetMinutes,item.tier]),[[D,'20:00','21:00',0,'same-day']]);
  assert.equal(exact.candidates[0].reason,'请求时段可用');

  // Another task on 19:00-20:00 blocks English; candidate keeps the 10-minute break.
  const BOTH=state([ENGLISH,MATH],timetable([EVENING]));
  const blocked=explainScheduleConflict(BOTH,ENGLISH,req(),{now:NOW});
  assert.equal(blocked.conflict,true);
  assert.equal(blocked.code,'task-overlap');
  const other=source(blocked,'task','task-overlap');
  assert.ok(other);
  assert.equal(other.id,2);
  assert.equal(other.title,'数学刷题');
  assert.equal(other.start,'19:00');
  assert.equal(other.end,'20:00');
  assert.equal(other.date,D);
  assert.match(other.reason,/与已有任务「数学刷题」时段重叠/);
  assert.deepEqual(suggestConflictAlternatives(BOTH,ENGLISH,req(),{now:NOW}).candidates.map(item=>[item.start,item.end,item.offsetMinutes]),[['20:10','21:10',70]]);

  // Locked/started occupiers stay put and are reported as such.
  const lockedOther=state([ENGLISH,{...MATH,locked:true}],timetable([EVENING]));
  const lockedHit=source(explainScheduleConflict(lockedOther,ENGLISH,req(),{now:NOW}),'task','task-overlap');
  assert.equal(lockedHit.locked,true);
  assert.match(lockedHit.reason,/与已锁定任务「数学刷题」时段重叠，需保留原安排/);
  assert.deepEqual(suggestConflictAlternatives(lockedOther,ENGLISH,req(),{now:NOW}).candidates.map(item=>item.start),['20:10']);
  const progressOther=state([ENGLISH,{...MATH,actual:10}],timetable([EVENING]));
  const progressHit=source(explainScheduleConflict(progressOther,ENGLISH,req(),{now:NOW}),'task','task-overlap');
  assert.equal(progressHit.inProgress,true);
  assert.match(progressHit.reason,/与进行中任务「数学刷题」时段重叠，需保留原记录/);
  const doneOther=state([ENGLISH,{...MATH,done:true}],timetable([EVENING]));
  const doneHit=source(explainScheduleConflict(doneOther,ENGLISH,req(),{now:NOW}),'task','task-overlap');
  assert.equal(doneHit.done,true);
  assert.match(doneHit.reason,/与已完成任务「数学刷题」的时段重叠/);
}
console.log('PASS tasks: self-exclusion, title/ID/time sources, locked/in-progress/done occupiers, 10-minute break');

// ---- Target task state: locked, in progress, paused/done; unlock is required, no candidates ----
{
  for(const [extra,code,pattern] of [
    [{locked:true},'task-locked',/任务已锁定/],
    [{actual:15},'task-in-progress',/进行中/],
    [{status:'paused'},'task-inactive',/已暂停/],
    [{done:true},'task-inactive',/已完成/],
  ]){
    const blockedTask={...ENGLISH,...extra};
    const explanation=explainScheduleConflict(ACCEPT,blockedTask,req(),{now:NOW});
    assert.equal(explanation.conflict,true,`${code} cannot be rescheduled`);
    assert.equal(explanation.blocked,true);
    assert.equal(explanation.movable,false);
    assert.equal(explanation.code,code);
    assert.match(explanation.reason,pattern);
    const stateHit=explanation.sources.find(item=>item.kind==='capacity'&&item.code===code);
    assert.ok(stateHit,`${code} is listed as a source`);
    assert.match(stateHit.reason,pattern);
    assert.ok(explanation.sources.some(item=>item.kind==='class'),'time conflicts are still explained');
    const suggested=suggestConflictAlternatives(ACCEPT,blockedTask,req(),{now:NOW,allowNextDay:true});
    assert.deepEqual(suggested.candidates,[],`${code} offers no silent alternatives`);
    assert.equal(suggested.shortage.code,code);
    assert.equal(suggested.shortage.dates.length,0);
    assert.match(suggested.explanation,pattern);
    const nearest=findNearestSlot(ACCEPT,blockedTask,{date:D,after:'19:00',now:NOW,allowNextDay:true});
    assert.equal(nearest.found,false);
    assert.equal(nearest.shortage.code,code);
    assert.match(nearest.reason,pattern);
  }
  // A study session or a running focus draft also means the task has started.
  const sessionState={...ACCEPT,sessions:[{taskId:1,date:D,minutes:10}]};
  assert.equal(explainScheduleConflict(sessionState,ENGLISH,req(),{now:NOW}).code,'task-in-progress');
  const focusState={...ACCEPT,focusDraft:{taskId:1,status:'running'}};
  assert.equal(explainScheduleConflict(focusState,ENGLISH,req(),{now:NOW}).code,'task-in-progress');
  const idleFocus={...ACCEPT,focusDraft:{taskId:1,status:'idle'}};
  assert.notEqual(explainScheduleConflict(idleFocus,ENGLISH,req(),{now:NOW}).code,'task-in-progress');
  // A task without an ID must not be confused with a missing focus draft/session.
  const anonymous={...ENGLISH,id:undefined};
  delete anonymous.id;
  assert.equal(explainScheduleConflict(ACCEPT,anonymous,req(),{now:NOW}).code,'class');
}
console.log('PASS target state: locked, in-progress (actual/session/focus), paused and done tasks are blocked with explanation');

// ---- Batch exclusion and previously selected candidates (occupied / working state) ----
{
  // A batch moves T1 and T2 together: T2's old 20:10-21:10 block must not block T1.
  const T2_FIXED=task(2,{title:'数学刷题',due:D,start:'20:10',end:'21:10',minutes:60});
  const BATCH=state([task(1,{title:'英语阅读'}),T2_FIXED],timetable([EVENING,CLASS]));
  const requestLater={date:D,start:'20:10',end:'21:10'};
  const withoutExclusion=explainScheduleConflict(BATCH,BATCH.tasks[0],requestLater,{now:NOW});
  assert.equal(withoutExclusion.conflict,true);
  assert.equal(source(withoutExclusion,'task','task-overlap').id,2);
  const excluded=explainScheduleConflict(BATCH,BATCH.tasks[0],requestLater,{now:NOW,excludeTaskIds:[2]});
  assert.equal(excluded.conflict,false,'same-batch task is excluded from occupancy');
  assert.deepEqual(excluded.sources,[]);
  assert.equal(excluded.gaps.length,1);
  const excludedSuggest=suggestConflictAlternatives(BATCH,BATCH.tasks[0],requestLater,{now:NOW,excludeTaskIds:[2]});
  assert.equal(excludedSuggest.conflict,false);
  assert.equal(excludedSuggest.shortage,null);
  assert.deepEqual(excludedSuggest.candidates.map(item=>[item.date,item.start,item.end,item.offsetMinutes]),[[D,'20:10','21:10',0]],'the requested slot itself becomes available');

  // A candidate already chosen for another task consumes capacity and blocks its
  // interval through options.occupied even before the caller writes it to state.
  const OCC_STATE=state([task(2,{title:'数学刷题'})],timetable([EVENING,CLASS]));
  const occupied=[{date:D,start:'20:10',end:'21:10',title:'英语阅读',taskId:1}];
  const occupiedRequest={date:D,start:'20:30',end:'21:30'};
  const occExplain=explainScheduleConflict(OCC_STATE,OCC_STATE.tasks[0],occupiedRequest,{now:NOW,occupied});
  assert.equal(occExplain.conflict,true);
  const occHit=source(occExplain,'task','occupied-overlap');
  assert.ok(occHit,'previously selected candidate is listed as a task source');
  assert.equal(occHit.selected,true);
  assert.equal(occHit.id,1);
  assert.equal(occHit.title,'英语阅读');
  assert.equal(occHit.start,'20:10');
  assert.equal(occHit.end,'21:10');
  assert.match(occHit.reason,/同批已选时段「英语阅读」/);
  const occSuggest=suggestConflictAlternatives(OCC_STATE,OCC_STATE.tasks[0],occupiedRequest,{now:NOW,occupied});
  assert.deepEqual(occSuggest.candidates.map(item=>[item.start,item.end,item.offsetMinutes]),[['21:20','22:20',50]],'selected candidate stays occupied and keeps the 10-minute break');
  // Array form and missing date are accepted too (defaults to requested date).
  const arrayOccupied=[{start:'20:10',end:'21:10',title:'已选英语'}];
  const arrayExplain=explainScheduleConflict(OCC_STATE,OCC_STATE.tasks[0],occupiedRequest,{now:NOW,occupied:arrayOccupied});
  assert.equal(arrayExplain.conflict,true);
  assert.equal(source(arrayExplain,'task','occupied-overlap').title,'已选英语');
  serializable(occSuggest,'suggest with occupied');

  // Two tasks in a row: first picks 20:10-21:10, the working state then pushes the
  // second task to 21:20-22:20 (consecutive same-day placement).
  const T1=task(1,{title:'英语阅读'}),T2=task(2,{title:'数学刷题'});
  const TWO=state([T1,T2],timetable([EVENING,CLASS]));
  const first=suggestConflictAlternatives(TWO,T1,REQ19,{now:NOW});
  assert.deepEqual(first.candidates.map(item=>[item.start,item.end,item.offsetMinutes]),[['20:10','21:10',70]]);
  const working={...TWO,tasks:TWO.tasks.map(item=>item.id===1?{...item,due:D,start:'20:10',end:'21:10'}:item)};
  const second=suggestConflictAlternatives(working,T2,REQ19,{now:NOW});
  assert.equal(second.sources.length,1);
  assert.equal(second.sources[0].kind,'class','requested 19:00-20:00 only overlaps the class, not T1');
  assert.deepEqual(second.candidates.map(item=>[item.start,item.end,item.offsetMinutes]),[['21:20','22:20',140]],'second task starts 10 minutes after the first selected candidate');
  assert.deepEqual(first.candidates[0].date,D);
  serializable(second,'suggest working state');
}
console.log('PASS occupancy: batch exclusion, options.occupied, working state and consecutive same-day placement');

// ---- Capacity, window, whole-day-full, no timetable, past date and elapsed time ----
{
  // 40% planning buffer leaves 30 of 60 needed minutes on the day: physical gaps
  // exist, so the shortage is a capacity shortage, not a missing gap.
  const CAP=state([ENGLISH,task(9,{title:'大任务',due:D,minutes:150})],{...timetable([EVENING]),planningBufferPercent:40});
  const capExplain=explainScheduleConflict(CAP,ENGLISH,req(),{now:NOW});
  assert.equal(capExplain.conflict,true);
  assert.equal(capExplain.code,'capacity-budget');
  const capHit=source(capExplain,'capacity','capacity-budget');
  assert.ok(capHit);
  assert.match(capHit.reason,/已安排 150 分钟/);
  assert.match(capHit.reason,/每日可用上限 180 分钟/);
  assert.match(capHit.reason,/剩余 30 分钟/);
  assert.deepEqual(capExplain.gaps,[{start:'18:00',end:'23:00'}],'physical gaps still exist; the budget is what is missing');
  const capSuggest=suggestConflictAlternatives(CAP,ENGLISH,req(),{now:NOW});
  assert.deepEqual(capSuggest.candidates,[]);
  assert.equal(capSuggest.shortage.code,'capacity');
  assert.equal(capSuggest.shortage.needMinutes,60);
  assert.equal(capSuggest.shortage.limitedByDeadline,false);
  assert.equal(capSuggest.shortage.deadline,null);
  assert.deepEqual(capSuggest.shortage.dates.map(item=>[item.date,item.code,item.maxFreeMinutes,item.remaining,item.load,item.budget]),[[D,'capacity',300,30,150,180]]);
  assert.deepEqual(capSuggest.shortage.dates[0].freeWindows,[{start:'18:00',end:'23:00'}]);
  assert.match(capSuggest.explanation,/剩余学习容量 30 分钟，不足 60 分钟/);
  assert.match(capSuggest.explanation,/未允许跨日，只检查了请求当天/);
  assert.equal(capSuggest.shortage.reason,capSuggest.explanation);

  // A 90-minute study window split by a 10-minute class leaves gaps of 50 and 20
  // minutes: total budget is enough, but there is no contiguous hour.
  const SHORT_STATE=state([ENGLISH],timetable([
    {id:'study-short',label:'短时段',kind:'study',weekdays:[4],start:'19:00',end:'20:40'},
    {id:'class-short',label:'短课',kind:'busy',weekdays:[4],start:'20:00',end:'20:10'},
  ]));
  const shortExplain=explainScheduleConflict(SHORT_STATE,ENGLISH,{date:D,start:'19:10',end:'20:10'},{now:NOW});
  assert.equal(shortExplain.conflict,true);
  assert.equal(shortExplain.code,'class');
  assert.equal(shortExplain.sources.length,1);
  assert.deepEqual(shortExplain.gaps,[]);
  const shortSuggest=suggestConflictAlternatives(SHORT_STATE,ENGLISH,{date:D,start:'19:10',end:'20:10'},{now:NOW});
  assert.deepEqual(shortSuggest.candidates,[]);
  assert.equal(shortSuggest.shortage.code,'window-too-short');
  const shortDay=shortSuggest.shortage.dates[0];
  assert.equal(shortDay.code,'window-too-short');
  assert.equal(shortDay.maxFreeMinutes,50);
  assert.deepEqual(shortDay.freeWindows,[{start:'19:00',end:'19:50'},{start:'20:20',end:'20:40'}]);
  assert.match(shortSuggest.explanation,/最长连续空档仅 50 分钟，不足 60 分钟/);

  // The class covers the whole 19:00-22:00 study window: no gap at all.
  const FULL=state([ENGLISH],timetable([
    {id:'study-full',label:'晚间学习',kind:'study',weekdays:[4,5],start:'19:00',end:'22:00'},
    {id:'class-full',label:'晚课连上',kind:'busy',weekdays:[4],start:'19:00',end:'22:00'},
  ]));
  const fullExplain=explainScheduleConflict(FULL,ENGLISH,req(),{now:NOW});
  assert.equal(fullExplain.conflict,true);
  assert.equal(fullExplain.code,'class');
  assert.deepEqual(fullExplain.gaps,[]);
  const fullSuggest=suggestConflictAlternatives(FULL,ENGLISH,req(),{now:NOW});
  assert.deepEqual(fullSuggest.candidates,[]);
  assert.equal(fullSuggest.allowNextDay,false);
  assert.deepEqual(fullSuggest.searchedDates,[D]);
  assert.equal(fullSuggest.shortage.code,'day-full');
  const fullDay=fullSuggest.shortage.dates[0];
  assert.equal(fullDay.code,'day-full');
  assert.equal(fullDay.maxFreeMinutes,0);
  assert.deepEqual(fullDay.freeWindows,[]);
  assert.equal(fullDay.enabled,true);
  assert.match(fullSuggest.explanation,/可用时段已被课表固定占用占满，没有连续 60 分钟的空档/);
  assert.match(fullSuggest.explanation,/未允许跨日，只检查了请求当天/);
  // Explicit opt-in looks at the next day (Friday has the same 19:00-22:00 window, no class).
  const fullNext=suggestConflictAlternatives(FULL,ENGLISH,req(),{now:NOW,allowNextDay:true});
  assert.deepEqual(fullNext.searchedDates,[D,NEXT]);
  assert.deepEqual(fullNext.candidates.map(item=>[item.date,item.start,item.end,item.tier,item.offsetMinutes]),[[NEXT,'19:00','20:00','next-day',1440]]);
  assert.equal(fullNext.shortage,null);

  // Saturday has no study window; the next available date within lookahead is Dec 31.
  const satExplain=explainScheduleConflict(ACCEPT,ENGLISH,{date:'2026-12-26',start:'19:00',end:'20:00'},{now:NOW});
  assert.equal(satExplain.conflict,true);
  assert.equal(satExplain.code,'no-study-window');
  assert.ok(source(satExplain,'capacity','no-study-window'));
  assert.deepEqual(satExplain.gaps,[]);
  const satSuggest=suggestConflictAlternatives(ACCEPT,ENGLISH,{date:'2026-12-26',start:'19:00',end:'20:00'},{now:NOW,allowNextDay:true});
  assert.deepEqual(satSuggest.searchedDates,['2026-12-26','2026-12-27','2026-12-28','2026-12-29','2026-12-30','2026-12-31']);
  assert.deepEqual(satSuggest.candidates.map(item=>[item.date,item.start,item.end,item.tier,item.offsetMinutes]),[['2026-12-31','20:10','21:10','next-day',7270]]);
  assert.equal(satSuggest.shortage,null);

  // Past dates and elapsed time today are rejected without candidates.
  const tomorrowNow=new Date(2026,11,24,12,0,0);
  const pastExplain=explainScheduleConflict(ACCEPT,ENGLISH,{date:'2026-12-23',start:'19:00',end:'20:00'},{now:tomorrowNow});
  assert.equal(pastExplain.conflict,true);
  assert.equal(pastExplain.code,'past');
  assert.ok(source(pastExplain,'capacity','past'));
  assert.deepEqual(pastExplain.gaps,[]);
  const pastSuggest=suggestConflictAlternatives(ACCEPT,ENGLISH,{date:'2026-12-23',start:'19:00',end:'20:00'},{now:tomorrowNow});
  assert.deepEqual(pastSuggest.candidates,[]);
  assert.equal(pastSuggest.shortage.code,'past');
  assert.deepEqual(pastSuggest.searchedDates,['2026-12-23']);
  assert.match(pastSuggest.explanation,/已过/);

  const lateNow=new Date(2026,11,24,19,30,0);
  const lateState=state([ENGLISH],{});
  const lateExplain=explainScheduleConflict(lateState,ENGLISH,req(),{now:lateNow});
  assert.equal(lateExplain.conflict,true);
  assert.equal(lateExplain.code,'time-passed');
  assert.ok(source(lateExplain,'capacity','time-passed'));
  assert.match(source(lateExplain,'capacity','time-passed').reason,/今天 19:35 之前的时间已过/);
  assert.deepEqual(lateExplain.gaps,[{start:'19:35',end:'22:00'}]);
  const lateSuggest=suggestConflictAlternatives(lateState,ENGLISH,req(),{now:lateNow});
  assert.deepEqual(lateSuggest.candidates.map(item=>[item.date,item.start,item.end,item.offsetMinutes]),[[D,'19:35','20:35',35]],'today never schedules into the elapsed past');
  serializable(fullSuggest,'shortage day-full');
  serializable(capSuggest,'shortage capacity');
  serializable(shortSuggest,'shortage window-too-short');
}
console.log('PASS shortage: capacity, window-too-short, whole day full, no study window, past date, elapsed today');

// ---- Outside study windows, event-covered gap and segmented block limit ----
{
  // 07:00-08:00 is outside the default study windows; same-day nearest slots follow it.
  const plain=state([ENGLISH],{});
  const outside=explainScheduleConflict(plain,ENGLISH,{date:D,start:'07:00',end:'08:00'},{now:NOW});
  assert.equal(outside.conflict,true);
  assert.equal(outside.code,'outside-window');
  const outsideHit=source(outside,'capacity','outside-window');
  assert.ok(outsideHit);
  assert.match(outsideHit.reason,/不在当天可用学习时间内/);
  assert.match(outsideHit.reason,/08:00–12:00/);
  assert.deepEqual(outside.gaps,[{start:'08:00',end:'12:00'},{start:'14:00',end:'18:00'},{start:'19:00',end:'22:00'}]);
  const outsideSuggest=suggestConflictAlternatives(plain,ENGLISH,{date:D,start:'07:00',end:'08:00'},{now:NOW});
  assert.deepEqual(outsideSuggest.candidates.map(item=>[item.start,item.end,item.offsetMinutes]),[['08:00','09:00',60],['14:00','15:00',420],['19:00','20:00',720]],'nearest available windows on the same date');
  assert.equal(outsideSuggest.candidates.every(item=>item.date===D&&item.tier==='same-day'),true);

  // A 60-minute window with an unfinished event at 19:30 has a physical gap but no event-free hour.
  const TIGHT=state([ENGLISH],timetable([{id:'study-tight',label:'紧时段',kind:'study',weekdays:[4],start:'19:00',end:'20:00'}]),[{id:'tight-event',title:'提醒',date:D,time:'19:30',done:false}]);
  const tightExplain=explainScheduleConflict(TIGHT,ENGLISH,req(),{now:NOW});
  assert.equal(tightExplain.code,'event');
  const tightSuggest=suggestConflictAlternatives(TIGHT,ENGLISH,req(),{now:NOW});
  assert.deepEqual(tightSuggest.candidates,[]);
  assert.equal(tightSuggest.shortage.code,'event');
  assert.deepEqual(tightSuggest.shortage.dates[0].freeWindows,[{start:'19:00',end:'20:00'}]);
  assert.equal(tightSuggest.shortage.dates[0].maxFreeMinutes,60);
  assert.match(tightSuggest.explanation,/空档都与未完成提醒事件冲突/);

  // Replacing a 240-minute block with 250 minutes would make two blocks total 610 > 600.
  const LONG=task(8,{title:'长任务',minutes:600,due:D,scheduleBlocks:[
    {id:'l1',date:D,start:'08:00',end:'12:00'},
    {id:'l2',date:D,start:'13:00',end:'19:00'},
  ]});
  const LONG_STATE=state([LONG],timetable([{id:'study-long',label:'长时段',kind:'study',weekdays:[4],start:'08:00',end:'20:00'}]));
  const over=explainScheduleConflict(LONG_STATE,LONG,{date:D,start:'08:00',end:'12:10'},{now:NOW,blockId:'l1'});
  assert.equal(over.conflict,true);
  assert.equal(over.code,'block-limit');
  assert.match(source(over,'capacity','block-limit').reason,/其他分段 360 分钟，本次 250 分钟/);
  const overSuggest=suggestConflictAlternatives(LONG_STATE,LONG,{date:D,start:'08:00',end:'12:10'},{now:NOW,blockId:'l1'});
  assert.deepEqual(overSuggest.candidates,[]);
  assert.equal(overSuggest.shortage.code,'block-limit');
  assert.match(overSuggest.explanation,/600 分钟上限/);
}
console.log('PASS extras: outside study window, event-covered gap, 600-minute segmented limit');

// ---- allowNextDay lookahead + task/goal/exam deadlines ----
{
  const FRIDAY_FULL={id:'class-friday',label:'周五满课',kind:'busy',weekdays:[5],start:'18:00',end:'23:00'};
  const LOOK=state([ENGLISH],timetable([EVENING,CLASS,FRIDAY_FULL]));
  const withNext=suggestConflictAlternatives(LOOK,ENGLISH,req(),{now:NOW,allowNextDay:true});
  assert.deepEqual(withNext.searchedDates,[D,NEXT,'2026-12-26','2026-12-27','2026-12-28','2026-12-29','2026-12-30','2026-12-31']);
  assert.deepEqual(withNext.candidates.map(item=>[item.date,item.start,item.tier,item.offsetMinutes]),[
    [D,'20:10','same-day',70],
    ['2026-12-31','20:10','next-day',10150],
  ],'default lookahead is 7 days and stops at the first following date with a slot');
  const shortLook=suggestConflictAlternatives(LOOK,ENGLISH,req(),{now:NOW,allowNextDay:true,lookahead:6});
  assert.deepEqual(shortLook.searchedDates.slice(-1),['2026-12-30']);
  assert.deepEqual(shortLook.candidates.map(item=>item.tier),['same-day'],'lookahead=6 does not reach Dec 31');
  assert.equal(suggestConflictAlternatives(LOOK,ENGLISH,req(),{now:NOW,allowNextDay:false,lookahead:7}).candidates.length,1,'allowNextDay=false wins over lookahead');
  assert.equal(suggestConflictAlternatives(LOOK,ENGLISH,req(),{now:NOW}).candidates.every(item=>item.date===D),true,'default never crosses the requested date');
  // A deadline inside the lookahead range cuts off later dates even when a same-day slot exists.
  const bounded=suggestConflictAlternatives(LOOK,{...ENGLISH,deadline:'2026-12-30'},req(),{now:NOW,allowNextDay:true});
  assert.equal(bounded.candidates.length,1);
  assert.equal(bounded.candidates[0].date,D);
  assert.equal((bounded.searchedDates.at(-1))<='2026-12-30',true);
  assert.equal(bounded.candidates.some(item=>item.date>'2026-12-30'),false);

  // Same-day full, Friday free: deadline/goal/exam cut off the next-day candidate.
  const FULL=state([ENGLISH],timetable([
    {id:'study-full',label:'晚间学习',kind:'study',weekdays:[4,5],start:'19:00',end:'22:00'},
    {id:'class-full',label:'晚课连上',kind:'busy',weekdays:[4],start:'19:00',end:'22:00'},
  ]));
  const unrestricted=suggestConflictAlternatives(FULL,ENGLISH,req(),{now:NOW,allowNextDay:true});
  assert.deepEqual(unrestricted.candidates.map(item=>[item.date,item.start,item.offsetMinutes]),[[NEXT,'19:00',1440]]);

  const taskDeadline=suggestConflictAlternatives(FULL,{...ENGLISH,deadline:D},req(),{now:NOW,allowNextDay:true});
  assert.deepEqual(taskDeadline.candidates,[]);
  assert.deepEqual(taskDeadline.searchedDates,[D]);
  assert.equal(taskDeadline.shortage.code,'day-full');
  assert.equal(taskDeadline.shortage.limitedByDeadline,true);
  assert.deepEqual(taskDeadline.shortage.deadline,{date:D,label:'任务截止日期'});
  assert.match(taskDeadline.explanation,/最晚可安排到 2026-12-24（任务截止日期）/);
  assert.match(taskDeadline.explanation,/不能顺延到更晚日期/);

  const goalState={...FULL,goals:[{id:7,title:'英语目标',deadline:D}]};
  const goalDeadline=suggestConflictAlternatives(goalState,{...ENGLISH,goalId:7},req(),{now:NOW,allowNextDay:true});
  assert.deepEqual(goalDeadline.candidates,[]);
  assert.deepEqual(goalDeadline.shortage.deadline,{date:D,label:'目标截止日期'});
  assert.match(goalDeadline.explanation,/目标截止日期/);
  assert.equal(goalDeadline.shortage.limitedByDeadline,true);

  const examState={...FULL,examDate:D,settings:{...FULL.settings,examToolsEnabled:true}};
  const examDeadline=suggestConflictAlternatives(examState,ENGLISH,req(),{now:NOW,allowNextDay:true});
  assert.deepEqual(examDeadline.candidates,[]);
  assert.deepEqual(examDeadline.shortage.deadline,{date:D,label:'考试日期'});
  assert.match(examDeadline.explanation,/考试日期/);
  // examDate only counts when exam tools are enabled, like the existing planner.
  const examDisabled={...FULL,examDate:D};
  assert.equal(suggestConflictAlternatives(examDisabled,ENGLISH,req(),{now:NOW,allowNextDay:true}).candidates.length,1);

  // The earliest of task/goal/exam deadlines wins.
  const mixed={...FULL,goals:[{id:7,title:'目标',deadline:D}]};
  const mixedExplain=explainScheduleConflict(mixed,{...ENGLISH,goalId:7,deadline:'2026-12-30'},{date:NEXT,start:'19:00',end:'20:00'},{now:NOW});
  assert.equal(mixedExplain.conflict,true);
  assert.equal(mixedExplain.code,'deadline');
  const mixedHit=source(mixedExplain,'capacity','deadline');
  assert.match(mixedHit.reason,/请求日期 2026-12-25 超过目标截止日期 2026-12-24/);
  assert.equal(mixedExplain.deadline.label,'目标截止日期');

  // Requested date already past every deadline: no search at all.
  const expired=suggestConflictAlternatives(FULL,{...ENGLISH,deadline:'2026-12-23'},req(),{now:NOW,allowNextDay:true});
  assert.deepEqual(expired.candidates,[]);
  assert.deepEqual(expired.searchedDates,[]);
  assert.equal(expired.shortage.code,'deadline');
  assert.deepEqual(expired.shortage.dates,[]);
  assert.match(expired.explanation,/请求日期 2026-12-24 超过任务截止日期 2026-12-23/);
  assert.deepEqual(explainScheduleConflict(FULL,{...ENGLISH,deadline:'2026-12-23'},req(),{now:NOW}).sources.map(item=>item.code),['deadline','class']);

  // The next day's candidates also avoid its unfinished events (same 10-minute break).
  const nextEvent={...FULL,events:[{id:'fri-meeting',title:'周会',date:NEXT,time:'19:30',done:false}]};
  const nextEventSuggest=suggestConflictAlternatives(nextEvent,ENGLISH,req(),{now:NOW,allowNextDay:true});
  assert.deepEqual(nextEventSuggest.candidates.map(item=>[item.date,item.start,item.end,item.offsetMinutes]),[[NEXT,'19:35','20:35',1475]]);
  serializable(taskDeadline,'suggest deadline shortage');
}
console.log('PASS cross-day: opt-in next day, lookahead 7, task/goal/exam deadline cut-offs, next-day events, no silent date change');

// ---- Term / odd-even weeks from the timetable ----
{
  const ODD=state([ENGLISH],{studyTimetable:{windows:[
    {id:'odd-class',label:'单周晚课',kind:'busy',weekdays:[4],start:'19:00',end:'20:00',weekPattern:'odd',termStart:'2026-12-21',termEnd:'2027-02-03'},
  ]}});
  const odd=explainScheduleConflict(ODD,ENGLISH,req(),{now:NOW});
  assert.equal(odd.conflict,true);
  const oddHit=source(odd,'class','class');
  assert.equal(oddHit.weekPattern,'odd');
  assert.equal(oddHit.termStart,'2026-12-21');
  assert.equal(oddHit.termEnd,'2027-02-03');
  assert.match(oddHit.reason,/单周周四 19:00–20:00/);
  assert.match(oddHit.reason,/学期 2026-12-21 至 2027-02-03/);
  // Dec 31 is week 2 (even week index): an odd-week class does not occur.
  assert.equal(explainScheduleConflict(ODD,ENGLISH,{date:'2026-12-31',start:'19:00',end:'20:00'},{now:NOW}).conflict,false);
  // Feb 4 would be an odd week but is after the term end; Dec 17 is before term start.
  assert.equal(explainScheduleConflict(ODD,ENGLISH,{date:'2027-02-04',start:'19:00',end:'20:00'},{now:NOW}).conflict,false);
  assert.equal(explainScheduleConflict(ODD,ENGLISH,{date:'2026-12-17',start:'19:00',end:'20:00'},{now:new Date(2026,11,14,12,0,0)}).conflict,false);
  // Term start/end dates themselves are inclusive.
  const MONDAY_ODD=state([ENGLISH],{studyTimetable:{windows:[
    {id:'odd-monday',label:'单周周一课',kind:'busy',weekdays:[1],start:'19:00',end:'20:00',weekPattern:'odd',termStart:'2026-12-21',termEnd:'2027-02-03'},
  ]}});
  assert.equal(explainScheduleConflict(MONDAY_ODD,ENGLISH,{date:'2026-12-21',start:'19:00',end:'20:00'},{now:NOW}).conflict,true,'termStart is included');
  assert.equal(explainScheduleConflict(MONDAY_ODD,ENGLISH,{date:'2026-12-14',start:'19:00',end:'20:00'},{now:new Date(2026,11,7,12,0,0)}).conflict,false,'before termStart is excluded');

  const EVEN=state([ENGLISH],{studyTimetable:{windows:[
    {id:'even-class',label:'双周晚课',kind:'busy',weekdays:[4],start:'19:00',end:'20:00',weekPattern:'even',termStart:'2026-12-21',termEnd:'2027-02-03'},
  ]}});
  assert.equal(explainScheduleConflict(EVEN,ENGLISH,req(),{now:NOW}).conflict,false,'first week is odd, so the even-week class is absent on Dec 24');
  const even=explainScheduleConflict(EVEN,ENGLISH,{date:'2026-12-31',start:'19:00',end:'20:00'},{now:NOW});
  assert.equal(even.conflict,true);
  const evenHit=source(even,'class','class');
  assert.equal(evenHit.weekPattern,'even');
  assert.match(evenHit.reason,/双周周四 19:00–20:00/);
  assert.equal(explainScheduleConflict(EVEN,ENGLISH,{date:'2027-02-04',start:'19:00',end:'20:00'},{now:NOW}).conflict,false,'even week outside term is excluded');
  serializable(even,'term source');
}
console.log('PASS timetable: weekly/odd/even patterns, term boundaries, source carries weekPattern/termStart/termEnd');

// ---- Cross-day and same-day multi-block tasks ----
{
  const MULTI_STUDY={id:'study-multi',label:'晚间学习',kind:'study',weekdays:[4,5],start:'19:00',end:'23:00'};
  const MULTI_CLASS={id:'class-multi',label:'晚课',kind:'busy',weekdays:[4],start:'19:00',end:'20:00'};
  const MB=task(5,{title:'分两天背单词',due:D,minutes:60,scheduleBlocks:[
    {id:'d1',date:D,start:'19:00',end:'19:30'},
    {id:'d2',date:NEXT,start:'19:00',end:'19:30'},
  ]});
  const MULTI=state([MB],timetable([MULTI_STUDY,MULTI_CLASS]));
  // Target block is inferred from the requested date; its old 19:00-19:30 slot is released.
  const blockReq={date:D,start:'19:00',end:'19:30'};
  const explain=explainScheduleConflict(MULTI,MB,blockReq,{now:NOW});
  assert.equal(explain.conflict,true);
  assert.equal(explain.blockId,'d1');
  assert.equal(explain.sources.length,1,'only the class blocks the target block');
  assert.equal(source(explain,'class').start,'19:00');
  assert.equal(source(explain,'task'),undefined,'the other block (Dec 25) and the old target block are not conflicts');
  assert.deepEqual(explain.gaps,[{start:'20:10',end:'23:00'}]);
  // Only the target block's 30 minutes are placed, not the whole 60-minute task.
  const sameDay=suggestConflictAlternatives(MULTI,MB,blockReq,{now:NOW});
  assert.deepEqual(sameDay.candidates.map(item=>[item.blockId,item.date,item.start,item.end,item.minutes,item.offsetMinutes]),[['d1',D,'20:10','20:40',30,70]]);
  // Moving the target block to Dec 25 must avoid the task's other block and keep the break.
  const withNext=suggestConflictAlternatives(MULTI,MB,blockReq,{now:NOW,allowNextDay:true});
  assert.deepEqual(withNext.candidates.map(item=>[item.blockId,item.date,item.start,item.end,item.minutes,item.tier,item.offsetMinutes]),[
    ['d1',D,'20:10','20:40',30,'same-day',70],
    ['d1',NEXT,'19:40','20:10',30,'next-day',1480],
  ]);
  assert.equal(withNext.candidates.some(item=>item.start<'19:40'&&item.date===NEXT),false,'Dec 25 19:00-19:30 belongs to d2 and needs a 10-minute break');

  // Two blocks on the same date without blockId are ambiguous: no guessing, no candidates.
  const MB2=task(6,{title:'同日两块',due:D,minutes:60,scheduleBlocks:[
    {id:'e1',date:D,start:'09:00',end:'09:30'},
    {id:'e2',date:D,start:'10:00',end:'10:30'},
  ]});
  const MULTI2=state([MB2],{});
  const ambiguous=explainScheduleConflict(MULTI2,MB2,{date:D,start:'09:15',end:'09:45'},{now:NOW});
  assert.equal(ambiguous.conflict,true);
  assert.equal(ambiguous.unsupported,true);
  assert.equal(ambiguous.blocked,true);
  assert.equal(ambiguous.movable,false);
  assert.equal(ambiguous.code,'unsupported-multi-block');
  assert.match(ambiguous.reason,/blockId/);
  assert.ok(source(ambiguous,'capacity','unsupported-multi-block'));
  assert.equal(ambiguous.blockId,undefined);
  const ambiguousSuggest=suggestConflictAlternatives(MULTI2,MB2,{date:D,start:'09:15',end:'09:45'},{now:NOW,allowNextDay:true});
  assert.deepEqual(ambiguousSuggest.candidates,[]);
  assert.equal(ambiguousSuggest.shortage.code,'unsupported-multi-block');
  assert.deepEqual(ambiguousSuggest.searchedDates,[]);
  assert.match(ambiguousSuggest.explanation,/blockId/);
  serializable(ambiguousSuggest,'unsupported multi-block');

  // Explicit blockId resolves the target; the old 09:00-09:30 block is released.
  const resolved=explainScheduleConflict(MULTI2,MB2,{date:D,start:'09:15',end:'09:45'},{now:NOW,blockId:'e1'});
  assert.equal(resolved.conflict,false);
  assert.equal(resolved.blockId,'e1');
  assert.deepEqual(resolved.sources,[]);
  const resolvedSuggest=suggestConflictAlternatives(MULTI2,MB2,{date:D,start:'09:15',end:'09:45'},{now:NOW,blockId:'e1'});
  assert.deepEqual(resolvedSuggest.candidates.map(item=>[item.blockId,item.start,item.end,item.minutes,item.offsetMinutes]),[['e1','09:15','09:45',30,0]]);

  // Moving e1 onto e2 is the task overlapping itself, not another task.
  const selfReq={date:D,start:'10:00',end:'10:30'};
  const selfExplain=explainScheduleConflict(MULTI2,MB2,selfReq,{now:NOW,blockId:'e1'});
  assert.equal(selfExplain.conflict,true);
  assert.equal(selfExplain.code,'self-overlap');
  const selfHit=source(selfExplain,'task','self-overlap');
  assert.ok(selfHit);
  assert.equal(selfHit.self,true);
  assert.equal(selfHit.id,6);
  assert.equal(selfHit.title,'同日两块');
  assert.equal(selfHit.start,'10:00');
  assert.equal(selfHit.end,'10:30');
  assert.match(selfHit.reason,/与本任务的其他分段时段重叠/);
  const selfSuggest=suggestConflictAlternatives(MULTI2,MB2,selfReq,{now:NOW,blockId:'e1'});
  assert.deepEqual(selfSuggest.candidates.map(item=>[item.start,item.end,item.minutes,item.offsetMinutes]),[
    ['10:40','11:10',30,40],
    ['09:20','09:50',30,-40],
    ['14:00','14:30',30,240],
  ],'nearest gaps around e2, ties prefer the later slot');
  assert.equal(selfSuggest.candidates.every(item=>item.end<='09:50'||item.start>='10:40'),true,'candidates keep a 10-minute break from the other block');
  assert.equal(selfSuggest.candidates.every(item=>item.start<='09:20'||item.start>='10:40'),true,'candidates never overlap the untouched block');
}
console.log('PASS multi-block: target block inference, cross-day other block, blockId disambiguation, self-overlap, unsupported ambiguity');

// ---- Dependency constraints (reuse task-constraints timing rules) ----
{
  const PRED =state([task(1,{title:'英语阅读',dependsOn:[2]}),task(2,{title:'数学',due:D,start:'20:00',end:'20:30',minutes:30})],timetable([EVENING]));
  const blocked=explainScheduleConflict(PRED,PRED.tasks[0],req(),{now:NOW});
  assert.equal(blocked.conflict,true);
  assert.equal(blocked.code,'dependency');
  const depHit=source(blocked,'capacity','dependency');
  assert.ok(depHit);
  assert.equal(depHit.relatedTaskId,2);
  assert.equal(depHit.relatedTitle,'数学');
  assert.match(depHit.reason,/需在「数学」结束（2026-12-24 20:30）之后开始/);
  const depSuggest=suggestConflictAlternatives(PRED,PRED.tasks[0],req(),{now:NOW});
  assert.deepEqual(depSuggest.candidates.map(item=>[item.start,item.end,item.offsetMinutes]),[['20:40','21:40',100]],'earlier candidates violate the predecessor, 20:40 respects it and the break');
  assert.equal(explainScheduleConflict(PRED,PRED.tasks[0],req(),{now:NOW,checkDependencies:false}).conflict,false,'dependency checks can be disabled explicitly');

  // Moving a prerequisite past a fixed dependent's start is rejected.
  const DEP =state([task(1,{title:'英语阅读'}),task(3,{title:'政治',due:D,start:'21:00',end:'21:30',minutes:30,dependsOn:[1]})],timetable([EVENING]));
  const laterReq={date:D,start:'20:30',end:'21:30'};
  const dep2=explainScheduleConflict(DEP,DEP.tasks[0],laterReq,{now:NOW});
  assert.equal(dep2.conflict,true);
  assert.ok(source(dep2,'task','task-overlap'),'the dependent is also a task occupancy source');
  const dep2Hit=source(dep2,'capacity','dependency');
  assert.ok(dep2Hit);
  assert.equal(dep2Hit.relatedTaskId,3);
  assert.equal(dep2Hit.relatedTitle,'政治');
  assert.match(dep2Hit.reason,/需在后续任务「政治」开始（2026-12-24 21:00）前完成/);
  const dep2Suggest=suggestConflictAlternatives(DEP,DEP.tasks[0],laterReq,{now:NOW});
  assert.deepEqual(dep2Suggest.candidates.map(item=>[item.start,item.end,item.offsetMinutes]),[['19:30','20:30',-60]],'only the earlier slot finishes before the dependent starts');

  // Cycles are rejected as dependency problems rather than crashing.
  const loopTask=task(1,{title:'自依赖',dependsOn:[1]});
  const loop=explainScheduleConflict(state([loopTask],timetable([EVENING])),loopTask,req(),{now:NOW});
  assert.equal(loop.conflict,true);
  assert.equal(loop.code,'dependency');
  assert.match(source(loop,'capacity','dependency').reason,/循环/);
}
console.log('PASS dependencies: predecessors, fixed dependents, checkDependencies option and cycle protection');

// ---- findNearestSlot for move/replan: earliest free slot, events, working state, opt-in next day ----
{
  const first=findNearestSlot(ACCEPT,ENGLISH,{date:D,after:'19:00',now:NOW});
  assert.equal(first.found,true);
  assert.deepEqual([first.date,first.start,first.end,first.minutes,first.tier,first.shortage],[D,'20:10','21:10',60,'same-day',null]);
  serializable(first,'findNearestSlot');
  assert.deepEqual(findNearestSlot(ACCEPT,ENGLISH,{date:NEXT,after:'19:00',now:NOW}),{...first,date:NEXT,start:'19:00',end:'20:00'});

  // Its own current 19:00-20:00 block is released before searching.
  const MATH=task(2,{title:'数学刷题',due:D,start:'19:00',end:'20:00',minutes:60});
  const selfState=state([MATH],timetable([EVENING]));
  const defaultDate=findNearestSlot(selfState,MATH,{after:'20:00',now:NOW});
  assert.deepEqual([defaultDate.found,defaultDate.date,defaultDate.start,defaultDate.end],[true,D,'20:00','21:00'],'date defaults to task.due; own block is not an obstacle');

  // Busy/occupied leaves a 10-minute buffer; previously selected candidates participate.
  const T1=task(1,{title:'英语阅读'}),T2=task(2,{title:'数学刷题'});
  const TWO=state([T1,T2],timetable([EVENING,CLASS]));
  const working={...TWO,tasks:TWO.tasks.map(item=>item.id===1?{...item,due:D,start:'20:10',end:'21:10'}:item)};
  const second=findNearestSlot(working,T2,{date:D,after:'19:00',now:NOW});
  assert.deepEqual([second.found,second.date,second.start,second.end,second.tier],[true,D,'21:20','22:20','same-day']);
  assert.deepEqual(findNearestSlot(TWO,T2,{date:D,after:'19:00',now:NOW,occupied:[{date:D,start:'20:10',end:'21:10',title:'英语阅读',taskId:1}]}).start,'21:20','options.occupied also participates');

  // Events are avoided in the same way as alternatives.
  const EVENT_STATE=state([ENGLISH],timetable([{id:'study-event',label:'晚间学习',kind:'study',weekdays:[4],start:'19:00',end:'22:00'}]),[{id:'event-meeting',title:'线上会议',date:D,time:'19:30',done:false}]);
  const eventFit=findNearestSlot(EVENT_STATE,ENGLISH,{date:D,after:'19:00',now:NOW});
  assert.deepEqual([eventFit.found,eventFit.start,eventFit.end],[true,'19:35','20:35']);

  // Today starts at the rounded current minute; after may narrow the search.
  const lateNow=new Date(2026,11,24,19,30,0);
  const todayFit=findNearestSlot(state([],{}),ENGLISH,{date:D,after:'19:00',now:lateNow});
  assert.deepEqual([todayFit.found,todayFit.start,todayFit.end],[true,'19:35','20:35']);
  const narrowed=findNearestSlot(ACCEPT,ENGLISH,{date:D,after:'21:00',now:NOW});
  assert.deepEqual([narrowed.start,narrowed.end],['21:00','22:00']);

  // No silent next day; explicit opt-in finds the earliest next-day slot.
  const FULL=state([ENGLISH],timetable([
    {id:'study-full',label:'晚间学习',kind:'study',weekdays:[4,5],start:'19:00',end:'22:00'},
    {id:'class-full',label:'晚课连上',kind:'busy',weekdays:[4],start:'19:00',end:'22:00'},
  ]));
  const noNext=findNearestSlot(FULL,ENGLISH,{date:D,after:'19:00',now:NOW});
  assert.equal(noNext.found,false);
  assert.equal(noNext.date,null);
  assert.equal(noNext.start,null);
  assert.equal(noNext.end,null);
  assert.equal(noNext.tier,'');
  assert.equal(noNext.shortage.code,'day-full');
  assert.match(noNext.reason,/未允许跨日/);
  assert.equal(noNext.allowNextDay,undefined);
  const nextFit=findNearestSlot(FULL,ENGLISH,{date:D,after:'19:00',now:NOW,allowNextDay:true});
  assert.deepEqual([nextFit.found,nextFit.date,nextFit.start,nextFit.end,nextFit.tier],[true,NEXT,'19:00','20:00','next-day']);
  const deadlineFit=findNearestSlot(FULL,{...ENGLISH,deadline:D},{date:D,after:'19:00',now:NOW,allowNextDay:true});
  assert.equal(deadlineFit.found,false);
  assert.equal(deadlineFit.shortage.code,'day-full');
  assert.equal(deadlineFit.shortage.limitedByDeadline,true);
  assert.match(deadlineFit.reason,/任务截止日期/);

  // Multi-block tasks need an explicit blockId; the target block's duration is kept.
  const MB=task(5,{title:'分两天背单词',due:D,minutes:60,scheduleBlocks:[
    {id:'d1',date:D,start:'19:00',end:'19:30'},
    {id:'d2',date:NEXT,start:'19:00',end:'19:30'},
  ]});
  const MB_STATE=state([MB],timetable([{id:'study-multi',label:'晚间学习',kind:'study',weekdays:[4,5],start:'19:00',end:'23:00'},{id:'class-multi',label:'晚课',kind:'busy',weekdays:[4],start:'19:00',end:'20:00'}]));
  const unsupported=findNearestSlot(MB_STATE,MB,{date:D,after:'19:00',now:NOW});
  assert.equal(unsupported.found,false);
  assert.equal(unsupported.shortage.code,'unsupported-multi-block');
  assert.match(unsupported.reason,/blockId|分段/);
  const blockFit=findNearestSlot(MB_STATE,MB,{date:D,after:'19:00',now:NOW,blockId:'d1'});
  assert.deepEqual([blockFit.found,blockFit.date,blockFit.start,blockFit.end,blockFit.minutes,blockFit.tier],[true,D,'20:10','20:40',30,'same-day']);
}
console.log('PASS findNearestSlot: earliest free slot, self exclusion, events, occupied/working state, buffer, opt-in next day, blockId');

// ---- Validation, immutability and JSON serialisation ----
{
  const base=state([ENGLISH],timetable([EVENING,CLASS]));
  const before=JSON.stringify(base);
  assert.throws(()=>explainScheduleConflict(base,ENGLISH,{date:'2026-02-30',start:'19:00',end:'20:00'},{now:NOW}),/日期/);
  assert.throws(()=>explainScheduleConflict(base,ENGLISH,{date:D,start:'9:00',end:'20:00'},{now:NOW}),/开始时间/);
  assert.throws(()=>explainScheduleConflict(base,ENGLISH,{date:D,start:'19:00',end:'25:00'},{now:NOW}),/结束时间/);
  assert.throws(()=>explainScheduleConflict(base,ENGLISH,{date:D,start:'20:00',end:'19:00'},{now:NOW}),/结束时间必须晚于开始时间/);
  assert.throws(()=>explainScheduleConflict(base,ENGLISH,{date:D,start:'19:00',end:'19:02'},{now:NOW}),/5–600/);
  assert.throws(()=>explainScheduleConflict(base,ENGLISH,{date:D,start:'19:00',end:'20:00',minutes:30},{now:NOW}),/一致/);
  assert.throws(()=>explainScheduleConflict(base,ENGLISH,{date:D,start:'19:00',minutes:3},{now:NOW}),/5–600/);
  assert.throws(()=>explainScheduleConflict(base,ENGLISH,{date:D,start:'23:30',minutes:60},{now:NOW}),/跨日/);
  assert.throws(()=>explainScheduleConflict(base,ENGLISH,null,{now:NOW}),/日期|时段/);
  assert.throws(()=>explainScheduleConflict(base,ENGLISH,{date:D,start:'19:00',end:'20:00'},{now:NOW,blockId:'nope'}),/分段/);
  assert.throws(()=>explainScheduleConflict(base,ENGLISH,{date:D,start:'19:00',end:'20:00'},{now:'not-a-date'}),/now/);
  assert.throws(()=>explainScheduleConflict(base,ENGLISH,{date:D,start:'19:00',end:'20:00'},{now:NOW,breakMinutes:-1}),/休息间隔/);
  assert.throws(()=>explainScheduleConflict(base,ENGLISH,{date:D,start:'19:00',end:'20:00'},{now:NOW,lookahead:31}),/lookahead/);
  assert.throws(()=>explainScheduleConflict(base,ENGLISH,{date:D,start:'19:00',end:'20:00'},{now:NOW,occupied:[{date:D,start:'20:00',end:'20:00'}]}),/occupied/);
  const noDuration=task(7,{title:'未设时长',minutes:undefined});
  assert.throws(()=>explainScheduleConflict(state([noDuration],{}),noDuration,{date:D,start:'19:00'},{now:NOW}),/时长/);
  assert.throws(()=>findNearestSlot(base,ENGLISH,{date:'bad-date',after:'19:00',now:NOW}),/日期/);
  assert.throws(()=>findNearestSlot(base,ENGLISH,{date:D,after:'24:00',now:NOW}),/after/);
  assert.throws(()=>findNearestSlot(base,ENGLISH,{date:D,minutes:3,now:NOW}),/5–600/);
  assert.throws(()=>suggestConflictAlternatives(base,ENGLISH,req(),{now:NOW,perDay:0}),/perDay/);
  assert.equal(JSON.stringify(base),before,'validation failures never mutate state');
  for(const value of [explainScheduleConflict(base,ENGLISH,req(),{now:NOW}),suggestConflictAlternatives(base,ENGLISH,req(),{now:NOW,allowNextDay:true}),findNearestSlot(base,ENGLISH,{date:D,after:'19:00',now:NOW})]){
    serializable(value,'result');
  }
}
console.log('PASS validation & purity: invalid requests throw Chinese errors, results are JSON serializable, inputs untouched');
console.log('PASS agent conflict engine: class/event/task/capacity sources, same-day nearest candidates, opt-in next day, shortage, multi-block and deadlines');
