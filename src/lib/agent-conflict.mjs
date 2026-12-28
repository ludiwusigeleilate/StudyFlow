// Deterministic conflict explanation and alternative-slot search for explicit
// user-requested times. Pure: no database, UI, model or clock side effects.
// The requested date is never changed unless options.allowNextDay === true.
// Alternatives keep the same 10-minute rest buffer as findFreeSlot/freeSlots;
// the explicitly requested window itself only has to avoid real occupancy.
import {taskBlocks,isTaskActive} from './task-schedule.mjs';
import {dayCapacity,freeSlots,timetableOccursOn} from './schedule-capacity.mjs';
import {dependencyError} from './task-constraints.mjs';
import {localDay,shiftDay,toMinute,toClock} from './planner.mjs';
import {canonicalDate,cleanTimetable} from './growth-contract.mjs';

export const CONFLICT_KINDS=Object.freeze(['task','class','event','capacity']);
const WEEKDAYS=['周日','周一','周二','周三','周四','周五','周六'];
const isObject=value=>!!value&&typeof value==='object'&&!Array.isArray(value);

function normalizeOptions(options){
  if(options===undefined||options===null)options={};
  if(!isObject(options))throw new Error('options 无效');
  const now=options.now===undefined?new Date():new Date(options.now);
  if(!Number.isFinite(now.getTime()))throw new Error('options.now 无效');
  const breakMinutes=options.breakMinutes===undefined?10:options.breakMinutes;
  if(typeof breakMinutes!=='number'||!Number.isFinite(breakMinutes)||breakMinutes<0||breakMinutes>120)throw new Error('休息间隔需为 0–120 分钟');
  const lookahead=options.lookahead===undefined?7:options.lookahead;
  if(!Number.isInteger(lookahead)||lookahead<0||lookahead>30)throw new Error('lookahead 需为 0–30 的整数');
  const perDay=options.perDay===undefined?3:options.perDay;
  if(!Number.isInteger(perDay)||perDay<1||perDay>10)throw new Error('perDay 需为 1–10 的整数');
  const maxCandidates=options.maxCandidates===undefined?8:options.maxCandidates;
  if(!Number.isInteger(maxCandidates)||maxCandidates<1||maxCandidates>30)throw new Error('maxCandidates 需为 1–30 的整数');
  if(options.excludeTaskIds!==undefined&&!Array.isArray(options.excludeTaskIds))throw new Error('excludeTaskIds 需为数组');
  if(options.occupied!==undefined&&!Array.isArray(options.occupied))throw new Error('options.occupied 需为数组');
  if(options.blockId!==undefined&&(typeof options.blockId!=='string'||!options.blockId))throw new Error('blockId 无效');
  return {now,breakMinutes,lookahead,perDay,maxCandidates,allowNextDay:options.allowNextDay===true,excludeTaskIds:options.excludeTaskIds||[],checkDependencies:options.checkDependencies!==false,blockId:options.blockId,occupied:options.occupied||[]};
}

function flexibleMinutes(value){
  if(typeof value==='number')return Number.isInteger(value)&&value>=0&&value<=1439?value:null;
  return toMinute(value);
}

function normalizeOccupied(list,fallbackDate){
  return (list||[]).map((entry,index)=>{
    if(!isObject(entry))throw new Error('options.occupied 时段无效');
    const date=entry.date===undefined?fallbackDate:entry.date;
    if(!canonicalDate(date))throw new Error('options.occupied 时段无效');
    const startMinutes=flexibleMinutes(entry.start),endMinutes=flexibleMinutes(entry.end);
    if(startMinutes===null||endMinutes===null||endMinutes<=startMinutes)throw new Error('options.occupied 时段无效');
    return {date,startMinutes,endMinutes,title:typeof entry.title==='string'&&entry.title.trim()?entry.title.trim():'同批已选时段',sourceId:entry.id??entry.taskId??`occupied-${index+1}`,taskId:entry.taskId??entry.id??null};
  });
}

function occupiedTasks(occupied){
  return occupied.map((item,index)=>({
    id:`__occupied_${index}`,title:item.title,due:item.date,start:toClock(item.startMinutes),end:toClock(item.endMinutes),minutes:item.endMinutes-item.startMinutes,actual:0,done:false,status:'pending',
    scheduleBlocks:[{id:`__occupied_block_${index}`,date:item.date,start:toClock(item.startMinutes),end:toClock(item.endMinutes)}],_occupied:true,_sourceId:item.sourceId,_sourceTaskId:item.taskId,
  }));
}

function hasProgress(state,task){
  const id=task.id;
  return Number(task.actual)>0||(id!==undefined&&(state.sessions||[]).some(session=>session.taskId===id))||(task.checklist||[]).some(step=>step?.done)||
    (!!state.focusDraft&&id!==undefined&&state.focusDraft.taskId===id&&state.focusDraft.status!=='idle');
}

