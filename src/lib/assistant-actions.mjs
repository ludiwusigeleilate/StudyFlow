import {buildRollingPlan,applyRollingPlan,undoRollingPlan} from './agent-rolling-plan.mjs';
import {matchesTask} from './agent-compute.mjs';
import {suggestConflictAlternatives,assistantFreeSlots} from './agent-conflict.mjs';
import {ASSISTANT_REQUEST_LIMIT} from '../../shared/assistant-request.mjs';
import assistantRouting from '../../shared/assistant-routing.json' with {type:'json'};
import {normalizeTaskSchedule,scheduleError,taskBlocks,isTaskActive,shiftTaskSchedule} from './task-schedule.mjs';
import {previewPreferences,patchPreferences,preferenceValue} from './agent-preferences.mjs';
import {scheduleVersion} from './plan-history.mjs';
import {taskConstraintError,orderByDependencies} from './task-constraints.mjs';
import {canonicalDate,cleanTimetable} from './growth-contract.mjs';
import {localDay,shiftDay,toClock,toMinute,detectConflict} from './planner.mjs';
import {dayCapacity,findFreeSlot,timetableOccursOn,validateScheduleCapacity} from './schedule-capacity.mjs';
import {sameRecord} from './growth.mjs';
import {buildAssistantContext,compactAssistantHistory} from './assistant-context.mjs';
import {subjectsInLearningRequest} from './learning-profile.mjs';
export {buildAssistantContextSummary,describeAssistantContext} from './assistant-context.mjs';

const copy=value=>JSON.parse(JSON.stringify(value));
const progressed=(state,t)=>t.locked||t.done||t.actual>0||t.checklist?.some(s=>s.done)||(state.sessions||[]).some(s=>s.taskId===t.id)||(state.focusDraft?.taskId===t.id&&state.focusDraft.status!=='idle');
const clockMinute=value=>Number(value.slice(0,2))*60+Number(value.slice(3));
const SCHEDULE_ACTION_TYPES=['edit_times','move_tasks','replan','update_timetable'];
const SCHEDULE_DRAFT_KEYS=['mode','retain'];
const BASE_SELECTOR_KEYS=['startDate','endDate','subjects','excludeSubjects','seriesId','excludeSeriesIds','excludeWeekdays','excludeIds'];
const RETAIN_SELECTOR_KEYS=[...BASE_SELECTOR_KEYS,'ids','all'];
const weekdayOf=date=>new Date(`${date}T12:00:00Z`).getUTCDay();
const stringList=value=>Array.isArray(value)&&value.every(item=>typeof item==='string'&&item.trim())&&new Set(value).size===value.length;

// Human-readable external changes for a waiting preview. Only compares data
// that affects scheduling; secrets/account data never enter this diff.
export function describeScheduleStateChange(beforeState,afterState,limit=4){
  const items=[],fields={title:'标题',subject:'科目',due:'日期',start:'开始',end:'结束',minutes:'时长',priority:'优先级',done:'完成',status:'状态',actual:'已学分钟',locked:'锁定',dependsOn:'前置任务',deadline:'截止',remainingMinutes:'剩余分钟',scheduleBlocks:'分段安排'};
  const before=new Map((beforeState.tasks||[]).map(task=>[task.id,task])),after=new Map((afterState.tasks||[]).map(task=>[task.id,task]));
  for(const id of new Set([...before.keys(),...after.keys()])){
    const oldTask=before.get(id),newTask=after.get(id);
    if(!oldTask){items.push(`新增任务「${newTask.title}」`);continue;}
    if(!newTask){items.push(`删除任务「${oldTask.title}」`);continue;}
    const changed=Object.keys(fields).filter(key=>!sameRecord(oldTask[key],newTask[key]));
    if(changed.length)items.push(`「${newTask.title||oldTask.title}」${changed.slice(0,3).map(key=>fields[key]).join('、')}变化`);
  }
  if(!sameRecord(beforeState.settings?.studyTimetable||null,afterState.settings?.studyTimetable||null))items.push('课表已更新');
  if(!sameRecord(beforeState.events||[],afterState.events||[]))items.push('日历事件已更新');
  const summary=items.length?`${items.slice(0,limit).join('；')}${items.length>limit?` 等 ${items.length} 项`:''}`:'其他学习资料已更新';
  return {items,summary};
}

function validateSelector(selector,{editing=false,retain=false,learning=null}={}){
 if(!selector||typeof selector!=='object'||Array.isArray(selector))throw Error('任务范围需使用结构化筛选条件');
 const allowed=retain?RETAIN_SELECTOR_KEYS:editing?[...BASE_SELECTOR_KEYS,'all']:[...BASE_SELECTOR_KEYS,'timingState'];
 if(Object.keys(selector).some(key=>!allowed.includes(key)))throw Error('任务范围包含不支持的筛选条件');
 if(selector.all!==undefined&&(selector.all!==true||Object.keys(selector).length!==1))throw Error('只有明确要求全部任务时才使用 all:true，且不能混用其他条件');
 if(selector.startDate!==undefined&&(typeof selector.startDate!=='string'||!canonicalDate(selector.startDate)))throw Error('任务范围起始日期无效');
 if(selector.endDate!==undefined&&(typeof selector.endDate!=='string'||!canonicalDate(selector.endDate)))throw Error('任务范围结束日期无效');
 if(selector.startDate&&selector.endDate&&selector.startDate>selector.endDate)throw Error('任务范围起始日期不能晚于结束日期');
 for(const key of ['subjects','excludeSubjects','excludeSeriesIds']){
  if(selector[key]!==undefined&&!stringList(selector[key]))throw Error('科目或系列排除条件需为不重复的非空名称列表');
 }
 if(selector.subjects!==undefined&&!selector.subjects.length||selector.excludeSubjects!==undefined&&!selector.excludeSubjects.length||selector.excludeSeriesIds!==undefined&&!selector.excludeSeriesIds.length)throw Error('科目或系列条件不能为空');
 if(learning&&selector.subjects?.some(subject=>!learning.tasks.some(task=>task.subject===subject)))throw Error('请核对所选科目');
 if(selector.seriesId!==undefined&&(typeof selector.seriesId!=='string'||!selector.seriesId.trim()||selector.seriesId.length>100))throw Error('系列筛选条件无效');
 if(selector.excludeWeekdays!==undefined&&(!Array.isArray(selector.excludeWeekdays)||!selector.excludeWeekdays.length||selector.excludeWeekdays.some(day=>!Number.isInteger(day)||day<0||day>6)||new Set(selector.excludeWeekdays).size!==selector.excludeWeekdays.length))throw Error('排除星期需为 0–6 的不重复整数（0 为星期日）');
 if(selector.excludeIds!==undefined&&(!Array.isArray(selector.excludeIds)||!selector.excludeIds.length||selector.excludeIds.some(id=>!Number.isSafeInteger(id)||id<=0)||new Set(selector.excludeIds).size!==selector.excludeIds.length))throw Error('排除任务标识无效');
 if(selector.ids!==undefined&&(!Array.isArray(selector.ids)||selector.ids.some(id=>!Number.isSafeInteger(id)||id<=0)||new Set(selector.ids).size!==selector.ids.length))throw Error('保留任务标识无效');
 if(selector.timingState!==undefined&&selector.timingState!=='overdue')throw Error('任务范围只支持 overdue 状态筛选');
 if(selector.timingState!==undefined&&(selector.startDate||selector.endDate))throw Error('原日期区间与全部逾期是两种选择方式');
 if(!retain&&!Object.keys(selector).length)throw Error('请提供明确的任务范围筛选条件');
 return selector;
}

