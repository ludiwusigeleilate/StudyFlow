// Pure, deterministic "review the recent week and arrange the next seven days".
// No storage, network, timers or model calls. The result is a preview only;
// applyRollingPlan/undoRollingPlan are explicit helpers for a confirmed action.
import {remainingWork,learningForecast} from './learning.mjs';
import {weeklyReview,sameRecord} from './growth.mjs';
import {localDay,shiftDay,toClock,toMinute,PRIORITIES,validateTaskFields} from './planner.mjs';
import {dayCapacity,freeSlots,findFreeSlot} from './schedule-capacity.mjs';
import {taskBlocks,isTaskActive} from './task-schedule.mjs';
import {dependencyError,orderByDependencies} from './task-constraints.mjs';
import {editableLearningProfile,bookTaskProgress,recentStudyEvidence,learningProfileForPlanning} from './learning-profile.mjs';
import {preferenceValue} from './agent-preferences.mjs';
import {canonicalDate} from './growth-contract.mjs';
import {normalizeSubjects,validSubject} from './subjects.mjs';

export const ROLLING_PLAN_KIND='rolling-plan';
export const ROLLING_PLAN_VERSION=1;

const MAX_DAYS=30;
const WEEKDAYS=['周日','周一','周二','周三','周四','周五','周六'];
const clone=value=>JSON.parse(JSON.stringify(value));
const weekdayOf=date=>new Date(`${date}T12:00:00Z`).getUTCDay();
const array=value=>Array.isArray(value)?value:[];
const positive=value=>Math.max(0,Number(value)||0);
const priorityRank=task=>{const index=PRIORITIES.indexOf(task?.priority);return index<0?PRIORITIES.length:index;};
const compareTasks=(a,b)=>priorityRank(a)-priorityRank(b)||String(a.due||'').localeCompare(String(b.due||''))||(Number(a.id)||0)-(Number(b.id)||0);

function sessionSummary(sessions,taskId){
 let count=0,minutes=0;
 for(const session of sessions){if(session?.taskId===taskId){count++;minutes+=positive(session.minutes);}}
 return {count,minutes};
}
function eventBlocks(events,date){
 return events.filter(event=>event&&!event.done&&event.date===date&&toMinute(event.time)!==null)
  .map(event=>{const start=toMinute(event.time);return [start,Math.min(1440,start+5)];});
}
function eventList(events,date){
 return events.filter(event=>event&&!event.done&&event.date===date&&toMinute(event.time)!==null)
  .map(event=>({id:event.id??null,title:String(event.title??''),time:event.time,minutesBefore:Number.isInteger(event.minutesBefore)?event.minutesBefore:10}))
  .sort((a,b)=>a.time.localeCompare(b.time));
}