function taskStateBlocker(state,task){
  if(task.done===true||!isTaskActive(task))return {code:'task-inactive',reason:'任务已完成、已暂停或已跳过，不能直接改期'};
  if(task.locked===true)return {code:'task-locked',reason:'任务已锁定，请先解锁后再改期'};
  if(hasProgress(state,task))return {code:'task-in-progress',reason:'任务已开始或有学习记录（进行中），请保留原记录并单独安排剩余学习'};
  return null;
}

function effectiveDeadline(state,task){
  const limits=[];
  if(canonicalDate(task.deadline))limits.push({date:task.deadline,label:'任务截止日期'});
  const goal=(state.goals||[]).find(item=>item&&item.id===task.goalId);
  if(goal&&canonicalDate(goal.deadline))limits.push({date:goal.deadline,label:'目标截止日期'});
  if(state.settings?.examToolsEnabled&&canonicalDate(state.examDate))limits.push({date:state.examDate,label:'考试日期'});
  limits.sort((a,b)=>a.date.localeCompare(b.date));
  return limits[0]||null;
}

function timetableDefinitions(state){
  return state.settings?.studyTimetable?cleanTimetable(state.settings.studyTimetable).windows:[];
}

function eventsOn(state,date){
  const raw=Array.isArray(state.events)?state.events:Array.isArray(state.calendarEvents)?state.calendarEvents:[];
  const list=[];
  for(const event of raw){
    if(!isObject(event)||event.date!==date)continue;
    const minutes=toMinute(event.time);
    if(minutes===null)continue;
    list.push({event,minutes});
  }
  return list;
}

function buildClassSource(window,date){
  const weekday=new Date(`${date}T12:00:00Z`).getUTCDay();
  const dayName=WEEKDAYS[weekday];
  const pattern=window.weekPattern==='odd'?`单周${dayName}`:window.weekPattern==='even'?`双周${dayName}`:`每周${dayName.slice(1)}`;
  const term=window.weekPattern&&window.termStart&&window.termEnd?`，学期 ${window.termStart} 至 ${window.termEnd}`:'';
  return {kind:'class',code:'class',id:window.id,title:window.label,date,start:window.start,end:window.end,reason:`与课表固定占用「${window.label}」冲突（${pattern} ${window.start}–${window.end}${term}）`,weekPattern:window.weekPattern||'weekly',weekdays:[...window.weekdays],...(window.weekPattern?{termStart:window.termStart,termEnd:window.termEnd}:{})};
}

function taskSource(state,task,other,block,{selected,self}){
  const title=selected?(other.title||'同批已选时段'):(self?(task.title||'本任务'):(other.title||`任务${other.id??''}`));
  const locked=!selected&&!self&&other.locked===true;
  const inProgress=!selected&&!self&&!locked&&other.done!==true&&hasProgress(state,other);
  const done=!selected&&!self&&other.done===true;
  let code='task-overlap',reason;
  if(self){code='self-overlap';reason='与本任务的其他分段时段重叠';}
  else if(selected){code='occupied-overlap';reason=`与同批已选时段「${title}」重叠`;}
  else if(locked)reason=`与已锁定任务「${title}」时段重叠，需保留原安排`;
  else if(inProgress)reason=`与进行中任务「${title}」时段重叠，需保留原记录`;
  else if(done)reason=`与已完成任务「${title}」的时段重叠`;
  else reason=`与已有任务「${title}」时段重叠`;
  return {kind:'task',code,id:selected?(other._sourceId??'occupied'):(other.id??null),title,date:block.date,start:block.start,end:block.end,reason,
    ...(other.scheduleBlocks?.length&&!selected?{blockId:block.id}:{}),
    ...(locked?{locked:true}:{}),...(inProgress?{inProgress:true}:{}),...(done?{done:true}:{}),...(self?{self:true}:{}),
    ...(selected?{selected:true,...(other._sourceTaskId!==null&&other._sourceTaskId!==undefined?{taskId:other._sourceTaskId}:{})}:{})};
}