export function selectorMatchesTask(task,selector={}){
 if(selector.ids&&!selector.ids.includes(task.id))return false;
 if(selector.subjects&&!selector.subjects.includes(task.subject))return false;
 if(selector.excludeSubjects?.includes(task.subject))return false;
 if(selector.seriesId!==undefined&&task.seriesId!==selector.seriesId)return false;
 if(selector.excludeSeriesIds?.includes(task.seriesId))return false;
 if(selector.excludeIds?.includes(task.id))return false;
 if(selector.timingState!==undefined&&task.timingState!==selector.timingState)return false;
 let dates=taskBlocks(task).length?taskBlocks(task).map(block=>block.date):[task.due];
 dates=dates.filter(canonicalDate);
 if(selector.startDate||selector.endDate){
  dates=dates.filter(date=>(!selector.startDate||date>=selector.startDate)&&(!selector.endDate||date<=selector.endDate));
  if(!dates.length)return false;
 }
 if(selector.excludeWeekdays?.length&&!dates.some(date=>!selector.excludeWeekdays.includes(weekdayOf(date))))return false;
 return true;
}

function applyDraftOverlay(state,pendingDraft,retain){
 if(!pendingDraft||pendingDraft.kind!=='schedule'||!Array.isArray(pendingDraft.changes))throw Error('当前没有可继续的安排草稿，请先提出具体调整');
 const currentTable=state.settings?.studyTimetable||null;
 if(pendingDraft.timetable&&!sameRecord(currentTable,pendingDraft.timetable.before))throw Error('待确认草稿与当前课表已经不一致，请重新生成预览');
 const kept=new Map();
 for(const change of pendingDraft.changes){
  const current=state.tasks.find(task=>task.id===change?.id);
  if(!current||!change.before||!change.after||!sameRecord(current,change.before))throw Error('待确认草稿与当前日程已经变化或不一致，请重新生成预览');
  if(!retain||selectorMatchesTask(change.before,retain)||selectorMatchesTask(change.after,retain))kept.set(change.id,change);
 }
 const settings=pendingDraft.timetable?{...state.settings,studyTimetable:copy(pendingDraft.timetable.after)}:state.settings;
 return {state:{...state,tasks:state.tasks.map(task=>kept.has(task.id)?copy(kept.get(task.id).after):task),settings},kept:[...kept.values()]};
}

function revisionResolutionLearning(learning,overlay){
 const current=new Map(overlay.tasks.map(task=>[task.id,task]));
 return {...learning,tasks:(learning.tasks||[]).map(task=>current.has(task.id)?{...task,...current.get(task.id)}:task)};
}

function revisionProposal(state,pendingDraft,parsed,overlay,result){
 const original=new Map(state.tasks.map(task=>[task.id,task]));
 const finalTasks=new Map(overlay.state.tasks.map(task=>[task.id,task]));
 for(const change of result.changes||[])finalTasks.set(change.id,change.after);
 const changes=[];
 for(const before of state.tasks){
  const after=finalTasks.get(before.id);
  if(after&&!sameRecord(before,after))changes.push({id:before.id,before:copy(before),after:copy(after)});
 }
 const beforeTable=state.settings?.studyTimetable||null;
 const afterTable=result.timetable?result.timetable.after:(overlay.state.settings?.studyTimetable||null);
 const timetable=sameRecord(beforeTable,afterTable)?null:{before:copy(beforeTable),after:copy(afterTable)};
 const matchedIds=new Set([...(overlay.kept||[]).map(change=>change.id),...(result.actions||[]).flatMap(action=>Array.isArray(action.ids)?action.ids:[]),...Object.keys(result.overrides||{}).map(Number)]);
 const changedIds=new Set(changes.map(change=>change.id)),conflictIds=new Set((result.conflicts||[]).map(conflict=>conflict.taskId));
 const counts={matched:matchedIds.size,changed:changedIds.size,unchanged:[...matchedIds].filter(id=>!changedIds.has(id)&&!conflictIds.has(id)).length,skipped:0,conflicts:(result.conflicts||[]).length};
 return copy({reply:result.reply,actions:result.actions||parsed.actions,changes,timetable,baseScheduleVersion:scheduleVersion(state),
  baseChanges:copy(pendingDraft.changes),baseTimetable:copy(pendingDraft.timetable||null),draft:copy(parsed.draft),
  conflicts:copy(result.conflicts||[]),counts,skipped:[],
  ...(result.selectedChoices&&Object.keys(result.selectedChoices).length?{selectedChoices:copy(result.selectedChoices)}:{}),
  ...(result.overrides&&Object.keys(result.overrides).length?{overrides:copy(result.overrides)}:{}),
  ...(result.autoShifted?{autoShifted:true}:{})});
}

function resolveScheduleActions(parsed,learning,{tasks=null}={}){
 return parsed.actions.map(({nearestSlot,selector,...action})=>{
  if(nearestSlot!==undefined&&(typeof nearestSlot!=='boolean'||action.type!=='move_tasks'||parsed.actions.length!==1))throw Error('最近空档请单独使用 move_tasks');
  if(selector===undefined)return action;
  const editing=action.type==='edit_times';
  if((!editing&&action.type!=='move_tasks')||action.ids!==undefined||action.dateMap!==undefined)throw Error('任务范围请使用 selector，不能同时传入 ids 或 dateMap');
  validateSelector(selector,{editing,learning});
  const dated=selector.startDate!==undefined||selector.endDate!==undefined;
  if(!learning?.scope?.recordsComplete||(!dated&&selector.timingState!=='overdue'&&!(editing&&(selector.all||selector.seriesId||selector.subjects||selector.excludeSubjects||selector.excludeSeriesIds||selector.excludeIds||selector.excludeWeekdays)))||dated&&(!canonicalDate(selector.startDate||'1970-01-01')||!canonicalDate(selector.endDate||'9999-12-31')||selector.startDate&&selector.endDate&&selector.startDate>selector.endDate))throw Error('请提供有效的原任务起止范围，或只选逾期任务');
  const source=tasks||learning.tasks;
  const ids=source.filter(task=>task.canMove===true&&selectorMatchesTask(task,selector)&&
   (!editing||((!selector.seriesId||selector.seriesId===task.seriesId)&&(action.mode==='set'||taskBlocks(task).length)))).map(task=>task.id);
  if(!ids.length)throw Error('所选范围没有可移动的待办，请保留原安排');
  return {...action,ids};
 });
}

export function buildAssistantQuestion(state,request,{includeContext=true,history=[],hasImages=false,references=null,noteIndex=false}={},now=new Date()){
  if(typeof request!=='string'||!request.trim()||request.length>8000)throw Error('问题或文字课表需在 1–8000 字之间');
  const messages=includeContext?compactAssistantHistory(history,request.trim()):[];
  const learning=buildAssistantContext(state,request.trim(),{includeContext,history:messages,hasImages},now);
  const data={request:request.trim(),today:localDay(now),learning,history:messages};
  if(includeContext&&references){
    data.references=references;
    if(references.pendingDraft)data.pendingDraft=references.pendingDraft;
  }
  return serializeAssistantQuestion(noteIndex?withNoteIndex(data):data);
}

function withNoteIndex(data){
  const {learning}=data;
  if(!learning?.notes.length)return data;
  const notes=learning.notes.map(({id,type,subject,title,reviewed,reviewCount,intervalDays,nextReview})=>
    ({id,type,subject,title,reviewed,reviewCount,intervalDays,nextReview}));
  const scope={...learning.scope,complete:false,omitted:{...learning.scope.omitted,noteBodies:true}};
  return {...data,learning:{...learning,notes,scope}};
}

// Keep local tool results intact. The model can look up each matching ID in learning.tasks.
function compactQuery(result){
  const key=result.tool==='list_tasks'?'items':result.tool==='get_schedule'?'tasks':null;
  if(!key||!result.ok||!Array.isArray(result.data?.[key]))return result;
  const {[key]:tasks,...data}=result.data;
  return {...result,data:{...data,taskIds:tasks.map(task=>task.id)}};
}