// Estimate the workload of one instance. `remainingMinutes` already registered
// by focus/editing wins. Without it, reuse remainingWork's subject calibration
// only when it does not increase the saved plan or break focus undo maths.
function resolveEstimate(task,workItem,sessions){
 const actual=positive(task.actual);
 const total=Number(task.minutes);
 const originalRemaining=Math.max(0,total-actual);
 const explicit=Number.isInteger(task.remainingMinutes)&&task.remainingMinutes>=0;
 const calibration=workItem?.calibration||{factor:1,samples:0};
 const samples=Number.isInteger(calibration.samples)?calibration.samples:0;
 const factor=Number.isFinite(calibration.factor)?calibration.factor:1;
 const rawRemaining=workItem?.remaining??(explicit?task.remainingMinutes:Math.max(5,Math.ceil(total*factor-actual)));
 const stats=sessionSummary(sessions,task.id);
 const recorded=actual>0||stats.count>0||!!task.checklist?.some(step=>step.done);
 const preserved={minutes:total,actual,sessionCount:stats.count,sessionMinutes:stats.minutes};
 const fail=(code,reason)=>({ok:false,code,reason,preserved});
 if(!Number.isSafeInteger(task.id)||task.id<=0)return fail('invalid-task','任务标识无效，无法自动安排');
 if(!Number.isInteger(total)||total<5||total>600)return fail('invalid-task','预计时长无效（需为 5–600 分钟），无法自动安排');
 if(explicit&&task.remainingMinutes>600)return fail('remaining','已登记剩余时长超过 600 分钟上限，请先拆分或调整');
 if(explicit&&task.remainingMinutes===0)return fail('remaining-zero','剩余工作量为 0，无需安排；如已完成可标记完成');
 if(!explicit){
  if(originalRemaining<=0)return fail('actual-reached',`已记录 actual ${actual} 分钟，已达到或超过原预计时长 ${total} 分钟；请确认是否完成，或手动修订剩余量后再安排`);
  if(originalRemaining<5)return fail('remaining-small',`按原预计时长扣除已记录 actual 后只剩 ${originalRemaining} 分钟，不足 5 分钟；请确认是否完成或调整任务`);
 }
 let source='original',duration=originalRemaining,calibrationApplied=false,note='';
 if(explicit){
  source='explicit';duration=task.remainingMinutes;
  if(duration<5)return fail('remaining-small',`已登记剩余时长 ${duration} 分钟，不足 5 分钟；请确认是否完成或调整剩余量`);
  note=`已登记剩余时长 ${duration} 分钟（优先于同科校准）：原预计总时长 ${total} 分钟、已记录 actual ${actual} 分钟，本次只安排剩余 ${duration} 分钟，保留预计总时长与专注历史`;
 }else if(samples>=3&&rawRemaining>=5&&rawRemaining<=originalRemaining){
  source='calibrated';duration=rawRemaining;calibrationApplied=true;
  const percent=Math.round(factor*100);
  note=rawRemaining<originalRemaining
   ?`同科「${task.subject||'未设置科目'}」样本充足（已完成且 actual>0 的 ${samples} 项，实际/预计中位比例 ${percent}%），校准估算剩余 ${rawRemaining} 分钟，低于原预计剩余 ${originalRemaining} 分钟，本次按校准安排 ${duration} 分钟`
   :`同科「${task.subject||'未设置科目'}」样本充足（已完成且 actual>0 的 ${samples} 项，实际/预计中位比例 ${percent}%），校准结果与原预计剩余 ${originalRemaining} 分钟一致，本次安排 ${duration} 分钟`;
 }else if(samples>=3&&rawRemaining>originalRemaining){
  // Raising remainingMinutes above minutes-actual makes removeTaskFocusMinutes
  // lose the extra time when a session is deleted. Keep the saved total and
  // explain the slower estimate instead of silently inflating workload.
  note=`同科「${task.subject||'未设置科目'}」样本充足（已完成且 actual>0 的 ${samples} 项，实际/预计中位比例 ${Math.round(factor*100)}%），校准估计需约 ${rawRemaining} 分钟，高于原预计剩余 ${originalRemaining} 分钟；为避免自动上调预计总时长或剩余量，本次仍按 ${duration} 分钟安排，可手动修订剩余量`;
 }else{
  const label=validSubject(task.subject)?`同科「${task.subject}」`:'通用任务（未设置科目）';
  note=`${label}${validSubject(task.subject)?'':'没有同科样本，'}样本不足（已完成且 actual>0 的 ${samples} 项，少于 3 项），沿用原预计时长，不做用时校准${validSubject(task.subject)?'':'，也不假设特定考试科目'}`;
  if(actual>0)note+=`；按原预计 ${total} 分钟扣除已记录 actual ${actual} 分钟，本次安排剩余 ${duration} 分钟`;
  else note+=`；本次安排原预计 ${duration} 分钟`;
 }
 const pinnable=!recorded&&duration===total;
 return {ok:true,source,applied:source!=='original',calibrationApplied,samples,factor,rawRemaining,originalRemaining,duration,pinnable,recorded,preserved,note};
}

function makeDay(state,date,excludeTaskIds,clock,events){
 const day=dayCapacity(state,date,{excludeTaskIds},clock);
 const blocks=eventBlocks(events,date);
 return {
  base:{...day,eventBlocks:blocks},
  work:{...day,busy:[...day.busy,...blocks],remaining:day.remaining,reserved:0,assignments:[]},
 };
}

function fixedDependentCaps(tasks){
 // A fixed task depending on a movable prerequisite limits where that
 // prerequisite may end. Build this once; candidates themselves have no blocks.
 const caps=new Map();
 for(const dependent of tasks){
  if(dependent.done||!isTaskActive(dependent))continue;
  const blocks=taskBlocks(dependent);
  if(!blocks.length)continue;
  const first=[...blocks].sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start))[0];
  const minute=toMinute(first.start);
  if(minute===null||!canonicalDate(first.date))continue;
  for(const id of dependent.dependsOn||[]){
   const current=caps.get(id);
   if(!current||first.date<current.date||(first.date===current.date&&minute<current.minute))caps.set(id,{date:first.date,minute,title:dependent.title||'后续任务'});
  }
 }
 return caps;
}