function parseRequested(task,raw,options){
  if(!isObject(raw))throw new Error('请提供要检查的日期与时段');
  const date=raw.date;
  if(!canonicalDate(date))throw new Error('请提供有效日期（YYYY-MM-DD）');
  const start=toMinute(raw.start);
  if(start===null)throw new Error('请提供有效的开始时间（HH:MM）');
  let end=null,duration=null;
  if(raw.end!==undefined&&raw.end!==null&&raw.end!==''){
    end=toMinute(raw.end);
    if(end===null)throw new Error('请提供有效的结束时间（HH:MM）');
    if(end<=start)throw new Error('结束时间必须晚于开始时间');
    duration=end-start;
    if(raw.minutes!==undefined&&raw.minutes!==null&&(!Number.isInteger(raw.minutes)||raw.minutes!==duration))throw new Error('结束时间与分钟数需一致');
  }else if(raw.minutes!==undefined&&raw.minutes!==null){
    if(!Number.isInteger(raw.minutes)||raw.minutes<5||raw.minutes>600)throw new Error('时长需为 5–600 分钟的整数');
    duration=raw.minutes;end=start+duration;
  }
  const blocks=taskBlocks(task);
  const realBlocks=Array.isArray(task.scheduleBlocks)&&task.scheduleBlocks.length>0;
  let targetBlock=null,ambiguous=false;
  if(options.blockId!==undefined){
    targetBlock=blocks.find(block=>block.id===options.blockId)||null;
    if(!targetBlock)throw new Error('指定的任务分段不存在');
  }else if(blocks.length===1)targetBlock=blocks[0];
  else if(blocks.length>1){
    const onDate=blocks.filter(block=>block.date===date);
    if(onDate.length===1)targetBlock=onDate[0];
    else if(onDate.length>1&&end!==null){
      const exact=onDate.filter(block=>block.start===toClock(start)&&block.end===toClock(end));
      if(exact.length===1)targetBlock=exact[0];else ambiguous=true;
    }else ambiguous=true;
  }
  if(duration===null){
    let fallback=null;
    if(targetBlock){const a=toMinute(targetBlock.start),b=toMinute(targetBlock.end);if(a!==null&&b!==null&&b>a)fallback=b-a;}
    if(fallback===null&&Number.isInteger(task.minutes)&&task.minutes>=5&&task.minutes<=600)fallback=task.minutes;
    if(fallback===null)throw new Error('无法确定任务时长，请提供结束时间或分钟数');
    duration=fallback;end=start+duration;
  }
  if(end<=start||duration<5||duration>600)throw new Error('时段时长需为 5–600 分钟');
  if(end>=1440)throw new Error('时段不能跨日，结束时间需在 23:59 之前');
  return {date,start:toClock(start),end:toClock(end),minutes:duration,startMinutes:start,endMinutes:end,blocks,realBlocks,targetBlock,ambiguous};
}

function buildWorkingState(state,task,blocks,targetBlock,excludeIds,occupied){
  const tasks=state.tasks.filter(item=>!excludeIds.has(item.id));
  if(targetBlock&&blocks.length>1){
    const remaining=blocks.filter(block=>block.id!==targetBlock.id).map(block=>({...block}));
    if(remaining.length)tasks.push({...task,scheduleBlocks:remaining,_selfBlocks:true});
  }
  tasks.push(...occupiedTasks(occupied));
  return {...state,tasks,sessions:Array.isArray(state.sessions)?state.sessions:[],goals:Array.isArray(state.goals)?state.goals:[],settings:state.settings||{}};
}

function prepare(state,task,requested,options){
  if(!isObject(state)||!Array.isArray(state.tasks))throw new Error('缺少有效的状态数据');
  if(!isObject(task))throw new Error('缺少任务信息');
  const parsed=parseRequested(task,requested,options);
  const now=options.now,today=localDay(now);
  const excludeIds=new Set();
  if(task.id!==undefined&&task.id!==null)excludeIds.add(task.id);
  for(const id of options.excludeTaskIds)if(id!==undefined&&id!==null)excludeIds.add(id);
  const occupied=normalizeOccupied(options.occupied,parsed.date);
  const working=buildWorkingState(state,task,parsed.blocks,parsed.targetBlock,excludeIds,occupied);
  return {state,task,options,now,today,requested:{date:parsed.date,start:parsed.start,end:parsed.end,minutes:parsed.minutes},startMinutes:parsed.startMinutes,endMinutes:parsed.endMinutes,duration:parsed.minutes,blocks:parsed.blocks,targetBlock:parsed.targetBlock,blockId:parsed.realBlocks&&parsed.targetBlock?parsed.targetBlock.id:undefined,unsupported:parsed.ambiguous,excludeIds,occupied,working,deadline:effectiveDeadline(state,task),taskState:taskStateBlocker(state,task),breakMinutes:options.breakMinutes};
}

function movedBlocks(blocks,targetBlock,date,start,end){
  if(!blocks.length)return [{id:'__requested',date,start,end}];
  return blocks.map(block=>targetBlock&&block.id===targetBlock.id?{...block,date,start,end}:block);
}

function otherBlockMinutes(blocks,targetBlock){
  return blocks.filter(block=>block.id!==targetBlock.id).reduce((sum,block)=>{const a=toMinute(block.start),b=toMinute(block.end);return sum+(a!==null&&b!==null&&b>a?b-a:0);},0);
}

const blockFirst=blocks=>blocks.map(block=>`${block.date}T${block.start}`).sort()[0];
const blockLast=blocks=>blocks.map(block=>`${block.date}T${block.end}`).sort().at(-1);
const showDateTime=value=>`${value.slice(0,10)} ${value.slice(11)}`;