export function serializeAssistantQuestion(data){
  // studyHistory already contains every session. Avoid a second copy on the wire.
  if(data.learning?.studyHistory===data.learning?.sessions&&data.learning?.sessions)data={...data,learning:{...data.learning,sessions:undefined}};
  const full=JSON.stringify(data);
  if(full.length<=ASSISTANT_REQUEST_LIMIT)return full;
  const compact={...data};
  if(data.learning?.studyHistory)compact.learning={...data.learning,sessions:undefined};
  if(data.pendingDraft&&data.references?.pendingDraft)compact.references={...data.references,pendingDraft:undefined};
  if(data.toolResults)compact.toolResults=data.toolResults.map(compactQuery);
  const packed=JSON.stringify(compact);
  if(packed.length<=ASSISTANT_REQUEST_LIMIT)return packed;
  if(compact.learning?.notes.length&&!compact.learning.scope.omitted?.noteBodies
    &&JSON.stringify(withNoteIndex(compact)).length<=ASSISTANT_REQUEST_LIMIT){
    throw Object.assign(Error('资料超过单次容量。可保留全部任务和对话上下文，本次只附笔记目录，不附笔记正文。'),{code:'NOTE_INDEX_AVAILABLE'});
  }
  throw Error('本次资料超过单次容量，未修改数据。请尝试新对话或缩小查询范围。');
}

export function parseAssistantAnswer(answer){
  if(typeof answer!=='string'||!answer.trim()||answer.length>24000)throw Error('助手未返回完整有效的回答，请重试');
  const text=answer.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
  if(!text.startsWith('{'))return {reply:answer,actions:[]};
  let result;try{result=JSON.parse(text);}catch{throw Error('助手返回的调整内容不完整，未修改数据，请重试');}
  if(typeof result.reply!=='string'||result.reply.length>12000||!Array.isArray(result.actions)||result.actions.length>(result.actions.every(a=>a?.type==='query')?assistantRouting.queryLimit:12))throw Error('助手的调整格式无效，未修改数据');
  if(result.actions.some(a=>!a||!['rolling_plan','edit_times','move_tasks','update_timetable','replan','create_plan','query','save_user_preference','tool'].includes(a.type)))throw Error('不支持这类助手操作，未修改数据');
  if(result.actions.some(a=>a.type==='tool')&&(result.actions.length!==1||Object.keys(result.actions[0]).some(key=>!['type','tool','args'].includes(key))))throw Error('写入工具需单独预览确认');
  if(result.actions.some(a=>a.type==='query')&&result.actions.some(a=>a.type!=='query'))throw Error('查询与修改需分步执行，未修改数据');
  if(result.actions.some(a=>a.type==='create_plan')&&result.actions.length!==1)throw Error('新增计划与调整已有任务需分步确认，未修改数据');
  if(result.actions.some(action=>action.type==='save_user_preference'&&Object.keys(action).some(key=>!['type','values'].includes(key))))throw Error('学习偏好工具包含未知参数');
  if(result.actions.some(action=>action.type==='save_user_preference')&&result.actions.length!==1)throw Error('学习偏好需单独预览确认');
  if(result.actions.some(a=>a.type==='rolling_plan')&&(result.actions.length!==1||result.draft||Object.keys(result.actions[0]).some(k=>!['type','startDate'].includes(k))))throw Error('七日复盘只接受开始日期，请单独生成');
  let draft;
  if(Object.hasOwn(result,'draft')){
   const value=result.draft;
   if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!SCHEDULE_DRAFT_KEYS.includes(key))||value.mode!=='revise')throw Error('草稿续改格式无效：仅支持 {"mode":"revise","retain":{...}}');
   if(result.actions.some(action=>!SCHEDULE_ACTION_TYPES.includes(action.type)))throw Error('草稿续改只适用于任务与课表安排，不能混用查询、计划或写入工具');
   if(value.retain!==undefined){validateSelector(value.retain,{retain:true});if(!Object.keys(value.retain).length)throw Error('保留条件不能为空；保留全部草稿时请省略 retain');}
   draft={mode:'revise',...(value.retain?{retain:copy(value.retain)}:{})};
  }
  return {reply:result.reply,actions:result.actions,...(draft?{draft}:{})};
}

function conflictEntry(working,task,requested,{now,allowNextDay=false,blockId,actionIndex=0,original=task,occupied}){
  const details=suggestConflictAlternatives(working,task,requested,{now,allowNextDay,blockId,...(occupied?.length?{occupied}:{})});
  return {actionIndex,taskId:task.id,title:task.title,...(details.blockId||blockId?{blockId:details.blockId||blockId}:{}),
    requested:details.requested||requested,original:{due:original.due,start:original.start||'',end:original.end||''},
    code:details.code,reason:details.reason||'该时段与已有安排或可用时间冲突',sources:details.sources||[],
    candidates:details.candidates||[],shortage:details.shortage||null,allowNextDay:allowNextDay===true};
}

function editTimes(task,action,working,now,{conflicts=[],actionIndex=0,original=task}={}){
  const {mode,start,end,offsetMinutes}=action;
  const fields={clear:[],set:['start','end'],shift:['offsetMinutes']}[mode];
  if(typeof mode!=='string'||!Array.isArray(fields)||Object.keys(action).some(k=>!['type','ids','mode','allowNextDay',...fields].includes(k)))throw Error('修改时段只接受 clear、set 或 shift 对应的参数');
  if(action.allowNextDay!==undefined&&typeof action.allowNextDay!=='boolean')throw Error('是否允许次日候选需为布尔值');
  const allowNextDay=action.allowNextDay===true;
  const blocks=taskBlocks(task);
  if(mode==='clear'){
    if(!blocks.length)return task;
    if(blocks.some(b=>b.date!==task.due))throw Error('跨天分段任务不能合并到同一天，请单独编辑');
    return {...task,start:'',end:'',scheduleBlocks:[]};
  }
  if(mode==='shift'&&(!Number.isInteger(offsetMinutes)||!offsetMinutes||!blocks.length))throw Error('请指定已有时段和非零平移分钟数');
  if(mode==='set'&&(blocks.length>1||(start===undefined&&end===undefined)||(start!==undefined&&toMinute(start)===null)||(end!==undefined&&toMinute(end)===null)))throw Error('请为单段任务指定有效的开始或结束时间，多段任务可整体平移');
  const slots=(blocks.length?blocks:[{date:task.due}]).map(b=>{
    const a=mode==='set'?(toMinute(start)??(toMinute(end)-task.minutes)):toMinute(b.start)+offsetMinutes;
    const z=mode==='set'?(end===undefined?a+task.minutes:toMinute(end)):toMinute(b.end)+offsetMinutes;
    if(a<0||z>=1440||z-a<5||z-a>600)throw Error('时段不能跨日，时长需为 5–600 分钟');
    return {...b,start:toClock(a),end:toClock(z),minutes:z-a};
  });
  for(const slot of slots){
    const a=toMinute(slot.start),z=toMinute(slot.end);
    const day=dayCapacity(working,slot.date,{windows:[[0,1440]]},now);
    const event=working.events?.find(e=>!e.done&&e.date===slot.date&&e.time>=slot.start&&e.time<slot.end);
    const blocked=!!event||a<day.min||!day.windows.some(([x,y])=>x<=a&&z<=y)||day.busy.some(([x,y])=>a<y&&z>x);
    if(blocked){
      const blockId=task.scheduleBlocks?.length?slot.id:undefined;
      const occupied=blockId?slots.filter(other=>other.id!==blockId).map(other=>({date:other.date,start:other.start,end:other.end,title:task.title})):undefined;
      conflicts.push(conflictEntry(working,task,{date:slot.date,start:slot.start,end:slot.end,minutes:slot.minutes},{now,allowNextDay,blockId,actionIndex,original,occupied}));
      return null;
    }
  }
  const minutes=mode==='set'?toMinute(slots[0].end)-toMinute(slots[0].start):task.minutes;
  if(minutes!==task.minutes&&Number.isInteger(task.remainingMinutes)&&task.remainingMinutes!==task.minutes)throw Error('已有独立剩余时长，请保持原时长或单独调整');
  return {...task,start:slots[0].start,end:slots[0].end,minutes,
    ...(task.scheduleBlocks?.length?{scheduleBlocks:slots.map(({minutes:dropped,...block})=>block)}:{}),
    ...(minutes!==task.minutes&&Number.isInteger(task.remainingMinutes)?{remainingMinutes:minutes}:{})};
}

