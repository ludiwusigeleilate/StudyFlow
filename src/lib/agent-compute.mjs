import {taskBlocks,isTaskActive} from './task-schedule.mjs';
import {remainingWork,learningForecast} from './learning.mjs';
import {weeklyReview} from './growth.mjs';
import {localDay,shiftDay,toMinute,toClock,PRIORITIES,detectConflict} from './planner.mjs';
import {dayCapacity,findFreeSlot} from './schedule-capacity.mjs';
import {dependencyError,taskConstraintError} from './task-constraints.mjs';

export const COMPUTE_TOOLS=Object.freeze(['estimate_task_duration','calculate_free_slots','generate_schedule','detect_schedule_conflicts','preview_reschedule','analyze_plan_risk','generate_review']);
export function matchesDate(date,args){
 return (!args.date||date===args.date)&&(!args.startDate||date>=args.startDate)&&(!args.endDate||date<=args.endDate);
}
export function matchesTask(task,args){
 const blocks=taskBlocks(task);
 return (!args.subject||task.subject===args.subject)&&(!args.taskId||task.id===args.taskId)&&(!args.timingState||task.timingState===args.timingState)&&
   (blocks.length?blocks.some(block=>matchesDate(block.date,args)):matchesDate(task.due,args));
}
export function computeTool(name,args,learning,now=new Date()){
 const state={tasks:learning.tasks||[],sessions:learning.studyHistory||[],notes:learning.notes||[],goals:learning.goals||[],settings:learning.settings||{},examDate:learning.settings?.examToolsEnabled===true?learning.examDate||'':''};
 const tasks=state.tasks.filter(t=>matchesTask(t,args));
 const today=args.date||localDay(now),scope=learning.scope;
 if(args.taskId&&!state.tasks.some(t=>t.id===args.taskId))throw new Error('任务不在本次授权范围');
 if(name==='estimate_task_duration')return {items:remainingWork(state).tasks.filter(t=>tasks.some(item=>item.id===t.id)).map(t=>({taskId:t.id,remainingMinutes:t.remaining,samples:t.calibration.samples,factor:t.calibration.factor,fallback:t.calibration.samples<3,manual:Number.isInteger(t.remainingMinutes)})),scope};
 if(name==='generate_review'||name==='analyze_plan_risk'){
  const sessions=state.sessions.filter(s=>(!args.taskId||s.taskId===args.taskId)&&(!args.subject||s.subject===args.subject));
  const subjects=args.subject?[args.subject]:learning.subjects;
  const notes=args.taskId?[]:state.notes.filter(n=>!args.subject||n.subject===args.subject);
  const filtered={...state,tasks,sessions,subjects,notes};
  if(name==='analyze_plan_risk')return {...learningForecast(filtered,localDay(now)),scope,partial:!scope?.recordsComplete};
  const end=args.date||args.endDate||localDay(now),start=args.date||args.startDate||(args.endDate?shiftDay(end,-6):'');
  if(start>localDay(now)||start>end)throw Error('复盘起始日期不能晚于今天或结束日期');
  const report=weeklyReview(filtered,today,localDay(now),start?{start,end}:null);
  return {...report,scopeSubjects:args.subject?[args.subject]:[],scope,partial:!scope?.recordsComplete,draft:true};
 }
 if(name==='detect_schedule_conflicts')return {items:tasks.flatMap(t=>{
  const scheduleBlocks=taskBlocks(t).filter(block=>matchesDate(block.date,args));
  const conflict=detectConflict({...t,scheduleBlocks},state.tasks,t.id),constraint=dependencyError(t,state.tasks)||taskConstraintError(t,state.tasks);
  const fixed=isTaskActive(t)&&scheduleBlocks.some(block=>{const start=toMinute(block.start),end=toMinute(block.end);return dayCapacity({...state,tasks:[]},block.date,{},now).busy.some(([a,b])=>start!==null&&end!==null&&start<b&&a<end);});
  return [...(conflict?[{taskId:t.id,otherTaskId:conflict.id,reason:'任务时段重叠'}]:[]),...(constraint?[{taskId:t.id,reason:constraint}]:[]),...(fixed?[{taskId:t.id,reason:'任务与课表固定占用重叠'}]:[])];
 }).concat((learning.capacity||[]).filter(d=>matchesDate(d.date,args)&&d.load>d.budget).map(d=>({date:d.date,reason:'当天任务总时长超过已记录的课表空档'}))),scope,partial:true};
 const days=(learning.capacity||[]).filter(d=>matchesDate(d.date,args)).sort((a,b)=>a.date.localeCompare(b.date));
 if(!days.length||args.date&&!days.some(d=>d.date===args.date))throw new Error('日期容量不在本次授权范围');
 if(name==='calculate_free_slots')return {days:days.map(d=>({date:d.date,remaining:d.remaining,enabled:d.enabled,slots:d.freeWindows||[]})),scope};
 if(days.some(d=>!Number.isFinite(d.remaining)||typeof d.enabled!=='boolean'||!Array.isArray(d.freeWindows)||d.freeWindows.some(pair=>!Array.isArray(pair)||pair.length!==2||toMinute(pair[0])===null||toMinute(pair[1])===null||toMinute(pair[0])>=toMinute(pair[1]))))throw new Error('本次资料缺少完整日期容量，无法安全排程');
 if(scope?.truncatedTasks)throw new Error('任务范围被截断，请缩小范围后重新规划');
 // Supplied free windows already subtract fixed events and all occupied blocks.
 // Never reconstruct capacity from a subset of the user's tasks.
 const capacities=new Map(days.map(d=>[d.date,{...d,windows:(d.freeWindows||[]).map(([a,b])=>[toMinute(a),toMinute(b)]),busy:[],min:d.date<localDay(now)?1440:d.date===localDay(now)?Math.ceil((now.getHours()*60+now.getMinutes()+1)/5)*5:0}]));
 const movable=tasks.filter(t=>isTaskActive(t)&&!taskBlocks(t).length&&!t.locked&&!t.start&&!t.end&&!t.actual&&t.canMove!==false);
 const candidateIds=new Set(movable.map(t=>t.id)),ordered=[],pending=[...movable];
 const compare=(a,b)=>PRIORITIES.indexOf(a.priority)-PRIORITIES.indexOf(b.priority)||a.due.localeCompare(b.due)||a.id-b.id;
 // Pick ready tasks in the same stable priority order; never reverse a chain
 // merely because its dependent has a higher priority or appears first.
 while(pending.length){
  const ready=pending.filter(t=>(t.dependsOn||[]).every(id=>!candidateIds.has(id)||ordered.some(item=>item.id===id))).sort(compare)[0];
  if(!ready)break;ordered.push(ready);pending.splice(pending.indexOf(ready),1);
 }
 const assignments=[],unscheduled=[];
 // Release only candidates that are genuinely moved. A failed candidate keeps
 // its original budget, so restart with it protected rather than overbooking.
 const blocked=new Map(pending.map(t=>[t.id,'任务依赖存在循环，保留原安排']));
 while(true){
  assignments.length=0;unscheduled.length=0;
  const attempt=new Map([...capacities].map(([date,d])=>[date,{...d,busy:[]}])) ;
  for(const t of movable.filter(t=>!blocked.has(t.id))){const d=attempt.get(t.due);if(d)d.remaining+=Number(t.minutes)||0;}
  let retry=false;
  for(const t of [...ordered,...pending]){
   if(blocked.has(t.id)){unscheduled.push({id:t.id,reason:blocked.get(t.id)});continue;}
   const prerequisites=(t.dependsOn||[]).map(id=>state.tasks.find(item=>item.id===id));
   const missing=prerequisites.some(item=>!item);
   const before=prerequisites.filter(item=>item&&!item.done).map(item=>assignments.find(assignment=>assignment.id===item.id)||(!candidateIds.has(item.id)&&isTaskActive(item)&&(()=>{const last=taskBlocks(item).map(b=>({...b,due:b.date})).sort((a,b)=>a.due.localeCompare(b.due)||a.end.localeCompare(b.end)).at(-1);return last?{...item,...last}:item;})()));
   const unavailable=before.some(item=>!item||toMinute(item.start)===null||toMinute(item.end)===null);
   if(missing||unavailable){blocked.set(t.id,missing?'前置任务不在本次授权范围，保留原安排':'前置任务尚无可用安排，保留原安排');retry=true;continue;}
   const slotFor=d=>{
    if(before.some(item=>item.due>d.date))return null;
    const minStart=Math.max(0,...before.filter(item=>item.due===d.date).map(item=>toMinute(item.end)));
    const slot=findFreeSlot(d,Number(t.minutes),{minStart});
    if(!slot)return null;
    // Already-fixed dependents also constrain where their prerequisite can go.
    if(state.tasks.some(item=>!candidateIds.has(item.id)&&!item.done&&(item.dependsOn||[]).includes(t.id)&&item.start&&item.end&&(d.date>item.due||d.date===item.due&&slot.end>toMinute(item.start))))return null;
    return slot;
   };
   const goalDeadline=state.goals.find(goal=>goal.id===t.goalId)?.deadline;
   const target=[...attempt.values()].find(d=>(name==='preview_reschedule'||d.date===t.due)&&(!t.deadline||d.date<=t.deadline)&&(!goalDeadline||d.date<=goalDeadline)&&(!state.examDate||d.date<=state.examDate)&&slotFor(d));
   if(!target){blocked.set(t.id,'可用容量或截止日期不足，保留原安排');retry=true;continue;}
   const slot=slotFor(target);target.busy.push([slot.start,slot.end]);target.remaining-=Number(t.minutes);
   assignments.push({id:t.id,title:t.title,from:t.due,due:target.date,start:toClock(slot.start),end:toClock(slot.end),minutes:t.minutes});
  }
  if(!retry)break;
 }
 return {assignments,unscheduled,skipped:unscheduled,scope,preview:true,baseScheduleVersion:learning.scheduleVersion||null,feasible:unscheduled.length===0,changes:assignments,unchangedTaskIds:state.tasks.filter(task=>!assignments.some(change=>change.id===task.id)).map(task=>task.id),unplannedTaskIds:unscheduled.map(task=>task.id),conflicts:unscheduled.map(task=>({taskId:task.id,reason:task.reason})),requiresApproval:true};
}