function dependencyProblems(state,task,blocks,excludeIds){
  const problems=[];
  if(dependencyError(task,[...state.tasks.filter(item=>item.id!==task.id),task]))return [{reason:'任务依赖存在循环或引用了不存在的任务'}];
  const first=blockFirst(blocks),last=blockLast(blocks);
  for(const id of task.dependsOn||[]){
    if(excludeIds.has(id))continue;
    const before=state.tasks.find(item=>item.id===id);
    if(!before){problems.push({relatedTaskId:id,reason:`前置任务不存在（ID ${id}）`});continue;}
    if(before.done)continue;
    const previous=taskBlocks(before);
    if(isTaskActive(before)&&previous.length&&first&&blockLast(previous)<=first)continue;
    if(previous.length&&first){
      problems.push({relatedTaskId:before.id,relatedTitle:before.title,reason:`需在「${before.title}」结束（${showDateTime(blockLast(previous))}）之后开始`});
    }else{
      problems.push({relatedTaskId:before.id,relatedTitle:before.title,reason:`需先完成或排好前置任务「${before.title}」`});
    }
  }
  if(!task.done){
    for(const other of state.tasks){
      if(other.id===task.id||other.done||!isTaskActive(other)||excludeIds.has(other.id)||!(other.dependsOn||[]).includes(task.id))continue;
      const otherBlocks=taskBlocks(other),otherFirst=blockFirst(otherBlocks);
      if(isTaskActive(task)&&otherFirst&&last&&last<=otherFirst)continue;
      if(otherBlocks.length&&otherFirst){
        problems.push({relatedTaskId:other.id,relatedTitle:other.title,reason:`需在后续任务「${other.title}」开始（${showDateTime(otherFirst)}）前完成`});
      }else{
        problems.push({relatedTaskId:other.id,relatedTitle:other.title,reason:`后续任务「${other.title}」依赖本任务且尚未排定时段，请同时调整它`});
      }
    }
  }
  return problems;
}

function explainFromPrep(prep){
  const {state,task,requested,startMinutes,endMinutes,duration,blocks,targetBlock,unsupported,working,today,now,deadline,taskState,options,excludeIds,blockId}=prep;
  const date=requested.date,sources=[];
  if(taskState)sources.push({kind:'capacity',code:taskState.code,id:`task-state:${task.id??'new'}`,title:task.title||'未命名任务',date,start:requested.start,end:requested.end,reason:taskState.reason});
  if(unsupported)sources.push({kind:'capacity',code:'unsupported-multi-block',id:'unsupported-multi-block',title:task.title||'多段任务',date,start:requested.start,end:requested.end,reason:'该任务有多个分段，无法判断要调整哪一段，请用 blockId 指定目标分段'});
  if(date<today)sources.push({kind:'capacity',code:'past',id:'capacity:past',title:'日期已过',date,start:requested.start,end:requested.end,reason:`请求日期 ${date} 已过，不能安排到过去`});
  else if(deadline&&date>deadline.date)sources.push({kind:'capacity',code:'deadline',id:`deadline:${deadline.date}`,title:deadline.label,date,start:requested.start,end:requested.end,reason:`请求日期 ${date} 超过${deadline.label} ${deadline.date}`,limitDate:deadline.date,limitLabel:deadline.label});
  for(const window of timetableDefinitions(state)){
    if(window.kind!=='busy'||!timetableOccursOn(window,date))continue;
    const a=toMinute(window.start),b=toMinute(window.end);
    if(a===null||b===null||!(a<endMinutes&&startMinutes<b))continue;
    sources.push(buildClassSource(window,date));
  }
  for(const {event,minutes} of eventsOn(state,date)){
    if(event.done===true||minutes<startMinutes||minutes>=endMinutes)continue;
    const title=typeof event.title==='string'&&event.title?event.title:'提醒事件';
    sources.push({kind:'event',code:'event',id:event.id??`event-${date}-${minutes}`,title,date,start:event.time,end:event.time,time:event.time,reason:`与未完成提醒事件「${title}」冲突（${event.time}）`,...(Number.isFinite(Number(event.minutesBefore))?{minutesBefore:Number(event.minutesBefore)}:{})});
  }
  for(const other of working.tasks){
    const selected=other._occupied===true,self=other._selfBlocks===true;
    for(const block of taskBlocks(other)){
      if(block.date!==date)continue;
      const a=toMinute(block.start),b=toMinute(block.end);
      if(a===null||b===null||!(a<endMinutes&&startMinutes<b))continue;
      sources.push(taskSource(state,task,other,block,{selected,self}));
      break;
    }
  }
  const day=dayCapacity(working,date,{},now);
  let insideWindow=true;
  if(date>=today){
    if(!day.windows.length){
      insideWindow=false;
      sources.push({kind:'capacity',code:'no-study-window',id:'capacity:no-study-window',title:'可用学习时间',date,start:requested.start,end:requested.end,reason:`${date} 没有可用的学习时段（常用时间表未安排）`});
    }else{
      insideWindow=day.windows.some(([a,b])=>a<=startMinutes&&endMinutes<=b);
      if(!insideWindow)sources.push({kind:'capacity',code:'outside-window',id:'capacity:outside-window',title:'可用学习时间',date,start:requested.start,end:requested.end,reason:`时段 ${requested.start}–${requested.end} 不在当天可用学习时间内（可用：${day.windows.map(([a,b])=>`${toClock(a)}–${toClock(b)}`).join('、')}）`});
    }
  }
  const elapsed=date===today&&startMinutes<day.min;
  if(elapsed)sources.push({kind:'capacity',code:'time-passed',id:'capacity:time-passed',title:'已过去的时间',date,start:requested.start,end:requested.end,reason:day.min>=1440?'今天已没有剩余时间':`今天 ${toClock(day.min)} 之前的时间已过，无法安排`});
  const gapSlots=day.enabled&&!unsupported?freeSlots(day,{breakMinutes:options.breakMinutes,minMinutes:duration}):[];
  // A day fully covered by classes has budget 0 and is already explained by the
  // class sources; otherwise compare the moved task's total load against the day.
  if(date>=today&&insideWindow&&!elapsed&&day.budget>0&&day.load+duration>day.budget){
    const buffer=Math.max(0,Math.min(40,Number(state.settings?.planningBufferPercent)||0));
    sources.push({kind:'capacity',code:'capacity-budget',id:'capacity:budget',title:'学习容量',date,start:requested.start,end:requested.end,reason:`当天学习容量不足：已安排 ${day.load} 分钟，每日可用上限 ${day.budget} 分钟（含 ${buffer}% 预留缓冲），本次还需 ${duration} 分钟（剩余 ${day.remaining} 分钟）`});
  }
  if(!unsupported&&options.checkDependencies){
    for(const problem of dependencyProblems(state,task,movedBlocks(blocks,targetBlock,date,requested.start,requested.end),excludeIds)){
      sources.push({kind:'capacity',code:'dependency',id:`dependency:${problem.relatedTaskId??'cycle'}`,title:problem.relatedTitle||'前置/后续任务',date,start:requested.start,end:requested.end,reason:problem.reason,...(problem.relatedTaskId!==undefined?{relatedTaskId:problem.relatedTaskId}:{}),...(problem.relatedTitle!==undefined?{relatedTitle:problem.relatedTitle}:{})});
    }
  }
  if(!unsupported&&blocks.length>1&&targetBlock){
    const otherMinutes=otherBlockMinutes(blocks,targetBlock);
    if(otherMinutes+duration>600)sources.push({kind:'capacity',code:'block-limit',id:'capacity:block-limit',title:'分段总时长',date,start:requested.start,end:requested.end,reason:`分段总时长将超过 600 分钟上限（其他分段 ${otherMinutes} 分钟，本次 ${duration} 分钟）`});
  }
  const conflict=sources.length>0;
  return {
    conflict,code:sources[0]?.code||'',reason:conflict?[...new Set(sources.map(item=>item.reason))].join('；'):'',
    requested,taskId:task.id??null,...(blockId?{blockId}:{}),sources,
    gaps:gapSlots.map(([a,b])=>({start:toClock(a),end:toClock(b)})),
    blocked:!!(taskState||unsupported),movable:!(taskState||unsupported),unsupported:!!unsupported,
    deadline:deadline?{date:deadline.date,label:deadline.label}:null,
  };
}