function validateChosenSlot(task,slot,working,now){
  const a=toMinute(slot.start),z=toMinute(slot.end);
  if(!canonicalDate(slot.date)||a===null||z===null||a>=z||z-a<5||z-a>600)throw Error('候选时段无效，请重新核对');
  const day=dayCapacity(working,slot.date,{windows:[[0,1440]]},now);
  const event=working.events?.find(e=>!e.done&&e.date===slot.date&&e.time>=slot.start&&e.time<slot.end);
  if(event||a<day.min||!day.windows.some(([x,y])=>x<=a&&z<=y)||day.busy.some(([x,y])=>a<y&&z>x))throw Error('所选候选时段已不可用，请重新核对冲突');
}

function applyChosenSlot(task,choice,action,working,now){
  if(!choice||typeof choice!=='object'||!canonicalDate(choice.date)||toMinute(choice.start)===null||toMinute(choice.end)===null)throw Error('候选时段格式无效');
  if(task.scheduleBlocks?.length){
    if(!choice.blockId||action?.type!=='edit_times'||action.mode!=='shift')throw Error('分段任务需按具体时段选择候选，不能直接整体替换');
    const shifted=task.scheduleBlocks.map(block=>({...block,start:toClock(toMinute(block.start)+action.offsetMinutes),end:toClock(toMinute(block.end)+action.offsetMinutes)}));
    const target=shifted.find(block=>block.id===choice.blockId);if(!target)throw Error('候选对应的学习时段已不存在');
    target.date=choice.date;target.start=choice.start;target.end=choice.end;
    const after=normalizeTaskSchedule({...task,scheduleBlocks:shifted});
    const beforeSet=new Set(task.scheduleBlocks.map(block=>block.id));
    for(const block of after.scheduleBlocks||[]){
      if(beforeSet.has(block.id))  {
        const a=toMinute(block.start),z=toMinute(block.end);
        if(a===null||z===null||a<0||z>=1440||z-a<5||z-a>600)throw Error('候选时段无效，请重新核对');
      }
    }
    if(taskBlocks(after).some(block=>{const a=toMinute(block.start),z=toMinute(block.end);return a===null||z===null||a>=z||z-a<5||z-a>600;}))throw Error('候选时段无效，请重新核对');
    if(detectConflict(after,working.tasks,after.id))throw Error('所选候选时段与已有安排冲突，请重新核对');
    if(validateScheduleCapacity(working,after))throw Error(validateScheduleCapacity(working,after));
    return after;
  }
  validateChosenSlot(task,choice,working,now);
  const duration=toMinute(choice.end)-toMinute(choice.start);
  const after={...task,due:choice.date,start:choice.start,end:choice.end,minutes:duration};
  if(Number.isInteger(task.remainingMinutes)&&duration!==task.minutes){
    if(task.remainingMinutes!==task.minutes)throw Error('请保留独立剩余时长');
    after.remainingMinutes=duration;
  }
  return after;
}

function applyOverrideTask(task,patch,working,now){
  if(!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(key=>!['date','start','end','blocks'].includes(key)))throw Error('编辑内容只支持日期、开始时间和结束时间');
  if(task.scheduleBlocks?.length){
    if(!Array.isArray(patch.blocks)||patch.blocks.length!==task.scheduleBlocks.length)throw Error('请逐段核对时间');
    const blocks=task.scheduleBlocks.map((original,i)=>{
      const {date,start,end}=patch.blocks[i];
      return {id:original.id,date,start,end};
    });
    const invalid=scheduleError({...task,scheduleBlocks:blocks});if(invalid)throw Error(invalid);
    for(const block of blocks){
      validateChosenSlot(task,block,working,now);
      if((working.settings?.examToolsEnabled&&working.examDate&&block.date>working.examDate)||working.goals?.some(g=>g.id===task.goalId&&g.deadline&&block.date>g.deadline))throw Error('分段超出截止日期');
    }
    const after=normalizeTaskSchedule({...task,scheduleBlocks:blocks});
    if(Number.isInteger(task.remainingMinutes)&&after.minutes!==task.minutes){
      if(task.remainingMinutes!==task.minutes)throw Error('请保留独立剩余时长');
      after.remainingMinutes=after.minutes;
    }
    return after;
  }
  const date=patch.date??task.due;
  if(!canonicalDate(date))throw Error('请选择有效的日期');
  let start=patch.start??task.start??'',end=patch.end??task.end??'';
  if(!start&&!end){
    return {...task,due:date};
  }
  if(start&&!end)end=toClock(toMinute(start)+task.minutes);
  if(!start&&end)start=toClock(toMinute(end)-task.minutes);
  const a=toMinute(start),z=toMinute(end);
  if(a===null||z===null||a<0||z>=1440||a>=z)throw Error('结束时间必须晚于开始时间，且不能跨日');
  const duration=z-a;if(duration<5||duration>600)throw Error('时长需为 5–600 分钟');
  validateChosenSlot(task,{date,start:toClock(a),end:toClock(z)},working,now);
  const deadline=[task.deadline,working.settings?.examToolsEnabled?working.examDate:'',working.goals?.find(goal=>goal.id===task.goalId)?.deadline].filter(Boolean).sort()[0];
  if(deadline&&date>deadline)throw Error('编辑后的时间超过任务、目标或考试截止日期');
  const after={...task,due:date,start:toClock(a),end:toClock(z),minutes:duration};
  if(Number.isInteger(task.remainingMinutes)&&task.remainingMinutes!==task.minutes)after.remainingMinutes=duration;
  return after;
}

function checkMovable(state,task){
  if(!task)throw Error('待调整任务已不存在，请重新生成');
  if(!task.done&&!isTaskActive(task))throw Error(`「${task.title}」已暂停或跳过，请先恢复任务`);
  if(progressed(state,task))throw Error(`「${task.title}」已完成或已有学习记录，请保留原记录并单独安排剩余学习`);
  if(!Number.isFinite(task.minutes)||task.minutes<5||task.minutes>960)throw Error(`「${task.title}」的预计时长无法排入时段，请先编辑任务`);
}
function checkMoveWindow(timeWindow){
  if(timeWindow!==undefined&&(!timeWindow||!['start','end'].every(key=>typeof timeWindow[key]==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(timeWindow[key]))||timeWindow.start>=timeWindow.end))throw Error('请提供有效的学习时段');
}
function moveDeadline(state,before){
  return [before.deadline,state.settings?.examToolsEnabled?state.examDate:'',state.goals?.find(g=>g.id===before.goalId)?.deadline].filter(Boolean).sort()[0];
}
function placeOnDay(working,task,due,now,timeWindow,deadline){
  if(task.scheduleBlocks?.length){
    const shifted=shiftTaskSchedule(task,due),blocks=taskBlocks(shifted);
    if(blocks.some(b=>deadline&&b.date>deadline||timeWindow&&(b.start<timeWindow.start||b.end>timeWindow.end)
      ||b.date===localDay(now)&&toMinute(b.start)<=now.getHours()*60+now.getMinutes()
      ||(working.events||[]).some(event=>!event.done&&event.date===b.date&&event.time>=b.start&&event.time<b.end)))return null;
    return detectConflict(shifted,working.tasks)||validateScheduleCapacity(working,shifted)?null:shifted;
  }
  const capacity=dayCapacity(working,due,{},now);
  if(timeWindow)capacity.windows=capacity.windows.map(([a,b])=>[Math.max(a,clockMinute(timeWindow.start)),Math.min(b,clockMinute(timeWindow.end))]).filter(([a,b])=>a<b);
  let minStart=0;
  for(const id of task.dependsOn||[]){
    const previous=working.tasks.find(t=>t.id===id);
    if(!previous||previous.done)continue;
    for(const block of taskBlocks(previous)){
      if(block.date>due)return null;
      if(block.date===due)minStart=Math.max(minStart,toMinute(block.end));
    }
  }
  const slot=findFreeSlot({...capacity,windows:assistantFreeSlots(working,capacity),busy:[]},task.minutes,{minStart});
  return slot?{...task,due,start:toClock(slot.start),end:toClock(slot.end)}:null;
}