// Blocks from unfinished prerequisites. Same-plan pinned prerequisites provide
// blocks from `placed`; existing fixed prerequisites come from taskBlocks.
function dependencyRequirement(task,{taskById,placed,movableSet,blocked,pinnable}){
 const requirements=[];
 for(const id of task.dependsOn||[]){
  const dependency=taskById.get(id);
  if(!dependency)return {error:{code:'dependency',reason:'前置任务不存在，原任务保留'}};
  if(dependency.done)continue;
  let blocks=null;
  if(placed.has(id)){
   const assignment=placed.get(id);
   if(!assignment.fixed)return {error:{code:'dependency',reason:'前置任务本次仅安排剩余量、未固定时段，后续任务无法同时固定；请先完成前置任务或单独调整'}};
   blocks=assignment.blocks;
  }else if(movableSet.has(id)){
   return {error:{code:'dependency',reason:'前置任务未排入本次计划，后续任务保留'}};
  }else if(blocked.has(id)){
   return {error:{code:'dependency',reason:'前置任务未排入本次计划，后续任务保留'}};
  }else if(!isTaskActive(dependency)){
   return {error:{code:'dependency',reason:'前置任务未完成且已暂停或跳过，后续任务保留'}};
  }else{
   blocks=taskBlocks(dependency);
   if(!blocks.length)return {error:{code:'dependency',reason:'前置任务尚未完成且没有固定时段，无法排定先后，后续任务保留'}};
  }
  requirements.push({dependency,blocks});
 }
 if(!requirements.length)return {minDate:'',minStart:0};
 if(!pinnable)return {error:{code:'dependency',reason:'存在未完成前置任务，只有尚未开始且能固定时段的任务才可同时排定；原任务保留'}};
 let minDate='',minStart=0;
 for(const {dependency,blocks} of requirements){
  for(const block of blocks){
   if(!canonicalDate(block.date)||toMinute(block.end)===null)return {error:{code:'dependency',reason:'前置任务时段无效，后续任务保留'}};
   if(block.date>minDate){minDate=block.date;minStart=toMinute(block.end);}
   else if(block.date===minDate)minStart=Math.max(minStart,toMinute(block.end));
  }
 }
 return {minDate,minStart};
}