// Split at unfinished one-time reminders without treating them as full appointments.
export function assistantFreeSlots(state,day){
  const slots=freeSlots(day);
  const times=eventsOn(state,day.date).filter(({event})=>!event.done).map(item=>item.minutes).sort((a,b)=>a-b);
  if(!times.length)return slots;
  const available=[];
  for(let [start,end] of slots){
    for(const time of times){
      if(time<start||time>=end)continue;
      if(time-start>=5)available.push([start,time]);
      start=Math.ceil((time+1)/5)*5;
    }
    if(end-start>=5)available.push([start,end]);
  }
  return available;
}

function nextEventFreeStart(a,b,duration,eventTimes,from){
  let start=Math.ceil(Math.max(a,from)/5)*5;
  while(start+duration<=b){
    if(!eventTimes.some(time=>start<=time&&time<start+duration))return start;
    const blocking=eventTimes.filter(time=>start<=time&&time<start+duration).sort((x,y)=>x-y)[0];
    const next=Math.ceil((blocking+1)/5)*5;
    start=next>start?next:start+5;
  }
  return null;
}

function prevEventFreeStart(a,b,duration,eventTimes,limit){
  let start=Math.floor(Math.min(b-duration,limit)/5)*5;
  while(start>=a){
    if(!eventTimes.some(time=>start<=time&&time<start+duration))return start;
    const blocking=eventTimes.filter(time=>start<=time&&time<start+duration).sort((x,y)=>x-y)[0];
    const next=Math.floor((blocking-duration)/5)*5;
    start=next<start?next:start-5;
  }
  return null;
}