export function previewAssistantActions(state,response,now=new Date(),options={}){
  const parsed=options.parsed||parseAssistantAnswer(JSON.stringify(response));const {reply,actions}=parsed,today=localDay(now);
  if(actions[0]?.type==='save_user_preference')return copy({reply,actions,changes:[],timetable:null,preferences:previewPreferences(state,actions[0].values),baseScheduleVersion:scheduleVersion(state)});
  const choices=options.choices||{};
  const overrides=options.overrides||{};
  let working={...state,tasks:[...state.tasks],settings:{...state.settings}};
  const conflicts=[];let timetable=null;
  const baseline=new Map(state.tasks.map(task=>[task.id,task]));
  const originalTasks=options.originalTasks||baseline;
  const currentTasks=new Map(baseline);
  const order=[];
  const allActionIds=new Set(actions.filter(action=>Array.isArray(action.ids)).flatMap(action=>action.ids));
  // Release every task touched by this batch up front. A batch can swap slots
  // or move a task and then retime it without tripping over its own old block.
  working={...working,tasks:working.tasks.filter(task=>!allActionIds.has(task.id))};
  const sorted=actions.map((action,index)=>({action,index})).sort((left,right)=>Number(right.action.type==='update_timetable')-Number(left.action.type==='update_timetable'));
  for(const {action,index:actionIndex} of sorted){
    if(action.type==='update_timetable'){
      if(timetable)throw Error('一次只支持一份课表调整');
      if(!['merge','replace'].includes(action.mode)||!Array.isArray(action.windows)||!action.windows.length)throw Error('课表缺少有效时段或更新方式');
      const before=working.settings?.studyTimetable||null,old=action.mode==='merge'?(before?.windows||[]):[],windows=copy(old),used=new Set(windows.map(w=>w.id));
      for(const [index,w] of action.windows.entries()){
        let id=`assistant-${index}`;while(used.has(id))id+='x';used.add(id);
        const normalized=cleanTimetable({windows:[{...w,id}]}).windows[0];
        if(!windows.some(o=>['kind','start','end','weekPattern','termStart','termEnd'].every(key=>o[key]===normalized[key])&&sameRecord(o.weekdays,normalized.weekdays)))windows.push(normalized);
      }
      const after=cleanTimetable({windows});
      if(!sameRecord(before,after))timetable={before:copy(before),after};
      working={...working,settings:{...working.settings,studyTimetable:after}};
      continue;
    }
    if(!Array.isArray(action.ids)||!action.ids.length||action.ids.length>365||action.ids.some(id=>!Number.isSafeInteger(id)||id<=0))throw Error('请选择 1–365 项有效任务');
    if(new Set(action.ids).size!==action.ids.length)throw Error('调整中存在重复任务，请重新生成');
    const dateMap=action.type==='move_tasks'?action.dateMap:null;
    if(dateMap&&(!Array.isArray(dateMap)||dateMap.length!==action.ids.length||dateMap.some(item=>!item||!action.ids.includes(item.id)||!canonicalDate(item.date))||new Set(dateMap.map(item=>item.id)).size!==dateMap.length))throw Error('逐日改期映射无效，请重新选择日期范围');
    const start=dateMap?dateMap.map(item=>item.date).sort()[0]:action.type==='move_tasks'?action.date:action.startDate,end=dateMap?dateMap.map(item=>item.date).sort().at(-1):action.type==='move_tasks'?action.date:action.endDate;
    const {timeWindow}=action;
    if(action.allowNextDay!==undefined&&typeof action.allowNextDay!=='boolean')throw Error('是否允许次日候选需为布尔值');
    checkMoveWindow(timeWindow);
    if(action.type!=='edit_times'&&(!canonicalDate(start)||!canonicalDate(end)||start<today||end<start))throw Error('调整日期需为今天或之后的有效日期');
    if(action.type==='replan'&&end>shiftDay(start,13))throw Error('每次时间重排最多覆盖 14 天');
    const records=action.ids.map(id=>{
      const task=currentTasks.get(id);
      checkMovable(state,task);
      if(!order.includes(id))order.push(id);
      return task;
    });
    if(actions.length>1){
      const moving=new Set(action.ids);
      working.tasks=working.tasks.filter(t=>!moving.has(t.id));
    }
    for(const before of records){
      const chosen=choices[`${actionIndex}:${before.id}`];
      let after=null;
      if(action.type==='edit_times'){
        after=chosen?applyChosenSlot(before,chosen,action,working,now):editTimes(before,action,working,now,{conflicts,actionIndex,original:originalTasks.get(before.id)||before});
      }else{
        if(chosen){after=applyChosenSlot(before,chosen,action,working,now);}
        else{
          const exactDate=dateMap?.find(item=>item.id===before.id)?.date;
          const deadline=moveDeadline(state,before);
          if(deadline&&(exactDate||start)>deadline)throw Error(`「${before.title}」的目标或考试截止日期早于所选日期`);
          const lastDay=action.type==='replan'&&(!deadline||end<deadline)?end:deadline;
          for(let due=exactDate||start;due<=(exactDate||end)&&(!deadline||due<=deadline);due=shiftDay(due,1)){
            after=placeOnDay(working,before,due,now,timeWindow,lastDay);
            if(after)break;
          }
          if(!after){
            if(timeWindow&&action.type==='move_tasks'){
              const requested={date:exactDate||start,start:timeWindow.start,end:timeWindow.end,minutes:clockMinute(timeWindow.end)-clockMinute(timeWindow.start)};
              conflicts.push(conflictEntry(working,before,requested,{now,allowNextDay:action.allowNextDay===true,actionIndex,original:originalTasks.get(before.id)||before}));
              currentTasks.set(before.id,before);working.tasks.push(before);continue;
            }
            throw Error(`「${before.title}」无法放入目标日期，连续空档不足，请核对课表或时段`);
          }
        }
      }
      if(!after){
        currentTasks.set(before.id,before);working.tasks.push(before);continue;
      }
      currentTasks.set(before.id,after);working.tasks.push(after);
    }
  }
  for(const [rawId,patch] of Object.entries(overrides)){
    const id=Number(rawId),current=currentTasks.get(id);
    if(!current)throw Error('待编辑的任务已不存在，请重新核对预览');
    working={...working,tasks:working.tasks.filter(task=>task.id!==id)};
    const after=applyOverrideTask(current,patch,working,now);
    currentTasks.set(id,after);working.tasks.push(after);if(!order.includes(id))order.push(id);
  }
  const changes=[];
  for(const id of order){
    const before=baseline.get(id),after=currentTasks.get(id);
    if(before&&after&&!sameRecord(before,after))changes.push({id,before:copy(before),after:copy(after)});
  }
  const changedIds=new Set(changes.map(change=>change.id));
  for(const task of working.tasks){if(changedIds.has(task.id)||(task.dependsOn||[]).some(id=>changedIds.has(id))){const invalid=taskConstraintError(task,working.tasks);if(invalid)throw Error(invalid);}}
  const matchedIds=new Set(order),conflictIds=new Set(conflicts.map(conflict=>conflict.taskId));
  const counts={matched:matchedIds.size,changed:changedIds.size,unchanged:[...matchedIds].filter(id=>!changedIds.has(id)&&!conflictIds.has(id)).length,skipped:0,conflicts:conflicts.length};
  return copy({reply,actions,changes,timetable,baseScheduleVersion:scheduleVersion(state),conflicts,counts,skipped:[],...(Object.keys(choices).length?{selectedChoices:copy(choices)}:{}),...(Object.keys(overrides).length?{overrides:copy(overrides)}:{})});
}

function summarizeTaskMovePreview(preview,autoShifted=false){
  const dayGroups=new Map();
  for(const change of preview.changes){const day=change.after.due;if(!dayGroups.has(day))dayGroups.set(day,[]);dayGroups.get(day).push(change.after.title);}
  const schedule=[...dayGroups].map(([day,titles])=>`${day}：${titles.join('、')}`).join('\n');
  const reply=preview.changes.length
    ?`本机已按实际空档核算，共调整 ${preview.changes.length} 项任务：\n${schedule}\n以上只是预览，尚未保存；确认后才会执行。`
    :'这些任务已处于可用安排中，无需改期；本次没有待保存的变更。';
  return {...preview,reply,...(autoShifted?{autoShifted:true}:{})};
}