export function buildRollingPlan(state,{startDate,days=7,now=new Date()}={}){
 if(!state||typeof state!=='object'||Array.isArray(state))throw new Error('学习状态无效');
 if(state.tasks!==undefined&&!Array.isArray(state.tasks))throw new Error('任务数据无效');
 if(!Number.isInteger(days)||days<1||days>MAX_DAYS)throw new Error(`排程天数需为 1–${MAX_DAYS} 的整数`);
 const clock=now instanceof Date?new Date(now.getTime()):new Date(now);
 if(Number.isNaN(clock.getTime()))throw new Error('当前时间无效');
 const today=localDay(clock);
 if(startDate===undefined)startDate=today;
 try{if(shiftDay(startDate,0)!==startDate)throw 0;}catch{throw new Error('开始日期无效');}
 if(startDate<today)throw new Error('开始日期不能早于今天');
 if(startDate>shiftDay(today,365))throw new Error('开始日期超出可规划范围');

 const tasks=array(state.tasks),sessions=array(state.sessions),notes=array(state.notes),goals=array(state.goals),exams=array(state.exams),events=array(state.events);
 const settings=state.settings&&typeof state.settings==='object'?state.settings:{};
 const normalized={...state,tasks,sessions,notes,goals,exams,events,settings};
 const dates=Array.from({length:days},(_,index)=>shiftDay(startDate,index));
 const endDate=dates.at(-1);
 const examDate=settings.examToolsEnabled===true&&canonicalDate(state.examDate)?state.examDate:'';
 const bufferPercent=Math.max(0,Math.min(40,Number(settings.planningBufferPercent)||0));
 const taskById=new Map(tasks.map(task=>[task.id,task]));
 const taskSubjects=normalizeSubjects(tasks.map(task=>task.subject));
 const work=remainingWork(normalized);
 const workById=new Map(work.tasks.map(task=>[task.id,task]));
 const priorStart=shiftDay(startDate,-7),priorEnd=shiftDay(startDate,-1);

 // Review evidence reuses the existing forecast, weekly review, learning
 // profile and recent-focus helpers. No new profile or metrics are invented.
 const pastFull=weeklyReview(normalized,today,today,{start:priorStart,end:priorEnd});
 const past={start:pastFull.start,end:pastFull.end,until:pastFull.until,actual:pastFull.actual,planned:pastFull.planned,done:pastFull.done,due:pastFull.due,completion:pastFull.completion,activeDays:pastFull.activeDays,freeMinutes:pastFull.freeMinutes,previous:pastFull.previous,delta:pastFull.delta,subjects:pastFull.subjects.filter(item=>taskSubjects.includes(item.subject)),weak:pastFull.weak};
 const forecastFull=learningForecast(normalized,today);
 const forecast={remaining:forecastFull.remaining,activeDays:forecastFull.activeDays,pace:forecastFull.pace,daysNeeded:forecastFull.daysNeeded,completionDate:forecastFull.completionDate,target:forecastFull.target,daysToTarget:forecastFull.daysToTarget,targetNeed:forecastFull.targetNeed,backlog:forecastFull.backlog,risk:forecastFull.risk,explanation:forecastFull.explanation};
 const rawProfile=editableLearningProfile(settings.learningProfile);
 const chapterByTask=new Map();
 for(const course of rawProfile.courses)for(const book of course.books)for(const link of book.chapterTasks||[])if(!chapterByTask.has(link.taskId))chapterByTask.set(link.taskId,{subject:course.subject,book:book.title||book.chapter||course.subject,chapter:link.chapter});

 // Decide which active tasks are in scope and which are fixed history.
 const activeTasks=tasks.filter(isTaskActive);
 const moversAll=[],skippedEntries=[];
 for(const task of activeTasks){
  if(!canonicalDate(task.due)){skippedEntries.push({task,code:'invalid-date',reason:'任务缺少有效安排日期，未自动安排；请先在任务编辑中补全日期'});continue;}
  if(task.due>endDate)continue;
  const focus=state.focusDraft?.taskId===task.id&&state.focusDraft?.status&&state.focusDraft.status!=='idle';
  if(focus){skippedEntries.push({task,code:'focus',reason:'任务正在专注（或有未结束的专注草稿），不自动改期'});continue;}
  const fixed=taskBlocks(task).length>0||!!task.start||!!task.end;
  if(task.locked){skippedEntries.push({task,code:'locked',reason:`任务已锁定${fixed?'且已有固定时段':''}，保持原安排`});continue;}
  if(fixed){skippedEntries.push({task,code:'fixed',reason:'任务已有固定 start/end 或分段时段，保留原安排，不自动改期'});continue;}
  moversAll.push(task);
 }

 const inScopeActive=activeTasks.filter(task=>canonicalDate(task.due)&&task.due<=endDate);
 const scopeSubjects=normalizeSubjects(inScopeActive.map(task=>task.subject));
 const fallbackSubjects=scopeSubjects.length?scopeSubjects:taskSubjects;
 const activeSubjects=scopeSubjects.length?scopeSubjects:fallbackSubjects;
 const profileForPlanning=learningProfileForPlanning(normalized,activeSubjects);
 const recent=recentStudyEvidence(normalized,activeSubjects,clock);
 const chapterProgress=[];
 const tasksById=new Map(tasks.map(task=>[task.id,task]));
 for(const course of rawProfile.courses){
  if(!activeSubjects.includes(course.subject))continue;
  for(const book of course.books){
   const {completed,pending}=bookTaskProgress(book,tasksById);
   if(!book.title&&!book.chapter&&!completed.length&&!pending.length)continue;
   chapterProgress.push({subject:course.subject,book:book.title||book.chapter||'',chapter:book.chapter||'',practice:book.practice||'',weakness:book.weakness||'',completedChapters:completed,pendingChapters:pending});
  }
 }
 const estimates=new Map(),blocked=new Map();
 for(const task of moversAll){
  const estimate=resolveEstimate(task,workById.get(task.id),sessions);
  if(!estimate.ok){blocked.set(task.id,{code:estimate.code,reason:estimate.reason});continue;}
  const dependency=dependencyError(task,tasks);
  if(dependency){blocked.set(task.id,{code:'dependency',reason:`${dependency}，原任务保留`});continue;}
  estimates.set(task.id,estimate);
 }
 const readyMovers=moversAll.filter(task=>estimates.has(task.id)&&!blocked.has(task.id));
 const orderedResult=orderByDependencies(readyMovers,compareTasks);
 for(const task of orderedResult.pending)blocked.set(task.id,{code:'dependency-cycle',reason:'任务依赖存在循环，原任务保留并等待手动调整'});
 const ordered=orderedResult.ordered;
 // Sample notes only cover tasks that can actually be arranged; fixed/locked
 // tasks keep their original estimate and need no calibration explanation.
 const calibrationLabels=[...new Set(readyMovers.map(task=>typeof task.subject==='string'?task.subject:''))];
 const calibration=calibrationLabels.map(subject=>{
  const info=work.factors[subject]||{factor:1,samples:0};
  const enough=info.samples>=3;
  const label=validSubject(subject)?`同科「${subject}」`:'通用任务（未设置科目）';
  const note=enough
   ?`${label}样本充足（已完成且 actual>0 的 ${info.samples} 项，实际/预计中位比例 ${Math.round(info.factor*100)}%）；未登记 remainingMinutes 的任务仅在估计不超过原剩余时采用，偏慢时保守沿用原剩余。`
   :`${label}${validSubject(subject)?'':'没有同科样本，'}样本不足（已完成且 actual>0 的 ${info.samples} 项，少于 3 项），沿用原预计时长，不做用时校准${validSubject(subject)?'':'，不假设特定考试科目'}。`;
  return {subject,samples:info.samples,factor:info.factor,enough,note};
 });
 const sampleNotes=calibration.length?calibration.map(item=>item.note):['本次没有可自动安排的未固定任务；未做学科校准，固定/锁定任务保持原安排。'];
 const caps=fixedDependentCaps(tasks);
 let final=null;

 // A skipped task keeps its original day's workload. Restart after any new
 // skip so later proposals never rely on capacity that was not actually freed.
 for(let pass=0;pass<=moversAll.length+1;pass++){
  const movable=ordered.filter(task=>!blocked.has(task.id));
  const movableIds=movable.map(task=>task.id),movableSet=new Set(movableIds);
  const daysBase=dates.map(date=>makeDay(normalized,date,movableIds,clock,events));
  const placed=new Map(),placedInOrder=[],newBlocked=new Map();
  for(const task of ordered){
   if(blocked.has(task.id))continue;
   const estimate=estimates.get(task.id);
   const cap=caps.get(task.id);
   const dep=dependencyRequirement(task,{taskById,placed,movableSet,blocked,pinnable:estimate.pinnable});
   if(dep.error){newBlocked.set(task.id,dep.error);continue;}
   if(cap&&!estimate.pinnable){newBlocked.set(task.id,{code:'dependent-fixed',reason:`后续任务「${cap.title}」已有固定时段（${cap.date} ${toClock(cap.minute)} 开始），该任务本次未固定时段，无法保证先后顺序，保留原安排`});continue;}
   const limits=[];
   if(canonicalDate(task.deadline))limits.push({date:task.deadline,label:'任务截止日期'});
   const goal=goals.find(item=>item.id===task.goalId);
   if(goal&&canonicalDate(goal.deadline))limits.push({date:goal.deadline,label:`目标「${goal.title||goal.id}」截止日期`});
   if(examDate)limits.push({date:examDate,label:'考试日期'});
   limits.sort((a,b)=>a.date.localeCompare(b.date));
   const deadline=limits[0]||null;
   const from=[startDate,task.due,dep.minDate||''].filter(Boolean).sort().at(-1);
   const lastDate=[endDate,deadline?.date||''].filter(Boolean).sort()[0];
   if(lastDate<from||dep.minDate>endDate){
    if(dep.minDate>endDate||dep.minDate>lastDate){
     newBlocked.set(task.id,{code:'dependency',reason:`前置任务最晚在 ${dep.minDate} 结束，超出可安排范围，原任务保留`});continue;
    }
    if(deadline&&deadline.date<from){
     newBlocked.set(task.id,{code:'deadline',reason:`超出${deadline.label}（${deadline.date}），原任务保留`});continue;
    }
    newBlocked.set(task.id,{code:'no-slot',reason:'在可用日期范围内无法满足依赖或截止日期，原任务保留'});continue;
   }
   const capLast=cap&&cap.date<lastDate?cap.date:lastDate;
   if(cap&&cap.date<from){
    newBlocked.set(task.id,{code:'dependent-fixed',reason:`后续固定任务「${cap.title}」在 ${cap.date} ${toClock(cap.minute)} 开始，早于可安排日期，原任务保留`});continue;
   }
   const searchEnd=cap?capLast:lastDate;
   const scopeNote=deadline&&deadline.date<endDate?`${deadline.label}（${deadline.date}）前`:cap&&cap.date<endDate?`后续固定任务「${cap.title}」开始（${cap.date} ${toClock(cap.minute)}）前`:`未来 ${days} 天`;
   let chosen=null,sawEnabled=false,sawRemaining=false;
   for(const date of dates){
    if(date<from||date>searchEnd)continue;
    const day=daysBase[dates.indexOf(date)].work;
    if(!day.enabled)continue;
    sawEnabled=true;
    if(day.remaining<estimate.duration)continue;
    sawRemaining=true;
    const onCapDate=!!cap&&date===cap.date;
    const searchDay=onCapDate?{...day,busy:[...day.busy,[cap.minute,1440]]}:day;
    const slot=findFreeSlot(searchDay,estimate.duration,{minStart:dep.minDate===date?dep.minStart:0});
    if(slot){chosen={date,index:dates.indexOf(date),slot};break;}
   }
   if(!chosen){
    const prefix=dep.minDate?`前置任务最晚于 ${dep.minDate} 结束，之后在`:'在';
    const reason=!sawEnabled?`${prefix}${scopeNote}没有可用学习时段（课表未开放或不在学习日），原任务保留`
     :!sawRemaining?`${prefix}${scopeNote}的可用学习容量不足（固定安排、其他任务与计划缓冲后无法容纳 ${estimate.duration} 分钟），原任务保留`
     :`${prefix}${scopeNote}没有可容纳 ${estimate.duration} 分钟的连续空档（已避开固定安排、事件与 10 分钟休息${dep.minDate||cap?'，并满足依赖先后':''}），原任务保留`;
    newBlocked.set(task.id,{code:!sawEnabled?'no-time':!sawRemaining?'no-capacity':'no-slot',reason});continue;
   }
   const {date,index,slot}=chosen,day=daysBase[index].work;
   const fixed=estimate.pinnable;
   const after={...task,due:date};
   if(fixed){after.start=toClock(slot.start);after.end=toClock(slot.end);}
   // Explicit remainingMinutes stays untouched. Preserve total minutes and
   // actual/session history; only materialise remaining effort when needed and
   // always keep remainingMinutes <= minutes - actual for focus-session undo.
   if(!Number.isInteger(task.remainingMinutes)&&(estimate.duration!==estimate.originalRemaining||estimate.preserved.actual>0||estimate.preserved.sessionCount>0))after.remainingMinutes=estimate.duration;
   const invalid=validateTaskFields(after);
   if(invalid){newBlocked.set(task.id,{code:'invalid-after',reason:`任务字段无法通过现有校验，未自动安排：${invalid}`});continue;}
   day.busy.push([slot.start,slot.end]);day.remaining-=estimate.duration;day.reserved+=estimate.duration;
   const assignment={taskId:task.id,title:task.title||'',subject:task.subject||'',start:toClock(slot.start),end:toClock(slot.end),minutes:estimate.duration,fixed};
   day.assignments.push(assignment);
   const blocks=fixed?[{id:`rolling-${task.id}`,date,start:toClock(slot.start),end:toClock(slot.end)}]:[];
   const placedItem={task,estimate,date,slot,fixed,after,blocks};
   placed.set(task.id,placedItem);placedInOrder.push(placedItem);
  }
  if(newBlocked.size){for(const [id,info] of newBlocked)blocked.set(id,info);continue;}
  final={baseDays:daysBase.map(day=>day.base),workDays:daysBase.map(day=>day.work),placed:placedInOrder};
  break;
 }
 if(!final)throw new Error('滚动计划无法稳定生成，请检查任务数据');

 const changes=final.placed.map(({task,estimate,date,slot,fixed,after})=>{
  const chapter=chapterByTask.get(task.id)||null;
  const moved=task.due!==date;
  const parts=[estimate.note];
  parts.push(moved?`原安排 ${task.due} 顺延到 ${date}`:`安排在 ${date}`);
  parts.push(fixed?`固定时段 ${toClock(slot.start)}–${toClock(slot.end)}（${estimate.duration} 分钟）`:`建议空档 ${toClock(slot.start)}–${toClock(slot.end)}（${estimate.duration} 分钟）；该任务已开始或有记录，不改 start/end 与预计总时长，只登记日期/剩余量`);
  if(chapter)parts.push(`关联学习档案「${chapter.book}」章节：${chapter.chapter}`);
  return {taskId:task.id,title:task.title||'',subject:task.subject||'',before:clone(task),after:clone(after),reason:parts.join('；'),remainingMinutes:estimate.duration,from:task.due,due:date,slot:{date,start:toClock(slot.start),end:toClock(slot.end),minutes:estimate.duration},fixed,changed:!sameRecord(task,after),estimate:{source:estimate.source,samples:estimate.samples,factor:estimate.factor,applied:estimate.applied,calibrationApplied:estimate.calibrationApplied,fallback:estimate.samples<3,rawRemaining:estimate.rawRemaining,originalRemaining:estimate.originalRemaining},preserved:estimate.preserved};
 });

 const skipped=[...skippedEntries,...[...blocked].map(([id,info])=>({task:taskById.get(id)||{id,title:'任务已移除',subject:''},...info}))].map(({task,...info})=>({taskId:task.id,title:task.title||'',subject:task.subject||'',due:task.due||'',...info}));
 const scheduledMinutes=changes.reduce((sum,change)=>sum+change.remainingMinutes,0);
 const counts={active:activeTasks.length,inScope:inScopeActive.length,movable:moversAll.length,scheduled:changes.length,changed:changes.filter(change=>change.changed).length,skipped:skipped.length,fixed:skipped.filter(item=>item.code==='fixed').length,locked:skipped.filter(item=>item.code==='locked').length,pinned:changes.filter(change=>change.fixed).length,recorded:changes.filter(change=>change.preserved.actual>0||change.preserved.sessionCount>0).length,scheduledMinutes};
 const summary=`复盘 ${past.start} 至 ${past.end}：实际专注 ${past.actual} 分钟，完成到期任务 ${past.done}/${past.due} 项；未来 ${days} 天（${startDate} 至 ${endDate}）在课表、事件、缓冲与固定安排之外为 ${changes.length} 项任务安排 ${scheduledMinutes} 分钟，跳过 ${skipped.length} 项；样本不足 ${calibration.filter(item=>!item.enough).length} 个科目/类型均沿用原预计时长。全部内容仅为建议，确认前不会写入。`;
 const plan={
  kind:ROLLING_PLAN_KIND,version:ROLLING_PLAN_VERSION,generatedAt:clock.toISOString(),asOf:today,
  range:{startDate,endDate,days},
  summary,
  review:{past,forecast,recentStudy:recent,learningProfile:profileForPlanning,chapterProgress,preferences:{planningBufferPercent:bufferPercent,studyPreference:preferenceValue(settings,'studyPreference')},calibration,counts},
  days:final.baseDays.map((base,index)=>{
   const workDay=final.workDays[index];
   const free=freeSlots(workDay,{minMinutes:5});
   const fixedBusy=[...base.busy,...base.eventBlocks].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
   return {date:base.date,weekday:weekdayOf(base.date),weekdayLabel:WEEKDAYS[weekdayOf(base.date)],enabled:base.enabled,
    windows:base.windows.map(([start,end])=>({start:toClock(start),end:toClock(end)})),
    events:eventList(events,base.date),fixedBusy:fixedBusy.map(([start,end])=>({start:toClock(start),end:toClock(end)})),
    existingLoad:base.load,reserved:workDay.reserved,plannedLoad:base.load+workDay.reserved,budget:base.budget,remaining:Math.max(0,base.budget-base.load-workDay.reserved),
    freeMinutes:free.reduce((sum,[start,end])=>sum+end-start,0),freeWindows:free.map(([start,end])=>({start:toClock(start),end:toClock(end)})),
    minStart:toClock(base.min),bufferPercent,assignments:workDay.assignments.map(item=>({...item}))};
  }),
  changes,skipped,assumptions:[
   '本计划只读取传入状态：不调用模型或网络，不写入任务、设置或专注记录；全部安排仅在用户确认后由 applyRollingPlan（或接入后的确认流程）生效。',
   `空档由现有课表学习时段、busy 固定占用、任务固定时段、10 分钟休息与计划缓冲(${bufferPercent}%)共同计算；已开始或有 actual/专注记录的任务不改 minutes、actual、sessions 和既有固定时段，只把剩余量安排到未来日期，具体空档放在 slot（不写入 start/end）。`,
   '无记录且剩余量等于原预计时长的任务，确认后会把日期、start 与 end 一起固定到空档；剩余量少于原预计时长（已学、已登记或校准）或已开始的任务，after 只改 due 与 remainingMinutes，避免触发“固定时间段与预计时长必须一致”的校验冲突及专注撤销失真。',
   '同科样本按“已完成且 actual>0 的任务数”统计，少于 3 项时明确沿用原预计时长、不做校准；样本充足但估计偏慢时不自动上调预计总时长或 remainingMinutes（否则删除专注记录会丢失剩余量），仅在原因中提示。',
   '只安排开始日期起未来 days 天内到期的未完成任务；逾期任务从开始日期起顺延，未来到期任务不提前到原到期日之前。固定 start/end、分段安排、locked、正在专注、暂停/跳过的任务不自动调整，仍按原安排占用容量。',
   '事件按设定时刻起 5 分钟视为占用，并与其他占用保持 10 分钟休息；事件不改变课表百分比预算，只缩减实际可选空档。',
   '考试日期仅在 settings.examToolsEnabled===true 时作为上限；关闭时保存的 examDate 被忽略。通用/工作/生活/未设置科目的任务不套用学科校准，也不假设特定考试科目。',
   ...(typeof preferenceValue(settings,'studyPreference')==='string'&&preferenceValue(settings,'studyPreference').trim()?[`已读取学习偏好备注（仅作说明，不覆盖硬性课表、固定安排和容量）：“${preferenceValue(settings,'studyPreference').trim()}”`]:[]),
  ],
  sampleNotes,
 };
 return clone(plan);
}