function candidateStartsForDate(prep,date,{anchor,mode}){
  const {state,working,now,duration,breakMinutes,deadline,today}=prep;
  const day=dayCapacity(working,date,{},now);
  const eventTimes=eventsOn(state,date).filter(item=>item.event.done!==true).map(item=>item.minutes).sort((a,b)=>a-b);
  const rawIntervals=day.enabled?freeSlots(day,{breakMinutes,minMinutes:1}):[];
  const gapIntervals=day.enabled?freeSlots(day,{breakMinutes,minMinutes:duration}):[];
  const maxFreeMinutes=rawIntervals.reduce((max,[a,b])=>Math.max(max,b-a),0);
  const totalFree=rawIntervals.reduce((sum,[a,b])=>sum+b-a,0);
  const physicalStarts=[];
  for(const [a,b] of gapIntervals){
    const forward=nextEventFreeStart(a,b,duration,eventTimes,Math.max(a,anchor));
    if(forward!==null)physicalStarts.push(forward);
    if(mode!=='earliest'&&anchor-duration>=a){
      const backward=prevEventFreeStart(a,b,duration,eventTimes,Math.min(b-duration,anchor-duration));
      if(backward!==null&&backward!==forward)physicalStarts.push(backward);
    }
  }
  const unique=[...new Set(physicalStarts)];
  unique.sort((x,y)=>mode==='earliest'?x-y:(Math.abs(x-anchor)-Math.abs(y-anchor)||y-x));
  let code='',reason='';
  if(date<today){code='past';reason=`${date} 已过，不能安排`;}
  else if(deadline&&date>deadline.date){code='deadline';reason=`${date} 超过${deadline.label} ${deadline.date}`;}
  else if(!day.windows.length){code='no-study-window';reason=`${date} 没有可用的学习时段`;}
  else if(date===today&&day.min>=1440){code='time-passed';reason=`${date} 今天已没有剩余时间`;}
  else if(day.budget>0&&day.remaining<duration){code='capacity';reason=`${date} 剩余学习容量 ${day.remaining} 分钟，不足 ${duration} 分钟`;}
  else if(!gapIntervals.length){
    if(!rawIntervals.length||totalFree===0){
      code='day-full';
      const classes=timetableDefinitions(state).filter(window=>window.kind==='busy'&&timetableOccursOn(window,date));
      const classBusy=classes.map(window=>[toMinute(window.start),toMinute(window.end)]).filter(([a,b])=>a!==null&&b!==null&&b>a);
      const classOnly=freeSlots({...day,busy:classBusy},{breakMinutes:0,minMinutes:1}).reduce((sum,[a,b])=>sum+b-a,0);
      const classLimited=classes.length>0&&classOnly<duration;
      const taskBusy=day.busy.length>classes.length;
      const cause=classLimited?(taskBusy?'课表固定占用和已有任务':'课表固定占用'):'已有任务或已选时段';
      reason=`${date} 的可用时段已被${cause}占满，没有连续 ${duration} 分钟的空档`;
    }else{
      code='window-too-short';
      reason=`${date} 最长连续空档仅 ${maxFreeMinutes} 分钟，不足 ${duration} 分钟`;
    }
  }else if(!unique.length){
    code='event';reason=`${date} 的空档都与未完成提醒事件冲突，无法放入连续 ${duration} 分钟`;
  }else if(day.remaining<duration){
    code='capacity';reason=`${date} 剩余学习容量 ${day.remaining} 分钟，不足 ${duration} 分钟`;
  }
  return {starts:day.enabled&&day.remaining>=duration?unique:[],diag:{date,code,reason,freeWindows:rawIntervals.map(([a,b])=>({start:toClock(a),end:toClock(b)})),maxFreeMinutes,remaining:day.remaining,load:day.load,budget:day.budget,enabled:day.enabled}};
}

function candidateEntry(prep,date,startMin,tier){
  const {requested,duration,blockId,startMinutes:requestedStart}=prep;
  const endMin=startMin+duration;
  const days=Math.round((Date.parse(`${date}T00:00:00Z`)-Date.parse(`${requested.date}T00:00:00Z`))/86400000);
  const offsetMinutes=days*1440+startMin-requestedStart;
  const start=toClock(startMin),end=toClock(endMin);
  const reason=tier==='same-day'
    ?(offsetMinutes===0?`同日 ${start}–${end} 可用（即请求时段）`:`同日 ${start}–${end} 可用（较请求${offsetMinutes>0?'晚':'早'} ${Math.abs(offsetMinutes)} 分钟）`)
    :`下一可用日 ${date} ${start}–${end} 可用`;
  return {date,start,end,minutes:duration,tier,offsetMinutes,reason,...(blockId?{blockId}:{})};
}

export function explainScheduleConflict(state,task,requested,options={}){
  return explainFromPrep(prepare(state,task,requested,normalizeOptions(options)));
}