function conflictReply(preview){
 const conflicts=preview.conflicts||[],short=conflicts.filter(conflict=>!(conflict.candidates||[]).length).length;
 return `发现 ${conflicts.length} 项时间冲突，尚未修改任何安排。${short?`其中 ${short} 项在允许的范围内没有可用候选时段。`:''}请查看冲突原因并点选候选时段后重新核对；确认前不会覆盖课表或已有安排。`;
}

// Resolve model-selected ranges once. Confirmation replays only the exact IDs shown.
function rollingPreview(state,action,now){
 const plan=buildRollingPlan(state,{startDate:action.startDate,now});
 const changes=plan.changes.filter(c=>c.changed).map(c=>({...c,id:c.taskId}));
 const notes=[...plan.changes.filter(c=>!c.changed),...plan.skipped].map(c=>c.title+' · '+c.reason);
 return {actions:[{type:'rolling_plan',startDate:plan.range.startDate}],reply:[plan.summary,...notes].join('\n'),
   rolling:{kind:plan.kind,version:plan.version,range:plan.range,changes:plan.changes},changes,
   baseScheduleVersion:scheduleVersion(state)};
}

export function previewAgentSchedule(state,parsed,learning,now=new Date(),options={}){
  const normalized=parseAssistantAnswer(JSON.stringify(parsed));
  if(normalized.actions[0]?.type==='rolling_plan'){
    if(!learning?.scope?.recordsComplete)throw Error('复盘需要完整任务资料');
    return rollingPreview(state,normalized.actions[0],now);
  }
  if(normalized.draft?.mode==='revise'){
    const pending=options.pendingDraft;
    if(!pending||pending.kind!=='schedule')throw Error('当前没有可继续的安排草稿，不能按草稿续改；请先提出具体调整，或说明要新建的内容');
    if(normalized.actions.some(action=>action.nearestSlot!==undefined))throw Error('从草稿续改时请使用明确的目标日期；需要重新寻找最近空档时请先说明新的完整调整');
    const overlay=applyDraftOverlay(state,pending,normalized.draft.retain);
    const scope=revisionResolutionLearning(learning,overlay.state);
    const actions=resolveScheduleActions(normalized,scope,{tasks:scope.tasks});
    if(actions.some(item=>item.ids?.some(id=>!scope.tasks.some(task=>task.id===id))))throw Error('任务不在当前草稿或本轮资料范围');
    const draftIds=new Set((pending.changes||[]).map(change=>change.id));
    // Explicit IDs may only narrow the existing draft. A structured selector is
    // the model's declared, reviewable scope and may intentionally add a new
    // subject/day range after the user changes their mind.
    const explicitOutside=actions.flatMap((action,index)=>normalized.actions[index]?.selector===undefined&&Array.isArray(action.ids)?action.ids:[]).filter(id=>!draftIds.has(id));
    if(explicitOutside.length)throw Error('草稿续改用显式 ID 不能加入当前草稿之外的任务；如需加入其他任务，请使用结构化 selector，或省略 draft 用完整替换预览');
    const result=previewAssistantActions(overlay.state,{reply:normalized.reply,actions},now,{choices:options.choices||{},originalTasks:new Map(state.tasks.map(task=>[task.id,task]))});
    if(result.conflicts?.length)result.reply=conflictReply(result);
    return revisionProposal(state,pending,normalized,overlay,result);
  }
  const actions=resolveScheduleActions(normalized,learning);
  if(actions.some(item=>item.ids?.some(id=>!learning.tasks.some(task=>task.id===id))))throw Error('任务不在本轮资料范围');
  const allowSearch=normalized.actions[0]?.nearestSlot===true||learning.scope?.nearestMove===true&&actions[0]?.ids?.length>1;
  const preview=previewAssistantActionsInNearestSlots(state,{reply:normalized.reply,actions},now,{allowSearch,choices:options.choices||{}});
  if(preview.conflicts?.length){preview.reply=conflictReply(preview);return preview;}
  if(actions.length&&actions.every(a=>a.type==='edit_times'))preview.reply=preview.changes.length
    ?'将调整 '+preview.changes.length+' 项任务的时段，日期不变。请核对清单，确认后才会保存。'
    :'所选任务的时段无需调整。';
  return preview;
}

export function previewAssistantActionsInNearestSlots(state,response,now=new Date(),{allowSearch=false,choices={}}={}){
  const parsed=parseAssistantAnswer(JSON.stringify(response)),action=parsed.actions[0];
  if(parsed.actions.length!==1||action?.type!=='move_tasks')return previewAssistantActions(state,response,now,{choices});
  if(!allowSearch)return summarizeTaskMovePreview(previewAssistantActions(state,response,now,{choices}));
  if(!Array.isArray(action.ids)||!action.ids.length)return previewAssistantActions(state,response,now,{choices});
  const originalMap=Array.isArray(action.dateMap)?action.dateMap:action.ids.map(id=>({id,date:action.date}));
  if(new Set(originalMap.map(item=>item?.id)).size!==action.ids.length||originalMap.length!==action.ids.length||originalMap.some(item=>!item||!action.ids.includes(item.id)||!canonicalDate(item.date)))throw Error('逐项改期日期无效，无法继续寻找空档');
  if(action.ids.length>365||new Set(action.ids).size!==action.ids.length)throw Error('请选择 1–365 项不重复的任务');
  checkMoveWindow(action.timeWindow);
  const byId=new Map(state.tasks.map(task=>[task.id,task])),targets=new Map(originalMap.map(item=>[item.id,item.date]));
  const working={...state,tasks:state.tasks.filter(task=>!targets.has(task.id))};
  const records=action.ids.map(id=>{
    const task=byId.get(id);
    checkMovable(state,task);
    const source=(task.scheduleBlocks||[]).map(block=>block.date).filter(canonicalDate).sort()[0]||task.due;
    return {id,task,source,dependsOn:task.dependsOn,deadline:moveDeadline(state,task),desired:targets.get(id)};
  }).sort((a,b)=>a.source.localeCompare(b.source)||a.id-b.id);
  const groups=[];for(const record of records){const group=groups.at(-1);if(!group||group[0].source!==record.source)groups.push([record]);else group.push(record);}
  let cursor=localDay(now);const dateMap=[];
  for(const group of groups){
    // Preserve original days, but put prerequisites before their dependents within a day.
    const {ordered,pending}=orderByDependencies(group,(a,b)=>a.id-b.id);
    if(pending.length)throw Error('任务依赖存在循环，请先修正前置任务');
    const desired=group.map(item=>item.desired).sort()[0],start=desired>cursor?desired:cursor;
    const checkpoint=working.tasks.length;
    let placed=false;
    for(let offset=0;offset<366;offset++){
      const date=shiftDay(start,offset);
      working.tasks.length=checkpoint;
      for(const {task,deadline} of ordered){
        if(deadline&&date>deadline)throw Error('「'+task.title+'」在截止日期前找不到连续空档');
        const after=placeOnDay(working,task,date,now,action.timeWindow,deadline);
        if(!after||taskConstraintError(after,working.tasks))break;
        working.tasks.push(after);
      }
      if(working.tasks.length===checkpoint+group.length){
        dateMap.push(...ordered.map(({id})=>({id,date})));cursor=shiftDay(date,1);placed=true;break;
      }
    }
    if(!placed)throw Error('「'+group[0].task.title+'」所在任务组找不到空档，请检查课表、前置任务和时段。');
  }
  const adjusted={...action,ids:dateMap.map(item=>item.id),dateMap},changed=dateMap.some(item=>item.date!==targets.get(item.id));
  const preview=previewAssistantActions(state,{...parsed,...(changed?{reply:`${parsed.reply}\n\n本机已按原日期分组、目标日期递增和最近可用时段重新核对这份预览。`}:{}),actions:[adjusted]},now,{choices});
  return summarizeTaskMovePreview(preview,changed);
}