export function applyRollingPlan(state,plan,{now=new Date()}={}){
 if(!state||typeof state!=='object'||!Array.isArray(state.tasks))throw new Error('学习状态无效');
 if(!plan||plan.kind!==ROLLING_PLAN_KIND||plan.version!==ROLLING_PLAN_VERSION||!plan.range||!Array.isArray(plan.changes)||!Number.isInteger(plan.range.days))throw new Error('滚动计划无效，未修改任何任务');
 const fresh=buildRollingPlan(state,{startDate:plan.range.startDate,days:plan.range.days,now});
 if(!sameRecord(fresh.changes,plan.changes))throw new Error('任务、学习记录或可用时间已经变化，请重新生成滚动计划');
 const replacements=new Map(fresh.changes.filter(change=>change.changed).map(change=>[change.taskId,change.after]));
 return {...state,tasks:state.tasks.map(task=>replacements.has(task.id)?clone(replacements.get(task.id)):task)};
}

export function undoRollingPlan(state,plan){
 if(!state||typeof state!=='object'||!Array.isArray(state.tasks))throw new Error('学习状态无效');
 if(!plan||plan.kind!==ROLLING_PLAN_KIND||plan.version!==ROLLING_PLAN_VERSION||!Array.isArray(plan.changes))throw new Error('滚动计划无效，未修改任何任务');
 const currentById=new Map(state.tasks.map(task=>[task.id,task]));
 const focusId=state.focusDraft?.taskId!==undefined&&state.focusDraft?.status&&state.focusDraft.status!=='idle'?state.focusDraft.taskId:null;
 const replacements=new Map();let restored=0,kept=0;
 for(const change of plan.changes){
  if(change.changed===false||sameRecord(change.before,change.after))continue;
  const current=currentById.get(change.taskId);
  const sessions=sessionSummary(array(state.sessions),change.taskId);
  const preserved=change.preserved||change.sessionBaseline;
  const sameSessions=preserved&&sessions.count===preserved.sessionCount&&sessions.minutes===preserved.sessionMinutes;
  if(!current||!sameRecord(current,change.after)||current.locked||focusId===change.taskId||!sameSessions){kept++;continue;}
  if(validateTaskFields(change.before)){kept++;continue;}
  replacements.set(change.taskId,clone(change.before));restored++;
 }
 return {tasks:state.tasks.map(task=>replacements.has(task.id)?clone(replacements.get(task.id)):task),restored,kept};
}