export function suggestConflictAlternatives(state,task,requested,options={}){
  const opts=normalizeOptions(options);
  const prep=prepare(state,task,requested,opts);
  const base=explainFromPrep(prep);
  const {allowNextDay,lookahead}=opts;
  if(base.blocked){
    const explanation=base.reason||'任务当前状态不允许改期';
    const code=base.code||(base.unsupported?'unsupported-multi-block':base.blocked?'task-locked':'blocked');
    return {...base,allowNextDay,lookahead,searchedDates:[],candidates:[],shortage:{code,needMinutes:prep.duration,reason:explanation,limitedByDeadline:false,deadline:base.deadline,dates:[]},explanation};
  }
  if(!base.conflict){
    return {...base,allowNextDay,lookahead,searchedDates:[prep.requested.date],candidates:[{date:prep.requested.date,start:prep.requested.start,end:prep.requested.end,minutes:prep.duration,tier:'same-day',offsetMinutes:0,reason:'请求时段可用',...(base.blockId?{blockId:base.blockId}:{})}],shortage:null,explanation:''};
  }
  // Every alternative keeps the requested duration, so an over-600-minute
  // segmented task cannot be fixed by moving the target block.
  const blockLimit=base.sources.find(item=>item.kind==='capacity'&&item.code==='block-limit');
  if(blockLimit){
    const explanation=`${blockLimit.reason}，同长度候选无法完整放下；请缩短本次时长或调整其他分段。`;
    return {...base,allowNextDay,lookahead,searchedDates:[],candidates:[],shortage:{code:'block-limit',needMinutes:prep.duration,reason:explanation,limitedByDeadline:false,deadline:base.deadline,dates:[]},explanation};
  }
  const {duration,blocks,targetBlock,excludeIds,deadline,options:resolved}=prep;
  const slot=prep.requested;
  const dateAllowed=date=>!deadline||date<=deadline.date;
  const dates=[];
  if(dateAllowed(slot.date))dates.push(slot.date);
  if(allowNextDay)for(let offset=1;offset<=lookahead;offset++){const date=shiftDay(slot.date,offset);if(!dateAllowed(date))break;dates.push(date);}
  const candidates=[],diagonals=[],searchedDates=[];
  for(let index=0;index<dates.length;index++){
    const date=dates[index];
    searchedDates.push(date);
    const result=candidateStartsForDate(prep,date,{anchor:prep.startMinutes,mode:'nearest'});
    let diag=result.diag;
    const accepted=[];
    for(const startMin of result.starts){
      if(resolved.checkDependencies&&dependencyProblems(state,task,movedBlocks(blocks,targetBlock,date,toClock(startMin),toClock(startMin+duration)),excludeIds).length)continue;
      accepted.push(startMin);
    }
    if(result.starts.length&&!accepted.length)diag={...diag,code:'dependency',reason:`${date} 的空档均不满足前置或后续任务的依赖限制`};
    diagonals.push(diag);
    if(index===0){
      const room=Math.max(0,Math.min(opts.perDay,opts.maxCandidates-candidates.length));
      for(const startMin of accepted.slice(0,room))candidates.push(candidateEntry(prep,date,startMin,'same-day'));
      if(candidates.length>=opts.maxCandidates)break;
    }else if(accepted.length){
      const room=Math.max(0,Math.min(opts.perDay,opts.maxCandidates-candidates.length));
      for(const startMin of accepted.slice(0,room))candidates.push(candidateEntry(prep,date,startMin,'next-day'));
      break;
    }
  }
  if(candidates.length)return {...base,allowNextDay,lookahead,searchedDates,candidates,shortage:null,explanation:''};
  const codes=[...new Set(diagonals.map(item=>item.code))];
  const code=!diagonals.length?(deadline&&slot.date>deadline.date?'deadline':'no-slot'):codes.length===1?codes[0]:'no-slot';
  const limitedByDeadline=!!deadline&&deadline.date<shiftDay(slot.date,allowNextDay?lookahead:0);
  const tail=limitedByDeadline&&deadline?`最晚可安排到 ${deadline.date}（${deadline.label}），不能顺延到更晚日期。`:(allowNextDay?'':'未允许跨日，只检查了请求当天。');
  const explanation=!diagonals.length
    ?`请求日期 ${slot.date} 超过${deadline.label} ${deadline.date}，没有可安排的候选时段。`
    :`没有找到可完整放下连续 ${duration} 分钟的候选时段：${diagonals.map(item=>item.reason).join('；')}。${tail}`;
  return {...base,allowNextDay,lookahead,searchedDates,candidates:[],shortage:{code,needMinutes:duration,reason:explanation,limitedByDeadline,deadline:base.deadline,dates:diagonals},explanation};
}