export function requestsNearestSlotSearch(request=''){
  const text=String(request);
  if(/(?:移到|挪到|改到|放到|安排到|顺延到)\s*(?:20\d{2}年)?\d{1,2}[月./-]\d{1,2}日?/.test(text))return false;
  return /最近|空闲|空档|有空|可用时段/.test(text);
}

export function completeExplicitTaskSelection(state,response,request='',history=[],learning,now=new Date()){
  const range=learning?.scope?.taskRange;
  if(!range||!requestsNearestSlotSearch(request)||/(继续调整下列待确认草稿|草稿参数|本轮修改)/.test(request))return response;
  const statements=[...(history||[]).filter(item=>item?.role==='user').map(item=>String(item.content||'')),String(request)].slice(-12);
  let selectedSubjects=null,excludedSubjects=[];
  for(const statement of [...statements].reverse()){
    const included=[],excluded=[];
    for(const clause of statement.split(/[，,。；;\n]+/).map(value=>value.trim()).filter(Boolean)){
      const names=subjectsInLearningRequest(state,clause);
      if(/留着|不动|不安排|不要|别动|先不|暂时不|暂不/.test(clause))excluded.push(...names);
      else if(/安排|处理|先做|优先|排上|调整|改期|顺延|开始/.test(clause))included.push(...names);
    }
    if(included.length&&excluded.length){selectedSubjects=[...new Set(included)].filter(name=>!excluded.includes(name));excludedSubjects=[...new Set(excluded)];break;}
  }
  if(!selectedSubjects?.length)return response;
  const parsed=parseAssistantAnswer(JSON.stringify(response));
  if(parsed.actions.length!==1||parsed.actions[0]?.type!=='move_tasks')return response;
  const action=parsed.actions[0],start=range.start,end=range.end;
  const eligible=(learning.tasks||[]).filter(task=>{
    if(!selectedSubjects.includes(task.subject)||excludedSubjects.includes(task.subject)||task.done||task.canMove===false||['paused','skipped','done'].includes(task.status))return false;
    const actual=state.tasks.find(item=>item.id===task.id);if(!actual||!isTaskActive(actual)||progressed(state,actual))return false;
    const blocks=taskBlocks(actual);return blocks.length?blocks.some(block=>block.date>=start&&block.date<=end):actual.due>=start&&actual.due<=end;
  }).map(task=>state.tasks.find(item=>item.id===task.id)).sort((a,b)=>{
    const source=task=>taskBlocks(task).map(block=>block.date).sort()[0]||task.due;
    return source(a).localeCompare(source(b))||a.id-b.id;
  });
  if(!eligible.length)return response;
  const expected=eligible.map(task=>task.id),expectedSet=new Set(expected),oldIds=action.ids||[];
  const oldMap=new Map((Array.isArray(action.dateMap)?action.dateMap:oldIds.map(id=>({id,date:action.date}))).filter(item=>item&&expectedSet.has(item.id)&&canonicalDate(item.date)).map(item=>[item.id,item.date]));
  const source=task=>taskBlocks(task).map(block=>block.date).sort()[0]||task.due;
  const dateMap=eligible.map(task=>{
    const sameSource=eligible.find(other=>other.id!==task.id&&source(other)===source(task)&&oldMap.has(other.id));
    return {id:task.id,date:oldMap.get(task.id)||oldMap.get(sameSource?.id)||action.date||localDay(now)};
  });
  const counts=selectedSubjects.map(subject=>`${subject}${eligible.filter(task=>task.subject===subject).length}项`).join('、');
  const reply=`按 ${start} 至 ${end} 的日期范围和你选择的科目，本机核对到 ${eligible.length} 项可调整任务（${counts}）。其他科目、已完成、有学习记录及范围外任务保持不动。以下为最近空档预览，尚未保存；你可以继续修改预览后再确认。`;
  return {...parsed,reply,actions:[{...action,ids:expected,dateMap}]};
}

// Schedule drafts may carry an unconfirmed overlay (baseChanges). Recompute
// against the latest original data so confirmation still compares to the
// committed snapshot, never to the previous preview.
export function revalidateAssistantProposal(state,proposal,now=new Date()){
  if(proposal.rolling)return rollingPreview(state,proposal.actions[0],now);
  let fresh;
  if(!Object.hasOwn(proposal,'baseChanges'))fresh=previewAssistantActions(state,{reply:proposal.reply,actions:proposal.actions},now,{choices:proposal.selectedChoices||{},overrides:proposal.overrides||{}});
  else{
    const pendingDraft={kind:'schedule',changes:proposal.baseChanges,timetable:proposal.baseTimetable||null};
    const overlay=applyDraftOverlay(state,pendingDraft,proposal.draft?.retain);
    const result=previewAssistantActions(overlay.state,{reply:proposal.reply,actions:proposal.actions||[]},now,{choices:proposal.selectedChoices||{},overrides:proposal.overrides||{},originalTasks:new Map(state.tasks.map(task=>[task.id,task]))});
    fresh=revisionProposal(state,pendingDraft,{reply:proposal.reply,actions:proposal.actions||[],draft:proposal.draft},overlay,result);
  }
  if(Object.hasOwn(proposal,'conflicts')&&!fresh.conflicts)fresh.conflicts=[];
  return fresh;
}

export function selectScheduleConflictCandidate(state,proposal,conflictIndex,candidate,now=new Date()){
  const conflict=proposal?.conflicts?.[conflictIndex];
  if(!conflict)throw Error('冲突条目已变化，请重新核对预览');
  if(!candidate||typeof candidate!=='object'||!canonicalDate(candidate.date)||toMinute(candidate.start)===null||toMinute(candidate.end)===null||candidate.start>=candidate.end)throw Error('候选时段无效，请重新选择');
  const key=`${conflict.actionIndex}:${conflict.taskId}`;
  const choices={...copy(proposal.selectedChoices||{}),[key]:{date:candidate.date,start:candidate.start,end:candidate.end,...(candidate.blockId||conflict.blockId?{blockId:candidate.blockId||conflict.blockId}:{})}};
  let fresh;
  if(Object.hasOwn(proposal,'baseChanges')){
    const pendingDraft={kind:'schedule',changes:proposal.baseChanges,timetable:proposal.baseTimetable||null};
    const overlay=applyDraftOverlay(state,pendingDraft,proposal.draft?.retain);
    const result=previewAssistantActions(overlay.state,{reply:proposal.reply,actions:proposal.actions||[]},now,{choices,overrides:proposal.overrides||{},originalTasks:new Map(state.tasks.map(task=>[task.id,task]))});
    fresh=revisionProposal(state,pendingDraft,{reply:proposal.reply,actions:proposal.actions||[],draft:proposal.draft},overlay,result);
  }else{
    fresh=previewAssistantActions(state,{reply:proposal.reply,actions:proposal.actions},now,{choices,overrides:proposal.overrides||{}});
  }
  if(!fresh.conflicts)fresh.conflicts=[];
  if(fresh.conflicts?.length)fresh.reply=conflictReply(fresh);
  else fresh.reply='已按所选候选时段重新核对，请确认下方预览；尚未保存。';
  return fresh;
}

export function refineScheduleSelection(state,proposal,selectedIds,now=new Date()){
  if(!Array.isArray(selectedIds)||selectedIds.some(id=>!Number.isSafeInteger(id)||id<=0))throw Error('勾选的任务范围无效');
  const allowed=new Set((proposal.changes||[]).map(change=>change.id));
  const chosen=new Set(selectedIds);
  if([...chosen].some(id=>!allowed.has(id)))throw Error('勾选的任务已经变化，请重新核对预览');
  const keep=new Set([...chosen,...(proposal.conflicts||[]).map(conflict=>conflict.taskId)]);
  const actions=[],indexMap=new Map();
  for(const [oldIndex,action] of (proposal.actions||[]).entries()){
    if(action.type==='update_timetable'||action.type==='save_user_preference'){indexMap.set(oldIndex,actions.length);actions.push(copy(action));continue;}
    if(!Array.isArray(action.ids))throw Error('该预览不能按任务勾选');
    const ids=action.ids.filter(id=>keep.has(id));if(!ids.length)continue;
    const next={...copy(action),ids};
    if(Array.isArray(action.dateMap))next.dateMap=action.dateMap.filter(item=>keep.has(item.id));
    indexMap.set(oldIndex,actions.length);actions.push(next);
  }
  const choices={};
  for(const [key,value] of Object.entries(proposal.selectedChoices||{})){
    const [oldIndex,taskId]=key.split(':');const index=indexMap.get(Number(oldIndex));
    if(index!==undefined&&keep.has(Number(taskId)))choices[`${index}:${taskId}`]=value;
  }
  const overrides={};
  for(const [rawId,patch] of Object.entries(proposal.overrides||{}))if(keep.has(Number(rawId)))overrides[rawId]=copy(patch);
  let fresh;
  if(Object.hasOwn(proposal,'baseChanges')){
    const pending={kind:'schedule',changes:(proposal.baseChanges||[]).filter(change=>keep.has(change.id)),timetable:proposal.baseTimetable||null};
    const overlay=applyDraftOverlay(state,pending,undefined);
    const result=previewAssistantActions(overlay.state,{reply:proposal.reply,actions},now,{choices,overrides,originalTasks:new Map(state.tasks.map(task=>[task.id,task]))});
    fresh=revisionProposal(state,pending,{reply:proposal.reply,actions,draft:{mode:'revise'}},overlay,result);
  }else{
    fresh=previewAssistantActions(state,{reply:proposal.reply,actions},now,{choices,overrides});
  }
  if(!fresh.conflicts)fresh.conflicts=[];
  fresh.reply=fresh.conflicts.length?conflictReply(fresh):(fresh.changes.length?`已按勾选重新核对，保留 ${fresh.changes.length} 项变更；确认后才会保存。`:'已取消全部待保存的变更。');
  return fresh;
}

export function overrideScheduleChange(state,proposal,taskId,patch,now=new Date()){
  if(!Number.isSafeInteger(taskId)||taskId<=0)throw Error('待编辑的任务无效');
  if(!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(key=>!['date','start','end','blocks'].includes(key)))throw Error('编辑内容只支持日期、开始时间和结束时间');
  const change=(proposal.changes||[]).find(item=>item.id===taskId);
  if(!change)throw Error('该任务已不在待确认清单中');
  const base={date:change.after.due,start:change.after.start||'',end:change.after.end||''};
  const overrides={...(proposal.overrides||{}),[taskId]:{...base,...patch}};
  let fresh;
  if(Object.hasOwn(proposal,'baseChanges')){
    const pending={kind:'schedule',changes:proposal.baseChanges,timetable:proposal.baseTimetable||null};
    const overlay=applyDraftOverlay(state,pending,proposal.draft?.retain);
    const result=previewAssistantActions(overlay.state,{reply:proposal.reply,actions:proposal.actions||[]},now,{choices:proposal.selectedChoices||{},overrides,originalTasks:new Map(state.tasks.map(task=>[task.id,task]))});
    fresh=revisionProposal(state,pending,{reply:proposal.reply,actions:proposal.actions||[],draft:proposal.draft},overlay,result);
  }else{
    fresh=previewAssistantActions(state,{reply:proposal.reply,actions:proposal.actions},now,{choices:proposal.selectedChoices||{},overrides});
  }
  if(!fresh.conflicts)fresh.conflicts=[];
  fresh.reply=fresh.conflicts.length?conflictReply(fresh):'已按编辑后的时间重新核对，请确认下方预览；尚未保存。';
  return fresh;
}

export function applyAssistantActions(state,proposal,now=new Date()){
  let fresh;try{fresh=revalidateAssistantProposal(state,proposal,now);}catch{throw Error('任务、课表或可用时间已经变化，请重新查看预览');}
  const {autoShifted,...expected}=proposal;
  if(!sameRecord(fresh,expected))throw Error('任务、课表或可用时间已经变化，请重新查看预览');
  if(fresh.conflicts?.length)throw Error('仍有时间冲突未选择候选时段，尚未修改任何安排');
  if(fresh.rolling)return {tasks:applyRollingPlan(state,fresh.rolling,{now}).tasks};
  if(fresh.preferences)return {settings:patchPreferences(state.settings,fresh.preferences.after)};
  const changes=new Map(fresh.changes.map(c=>[c.id,c.after]));
  return {tasks:state.tasks.map(t=>changes.get(t.id)||t),...(fresh.timetable?{settings:{...state.settings,studyTimetable:fresh.timetable.after}}:{}),...(fresh.changes.length?{selectedDate:fresh.changes[0].after.due,mode:'fixed'}:{})};
}

export function undoAssistantActions(state,proposal){
  if(proposal.rolling){
    const {tasks,restored,kept}=undoRollingPlan(state,proposal.rolling);
    return {updates:{tasks},restored,kept};
  }
  if(proposal.preferences){const entries=Object.entries(proposal.preferences.after);if(entries.some(([key,value])=>preferenceValue(state.settings,key)!==value))return {updates:{},restored:0,kept:1};return {updates:{settings:patchPreferences(state.settings,proposal.preferences.before)},restored:1,kept:0};}

  const changes=new Map(proposal.changes.map(c=>[c.id,c]));
  const candidates=new Set(proposal.changes.filter(c=>{const t=state.tasks.find(t=>t.id===c.id);return t&&!progressed(state,t)&&sameRecord(t,c.after);}).map(c=>c.id));
  const blocked=(t,table)=>{
    if(t.scheduleBlocks?.length)return taskBlocks(t).some(b=>blocked({...t,scheduleBlocks:undefined,due:b.date,start:b.start,end:b.end},table));
    if(!t.start||!t.end)return false;
    if((state.events||[]).some(event=>!event.done&&event.date===t.due&&event.time>=t.start&&event.time<t.end))return true;
    const windows=table?.windows||[];
    if(windows.some(w=>w.kind==='busy'&&timetableOccursOn(w,t.due)&&t.start<w.end&&t.end>w.start))return true;
    const study=windows.filter(w=>w.kind==='study'&&(!w.weekPattern||(w.termStart<=t.due&&t.due<=w.termEnd)));
    if(!study.length)return false;
    const merged=[];
    for(const w of study.filter(w=>timetableOccursOn(w,t.due)).sort((a,b)=>a.start.localeCompare(b.start))){const last=merged.at(-1);if(last&&w.start<=last.end)last.end=last.end>w.end?last.end:w.end;else merged.push({...w});}
    return !merged.some(w=>t.start>=w.start&&t.end<=w.end);
  };
  const restoredTable=proposal.timetable?proposal.timetable.before:state.settings?.studyTimetable;
  let tasks;
  // Evaluate the whole batch, so swapping slots can be undone without false conflicts.
  for(let i=0;i<=proposal.changes.length;i++){
    tasks=state.tasks.map(t=>candidates.has(t.id)?copy(changes.get(t.id).before):t);
    const unsafe=tasks.filter(t=>candidates.has(t.id)&&(detectConflict(t,tasks.filter(other=>other.id!==t.id))||blocked(t,restoredTable)));
    if(!unsafe.length)break;
    unsafe.forEach(t=>candidates.delete(t.id));
  }
  let restored=candidates.size,kept=proposal.changes.length-restored,settings=state.settings;
  if(proposal.timetable){
    if(kept||!sameRecord(settings.studyTimetable||null,proposal.timetable.after)||tasks.some(t=>blocked(t,restoredTable)&&!blocked(t,settings.studyTimetable)))return {updates:{},restored:0,kept:proposal.changes.length+1};
    settings={...settings};
    if(proposal.timetable.before===null)delete settings.studyTimetable;
    else settings.studyTimetable=copy(proposal.timetable.before);
    restored++;
  }
  return {updates:{tasks,...(proposal.timetable?{settings}:{})},restored,kept};
}