export function findNearestSlot(state,task,options={}){
  if(options===undefined||options===null)options={};
  if(!isObject(options))throw new Error('options 无效');
  const opts=normalizeOptions(options);
  if(!isObject(state)||!Array.isArray(state.tasks))throw new Error('缺少有效的状态数据');
  if(!isObject(task))throw new Error('缺少任务信息');
  if(options.date!==undefined&&!canonicalDate(options.date))throw new Error('请提供有效日期（YYYY-MM-DD）');
  if(options.minutes!==undefined&&(!Number.isInteger(options.minutes)||options.minutes<5||options.minutes>600))throw new Error('任务时长需为 5–600 分钟的整数');
  let after=0;
  if(options.after!==undefined){
    if(typeof options.after==='number'){if(!Number.isInteger(options.after)||options.after<0||options.after>1439)throw new Error('options.after 需为 00:00–23:59 的有效时间');after=options.after;}
    else{const value=toMinute(options.after);if(value===null)throw new Error('options.after 需为 00:00–23:59 的有效时间');after=value;}
  }
  const now=opts.now,today=localDay(now);
  const date=options.date??(canonicalDate(task.due)?task.due:today);
  const blocks=taskBlocks(task);
  let targetBlock=null;
  if(opts.blockId!==undefined){
    targetBlock=blocks.find(block=>block.id===opts.blockId)||null;
    if(!targetBlock)throw new Error('指定的任务分段不存在');
  }else if(blocks.length===1)targetBlock=blocks[0];
  const unsupported=blocks.length>1&&!targetBlock;
  let duration;
  if(options.minutes!==undefined)duration=options.minutes;
  else if(targetBlock){const a=toMinute(targetBlock.start),b=toMinute(targetBlock.end);duration=a!==null&&b!==null&&b>a?b-a:null;}
  else duration=task.minutes;
  const deadline=effectiveDeadline(state,task);
  const deadlineField=deadline?{date:deadline.date,label:deadline.label}:null;
  if(unsupported){
    duration=Number.isInteger(options.minutes)&&options.minutes>=5&&options.minutes<=600?options.minutes:(Number.isInteger(task.minutes)?task.minutes:null);
    const reason='该任务有多个分段，请用 blockId 指定要查找的分段，或使用 suggestConflictAlternatives 逐段处理';
    return {found:false,date:null,start:null,end:null,minutes:duration,tier:'',reason,shortage:{code:'unsupported-multi-block',needMinutes:duration,reason,limitedByDeadline:false,deadline:deadlineField,dates:[]}};
  }
  if(!Number.isInteger(duration)||duration<5||duration>600)throw new Error('任务时长需为 5–600 分钟的整数');
  const taskState=taskStateBlocker(state,task);
  if(taskState)return {found:false,date:null,start:null,end:null,minutes:duration,tier:'',reason:taskState.reason,shortage:{code:taskState.code,needMinutes:duration,reason:taskState.reason,limitedByDeadline:false,deadline:deadlineField,dates:[]}};
  if(blocks.length>1&&targetBlock){
    const otherMinutes=otherBlockMinutes(blocks,targetBlock);
    if(otherMinutes+duration>600){
      const reason=`分段总时长将超过 600 分钟上限（其他分段 ${otherMinutes} 分钟，本次 ${duration} 分钟）`;
      return {found:false,date:null,start:null,end:null,minutes:duration,tier:'',reason,shortage:{code:'block-limit',needMinutes:duration,reason,limitedByDeadline:false,deadline:deadlineField,dates:[]}};
    }
  }
  const excludeIds=new Set();
  if(task.id!==undefined&&task.id!==null)excludeIds.add(task.id);
  for(const id of opts.excludeTaskIds)if(id!==undefined&&id!==null)excludeIds.add(id);
  const occupied=normalizeOccupied(opts.occupied,date);
  const working=buildWorkingState(state,task,blocks,targetBlock,excludeIds,occupied);
  const prep={state,task,working,now,today,duration,breakMinutes:opts.breakMinutes,deadline,blocks,targetBlock,options:opts,excludeIds};
  const dates=[],diags=[];
  const dateAllowed=value=>!deadline||value<=deadline.date;
  if(dateAllowed(date))dates.push(date);
  if(opts.allowNextDay)for(let offset=1;offset<=opts.lookahead;offset++){const next=shiftDay(date,offset);if(!dateAllowed(next))break;dates.push(next);}
  for(let index=0;index<dates.length;index++){
    const dayDate=dates[index];
    const result=candidateStartsForDate(prep,dayDate,{anchor:index===0?after:0,mode:'earliest'});
    let diag=result.diag;
    const accepted=[];
    for(const startMin of result.starts){
      if(opts.checkDependencies&&dependencyProblems(state,task,movedBlocks(blocks,targetBlock,dayDate,toClock(startMin),toClock(startMin+duration)),excludeIds).length)continue;
      accepted.push(startMin);
    }
    if(result.starts.length&&!accepted.length)diag={...diag,code:'dependency',reason:`${dayDate} 的空档均不满足前置或后续任务的依赖限制`};
    diags.push(diag);
    if(accepted.length){
      const startMin=accepted[0],tier=index===0?'same-day':'next-day';
      return {found:true,date:dayDate,start:toClock(startMin),end:toClock(startMin+duration),minutes:duration,tier,reason:tier==='same-day'?'目标日期最早可用时段':'下一可用日最早可用时段',shortage:null};
    }
  }
  const codes=[...new Set(diags.map(item=>item.code))];
  const code=!diags.length?(deadline&&date>deadline.date?'deadline':'no-slot'):codes.length===1?codes[0]:'no-slot';
  const limitedByDeadline=!!deadline&&deadline.date<shiftDay(date,opts.allowNextDay?opts.lookahead:0);
  const tail=limitedByDeadline&&deadline?`最晚可安排到 ${deadline.date}（${deadline.label}），不能顺延到更晚日期。`:(opts.allowNextDay?'':'未允许跨日，只检查了目标当天。');
  const explanation=!diags.length
    ?`目标日期 ${date} 超过${deadline.label} ${deadline.date}，没有可用候选时段。`
    :`没有找到可完整放下连续 ${duration} 分钟的空档：${diags.map(item=>item.reason).join('；')}。${tail}`;
  return {found:false,date:null,start:null,end:null,minutes:duration,tier:'',reason:explanation,shortage:{code,needMinutes:duration,reason:explanation,limitedByDeadline,deadline:deadlineField,dates:diags}};
}
