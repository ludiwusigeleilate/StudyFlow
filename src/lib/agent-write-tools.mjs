import {normalizeTaskSchedule,taskBlocks,isTaskActive,taskTimingState} from './task-schedule.mjs';
import {createTaskInstances,validateTaskFields,toMinute,localDay,detectConflict} from './planner.mjs';
import {dependencyError,taskConstraintError} from './task-constraints.mjs';
import {dayCapacity,freeSlots,validateScheduleCapacity} from './schedule-capacity.mjs';
import {scheduleVersion} from './plan-history.mjs';
import {previewAssistantActions,applyAssistantActions} from './assistant-actions.mjs';
import {canonicalDate} from './growth-contract.mjs';

export const WRITE_TOOLS=Object.freeze(['delete_overdue_tasks','task_batch','create_task','create_task_series','update_task','update_task_status','apply_schedule_changes','start_study_session','finish_study_session','create_reminder','save_user_preference']);
const object=(properties,required=[])=>({type:'object',additionalProperties:false,properties,required});
const id={type:'integer',minimum:1},date={type:'string',format:'date'},clock={type:'string',pattern:'^$|^([01]\\d|2[0-3]):[0-5]\\d$'};
const values={title:{type:'string',minLength:1,maxLength:60},category:{enum:['learning','work','life']},subject:{type:'string',maxLength:32},minutes:{type:'integer',minimum:5,maximum:600},priority:{enum:['高','中','低']},due:date,start:clock,end:clock,description:{type:'string',maxLength:4000},deadline:date,dependsOn:{type:'array',items:id,maxItems:30,uniqueItems:true},remainingMinutes:{type:'integer',minimum:0,maximum:600},completionCriteria:{type:'string',maxLength:500},scheduleBlocks:{type:'array',maxItems:30,items:object({id:{type:'string',maxLength:80},date,start:clock,end:clock},['date','start','end'])}};
const seriesValues=object(values,['title','minutes','priority','due']);
const preferences=object({planningBufferPercent:{type:'integer',minimum:0,maximum:40},studyPreference:{type:'string',maxLength:800}});
const ids={type:'array',items:id,minItems:1,maxItems:100,uniqueItems:true};
const timeWindow=object({start:clock,end:clock},['start','end']);
const action={oneOf:[object({type:{const:'edit_times'},ids:{...ids,maxItems:365},mode:{enum:['clear','set','shift']},start:clock,end:clock,offsetMinutes:{type:'integer'}},['type','ids','mode']),object({type:{const:'move_tasks'},ids,date,timeWindow},['type','ids','date']),object({type:{const:'replan'},ids,startDate:date,endDate:date,timeWindow},['type','ids','startDate','endDate']),object({type:{const:'save_user_preference'},values:preferences},['type','values']),object({type:{const:'update_timetable'},mode:{enum:['merge','replace']},windows:{type:'array',minItems:1,maxItems:30,items:object({label:{type:'string',maxLength:40},kind:{enum:['study','busy']},weekdays:{type:'array',items:{type:'integer',minimum:0,maximum:6},minItems:1,maxItems:7,uniqueItems:true},start:clock,end:clock,weekPattern:{enum:['weekly','odd','even']},termStart:date,termEnd:date},['label','kind','weekdays','start','end'])}},['type','mode','windows'])]};
export const WRITE_TOOL_SCHEMAS=Object.freeze({
 delete_overdue_tasks:object({subject:{type:'string',minLength:1,maxLength:32}}),
 task_batch:object({actions:{type:'array',items:action,minItems:1,maxItems:12},items:{type:'array',items:object(values,['title','minutes','priority','due']),minItems:1,maxItems:30}},['actions','items']),
 create_task:object({values:object(values,['title','minutes','priority','due'])},['values']),
 create_task_series:{...object({values:seriesValues,items:{type:'array',minItems:1,maxItems:30,items:seriesValues},rule:{enum:['daily','weekdays','weekly']},count:{type:'integer',minimum:2,maximum:365}},['rule','count']),oneOf:[{required:['values']},{required:['items']}]},
 update_task:object({taskId:id,values:object(values)},['taskId','values']),
 update_task_status:{...object({taskId:id,done:{type:'boolean'},status:{enum:['pending','paused','skipped','done']}},['taskId']),oneOf:[{required:['done'],not:{required:['status']}},{required:['status'],not:{required:['done']}}]},
 apply_schedule_changes:object({actions:{type:'array',items:action,minItems:1,maxItems:12}},['actions']),
 start_study_session:object({taskId:id},['taskId']),finish_study_session:object({taskId:id},['taskId']),
 create_reminder:object({taskId:id,minutesBefore:{type:'integer',minimum:0,maximum:1440}},['taskId','minutesBefore']),
 save_user_preference:object({values:preferences},['values']),
});
const clone=value=>JSON.parse(JSON.stringify(value));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fields=['title','category','subject','minutes','priority','due','start','end','description','deadline','dependsOn','remainingMinutes','completionCriteria','scheduleBlocks'];
function whitelist(value,keys){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!keys.includes(key)))throw Error('工具参数不符合白名单');}
function guard(request,options){whitelist(request,['name','args','requestId','idempotencyKey','workspaceId']);if(!WRITE_TOOLS.includes(request.name))throw Error('未注册的写入工具');if(typeof request.requestId!=='string'||! /^[a-zA-Z0-9_-]{1,100}$/.test(request.requestId))throw Error('请求标识无效');if(typeof request.idempotencyKey!=='string'||! /^[a-zA-Z0-9_-]{1,100}$/.test(request.idempotencyKey))throw Error('幂等标识无效');if(!options.workspaceId||request.workspaceId!==options.workspaceId)throw Error('工作区已经变化');}
function taskFor(state,id){if(!Number.isSafeInteger(id)||id<=0)throw Error('任务标识无效');const task=state.tasks.find(item=>item.id===id);if(!task)throw Error('任务不存在');return task;}
function blockId(request,index){
 const source=`${request.workspaceId}:${request.idempotencyKey}:${request.requestId}:${index}`;
 let hash=144066263297769815596495629667062367629n;
 for(const char of source)hash=BigInt.asUintN(128,(hash^BigInt(char.charCodeAt(0)))*309485009821345068724781371n);
 const hex=hash.toString(16).padStart(32,'0');return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-8${hex.slice(17,20)}-${hex.slice(20)}`;
}
function protectedTask(state,task){return task.locked||task.done||task.actual>0||task.checklist?.some(item=>item.done)||(state.sessions||[]).some(item=>item.taskId===task.id)||(state.focusDraft?.taskId===task.id&&state.focusDraft.status!=='idle');}
function validateTasks(state,tasks,candidate,now){
 const invalid=validateTaskFields(candidate)||dependencyError(candidate,tasks);if(invalid)throw Error(invalid);
 for(const task of tasks)if(task.id===candidate.id||(task.dependsOn||[]).includes(candidate.id)){const error=taskConstraintError(task,tasks);if(error)throw Error(error);}
 const deadline=[candidate.deadline,state.settings?.examToolsEnabled?state.examDate:'',(state.goals||[]).find(goal=>goal.id===candidate.goalId)?.deadline].filter(Boolean).sort()[0];if(deadline&&candidate.due>deadline)throw Error('安排超过目标截止日期');
 if([candidate.due,...taskBlocks(candidate).map(b=>b.date)].some(date=>deadline&&date>deadline))throw Error('安排超过目标截止日期');
 if(!isTaskActive(candidate))return;
 if(taskBlocks(candidate).some(block=>state.tasks.some(task=>task.id!==candidate.id&&taskBlocks(task).some(other=>other.id===block.id))))throw Error('时段标识与已有任务重复');
 if(candidate.due<localDay(now))throw Error('安排日期不能早于今天');
 if(taskBlocks(candidate).length>1){const conflict=taskBlocks(candidate).some(block=>state.tasks.some(task=>task.id!==candidate.id&&(isTaskActive(task)||task.done)&&taskBlocks(task).some(other=>other.date===block.date&&other.start<block.end&&block.start<other.end)));if(conflict)throw Error('学习时段与已有安排冲突');const error=validateScheduleCapacity(state,candidate);if(error)throw Error(error);return;}
 const day=dayCapacity(state,candidate.due,{excludeTaskIds:[candidate.id]},now);if(day.remaining<candidate.minutes)throw Error('超过每日学习容量');
 const slots=freeSlots(day,{breakMinutes:0,minMinutes:candidate.minutes});if(candidate.start? !slots.some(([a,b])=>a<=toMinute(candidate.start)&&b>=toMinute(candidate.end)):!slots.length)throw Error('任务无法排入可用时段');
}
// Stable across preview and confirmation, even when a deleted task's ID
// is still used by history, reminders or a textbook chapter.
function nextTaskId(state){
 let max=0;
 const reserve=id=>{if(Number.isSafeInteger(id))max=Math.max(max,id);};
 for(const task of state.tasks)reserve(task.id);
 for(const session of state.sessions||[])reserve(session.taskId);
 for(const reminder of state.settings?.taskReminders||[])reserve(reminder.taskId);
 for(const course of state.settings?.learningProfile?.courses||[]){
  for(const book of course.books||[])for(const link of book.chapterTasks||[])reserve(link.taskId);
 }
 reserve(state.focusDraft?.taskId);
 return max+1;
}
function previewSeries(state,request,now){
 const {args}=request;
 whitelist(args,['values','items','count','rule']);
 const items=Object.hasOwn(args,'items')?args.items:[args.values];
 if(Object.hasOwn(args,'items')&&Object.hasOwn(args,'values')||!Array.isArray(items)||!items.length||items.length>30)throw Error('请提供 1–30 组重复任务');
 if(!['daily','weekdays','weekly'].includes(args.rule)||!Number.isInteger(args.count)||args.count<2||items.length*args.count>365)throw Error('重复规则或次数无效，每批最多 365 项任务');
 const tasks=[...state.tasks],created=[];
 let id=nextTaskId(state);
 if(!Number.isSafeInteger(id+items.length*args.count-1))throw Error('任务标识已达上限');
 for(const [index,values] of items.entries()){
  whitelist(values,fields);
  if(values.completionCriteria!==undefined&&(typeof values.completionCriteria!=='string'||values.completionCriteria.length>500))throw Error('完成标准最多500字');
  if(values.scheduleBlocks!==undefined)throw Error('重复任务请用开始和结束时间，每个时段单列一组');
  const result=createTaskInstances(tasks,values,args.rule,args.count);
  if(result.error)throw Error(result.error);
  const seriesId='series-'+request.idempotencyKey+(index?'-'+index:'');
  for(const item of result.created){
   const task={...item,id:id++,seriesId};
   tasks.push(task);created.push(task);
  }
 }
 const next={...state,tasks};
 for(const task of created)validateTasks(next,tasks,task,now);
 created.sort((a,b)=>a.due.localeCompare(b.due)||(a.start||'99').localeCompare(b.start||'99'));
 return [...state.tasks,...created];
}
function previewOverdueDeletion(state,request,now){
 const {args}=request,today=localDay(now);
 whitelist(args,['subject']);
 if(args.subject!==undefined&&(typeof args.subject!=='string'||!args.subject.trim()||args.subject.length>32))throw Error('请提供有效的科目名称');
 const selected=new Set(),skipped=[],keep=[];
 for(const task of state.tasks){
  if(taskTimingState(task,today)!=='overdue'||args.subject&&task.subject!==args.subject){keep.push(task);continue;}
  const reason=task.locked?'已锁定':state.focusDraft?.taskId===task.id&&state.focusDraft.status!=='idle'?'专注中':'';
  if(reason){skipped.push({id:task.id,title:task.title,reason});keep.push(task);}
  else selected.add(task.id);
 }
 // Protect the complete prerequisite chain of every retained task.
 const byId=new Map(state.tasks.map(task=>[task.id,task]));
 for(const task of keep)for(const id of task.dependsOn||[]){
  if(!selected.delete(id))continue;
  const before=byId.get(id);
  skipped.push({id,title:before.title,reason:'其他任务仍依赖它'});keep.push(before);
 }
 const changes=[];
 state.tasks.forEach((before,index)=>{if(selected.has(before.id))changes.push({id:before.id,index,before,after:null});});
 const reminders=(state.settings?.taskReminders||[]).filter(r=>selected.has(r.taskId));
 return clone({request,today,baseScheduleVersion:scheduleVersion(state),changes,skipped,reminders,updates:{},
  counts:{matched:changes.length+skipped.length,changed:changes.length,skipped:skipped.length,unchanged:0,conflicts:0}});
}

export function previewWriteTool(state,request,options={}){
 guard(request,options);const now=options.now||new Date(),args=request.args;let updates={},focusAction=null;
 if(request.name==='delete_overdue_tasks')return previewOverdueDeletion(state,request,now);
 if(request.name==='task_batch'){
  whitelist(args,['actions','items']);
  if(!Array.isArray(args.items)||!args.items.length||args.items.length>30||!Array.isArray(args.actions)||!args.actions.length||args.actions.length>12||args.actions.some(a=>!['move_tasks','edit_times','replan'].includes(a.type)))throw Error('请提供改期动作和新增任务');
  const schedule=previewWriteTool(state,{...request,name:'apply_schedule_changes',args:{actions:args.actions}},options);
  let tasks=schedule.updates.tasks;
  for(const values of args.items){
    const created=previewWriteTool({...state,tasks},{...request,name:'create_task',args:{values}},options);
    tasks=created.updates.tasks;
    const item=tasks.at(-1);
    if(taskBlocks(item).some(b=>state.events?.some(e=>!e.done&&e.date===b.date&&e.time>=b.start&&e.time<b.end)))throw Error('新增任务与事件冲突');
  }
  updates={tasks};
 }
 else if(request.name==='create_task_series')updates={tasks:previewSeries(state,request,now)};
 else if(request.name==='create_task'||request.name==='update_task'){
  const editing=request.name==='update_task';whitelist(args,editing?['taskId','values']:['values']);whitelist(args.values,fields);
  if(args.values.completionCriteria!==undefined&&(typeof args.values.completionCriteria!=='string'||args.values.completionCriteria.length>500))throw Error('完成标准最多500字');
  const before=editing?taskFor(state,args.taskId):null;if(before&&protectedTask(state,before))throw Error('锁定或已有学习记录的任务不可由助手编辑');
  const values={...args.values};if(Array.isArray(values.scheduleBlocks))values.scheduleBlocks=values.scheduleBlocks.map((block,index)=>{whitelist(block,['id','date','start','end']);return {...block,id:block.id||blockId(request,index)};});
  let candidate;if(before){if(before.scheduleBlocks?.length&&values.scheduleBlocks===undefined&&['due','start','end','minutes'].some(key=>values[key]!==undefined))throw Error('分段任务请明确修改全部学习时段');const cleared=Array.isArray(values.scheduleBlocks)&&!values.scheduleBlocks.length;
    candidate=normalizeTaskSchedule({...before,...(cleared?{start:'',end:''}:{}),...values});}
  else{const id=nextTaskId(state);if(!Number.isSafeInteger(id)||id<=0)throw Error('任务标识已达上限');const result=createTaskInstances(state.tasks,normalizeTaskSchedule(values));if(result.error)throw Error(result.error);candidate=normalizeTaskSchedule({...result.created[0],id,...(values.scheduleBlocks!==undefined?{scheduleBlocks:values.scheduleBlocks}:{})});}
  const tasks=before?state.tasks.map(task=>task.id===before.id?candidate:task):[...state.tasks,candidate];validateTasks(state,tasks,candidate,now);updates={tasks};
 }else if(request.name==='update_task_status'){
  whitelist(args,['taskId','done','status']);if(Object.hasOwn(args,'done')===Object.hasOwn(args,'status')||Object.hasOwn(args,'done')&&typeof args.done!=='boolean'||Object.hasOwn(args,'status')&&!['pending','paused','skipped','done'].includes(args.status))throw Error('完成状态无效');const status=args.status||(args.done?'done':'pending'),done=status==='done';const task=taskFor(state,args.taskId);if(task.locked||state.focusDraft?.taskId===task.id&&state.focusDraft.status!=='idle')throw Error('任务已锁定或正在专注');
  if(done&&(task.dependsOn||[]).some(id=>!taskFor(state,id).done))throw Error('请先完成前置任务');
  if(!done&&task.done&&state.tasks.some(item=>item.done&&(item.dependsOn||[]).includes(task.id)))throw Error('已有完成的后续任务，不能重新打开前置任务');
  const tasks=state.tasks.map(item=>item.id===task.id?{...item,done,status}:item);for(const item of tasks){if((item.dependsOn||[]).includes(task.id)){const error=taskConstraintError(item,tasks);if(error)throw Error(error);}}if(status==='pending')validateTasks({...state,tasks},tasks,tasks.find(item=>item.id===task.id),now);updates={tasks};
 }else if(request.name==='apply_schedule_changes'||request.name==='save_user_preference'){
  whitelist(args,request.name==='save_user_preference'?['values']:['actions']);
  const actions=request.name==='save_user_preference'?[{type:'save_user_preference',values:args.values}]:args.actions;
  if(!Array.isArray(actions)||!actions.length||actions.some(action=>!['edit_times','move_tasks','replan','update_timetable','save_user_preference'].includes(action.type)))throw Error('无效的安排调整');
  for(const action of actions)whitelist(action,action.type==='edit_times'?['type','ids','mode','start','end','offsetMinutes']:action.type==='move_tasks'?['type','ids','date','timeWindow']:action.type==='replan'?['type','ids','startDate','endDate','timeWindow']:action.type==='update_timetable'?['type','mode','windows']:['type','values']);
  for(const action of actions)if(action.type==='update_timetable'&&Array.isArray(action.windows))for(const window of action.windows)whitelist(window,['label','kind','weekdays','start','end','weekPattern','termStart','termEnd']);
  updates=applyAssistantActions(state,previewAssistantActions(state,{reply:'请确认修改',actions},now),now);
 }else if(request.name==='create_reminder'){
  whitelist(args,['taskId','minutesBefore']);const task=taskFor(state,args.taskId);if(!canonicalDate(task.due)||toMinute(task.start)===null)throw Error('请先为任务设置有效日期和具体开始时间');if(!Number.isInteger(args.minutesBefore)||args.minutesBefore<0||args.minutesBefore>1440)throw Error('提醒时间需为 0–1440 分钟');
  const reminders=state.settings?.taskReminders||[];if(!Array.isArray(reminders)||reminders.filter(item=>item.taskId!==args.taskId).length>=100)throw Error('提醒数量已达上限');updates={settings:{...state.settings,taskReminders:[...reminders.filter(item=>item.taskId!==args.taskId),{taskId:args.taskId,minutesBefore:args.minutesBefore}]}};
 }else{
  whitelist(args,['taskId']);const task=taskFor(state,args.taskId);if(request.name==='start_study_session'&&(!isTaskActive(task)||state.focusDraft&&state.focusDraft.status!=='idle'))throw Error('任务已完成或已有专注进行中');
  if(request.name==='start_study_session'&&(task.dependsOn||[]).some(id=>!taskFor(state,id).done))throw Error('请先完成前置任务');
  if(request.name==='finish_study_session'&&(!state.focusDraft||state.focusDraft.taskId!==task.id||state.focusDraft.status==='idle'))throw Error('没有对应的进行中专注');focusAction={name:request.name,taskId:task.id};
 }
 const reversible=['task_batch','create_task','create_task_series','update_task','update_task_status'].includes(request.name);
 const original=reversible?new Map(state.tasks.map(task=>[task.id,task])):null;
 const changes=reversible?(updates.tasks||[]).filter(task=>task!==original.get(task.id)&&!same(task,original.get(task.id))).map(after=>({id:after.id,before:original.get(after.id)||null,after})):[];
 const sessionBaseline=(state.sessions||[]).filter(session=>changes.some(change=>change.id===session.taskId));
 const reminderChanges=request.name==='create_reminder'?{before:state.settings?.taskReminders||[],after:updates.settings.taskReminders}:null;
 const counted=!['apply_schedule_changes','save_user_preference'].includes(request.name);
 const counts={matched:request.name==='create_task_series'?changes.length:counted?1:0,changed:request.name==='create_task_series'?changes.length:counted?changes.length||(['create_reminder','start_study_session','finish_study_session'].includes(request.name)?1:0):0,unchanged:0,skipped:0,conflicts:0};
 if(request.name==='task_batch')counts.matched=counts.changed=changes.length;
 return clone({request,baseScheduleVersion:scheduleVersion(state),updates,focusAction,changes,sessionBaseline,reminderChanges,counts});
}
export function undoWriteTool(state,proposal,{now=new Date()}={}){
 const name=proposal?.request?.name;
 if(name==='delete_overdue_tasks'){
  const {changes,reminders}=proposal,ids=new Set(changes.map(c=>c.id));
  const existing=state.settings?.taskReminders||[];
  if(state.tasks.some(t=>ids.has(t.id))||existing.some(r=>ids.has(r.taskId))||existing.length+reminders.length>100)return {updates:{},restored:0,kept:changes.length};
  const tasks=[],available=new Set(state.tasks.map(t=>t.id));
  let cursor=0;
  for(const {index,before} of changes){
   while(tasks.length<index&&cursor<state.tasks.length)tasks.push(state.tasks[cursor++]);
   tasks.push(clone(before));
  }
  while(cursor<state.tasks.length)tasks.push(state.tasks[cursor++]);
  if(changes.some(({before})=>before.dependsOn?.some(id=>!available.has(id)&&!ids.has(id))||taskBlocks(before).length&&detectConflict(before,state.tasks,before.id)))return {updates:{},restored:0,kept:changes.length};
  const updates={tasks};
  if(reminders.length)updates.settings={...state.settings,taskReminders:[...reminders,...existing]};
  return {updates,restored:changes.length,kept:0};
 }
 if(!['task_batch','create_task','create_task_series','update_task','update_task_status','create_reminder'].includes(name))return {updates:{},restored:0,kept:1};
 if(name==='create_reminder'){
  const change=proposal.reminderChanges;
  if(!change||!same(state.settings?.taskReminders||[],change.after))return {updates:{},restored:0,kept:1};
  return {updates:{settings:{...state.settings,taskReminders:clone(change.before)}},restored:1,kept:0};
 }
 const changes=proposal.changes||[],candidates=new Map();
 for(const change of changes){
  const current=state.tasks.find(task=>task.id===change.id);
  if(!current||!same(current,change.after)||current.locked||state.focusDraft?.taskId===current.id&&state.focusDraft.status!=='idle')continue;
  if(!same((state.sessions||[]).filter(session=>session.taskId===current.id),(proposal.sessionBaseline||[]).filter(session=>session.taskId===current.id)))continue;
  if(!change.before&&(current.actual>0||current.checklist?.some(step=>step.done)||(state.sessions||[]).some(session=>session.taskId===current.id)))continue;
  candidates.set(change.id,change);
 }
 let tasks;
 while(true){
  tasks=state.tasks.flatMap(task=>{const change=candidates.get(task.id);return change?change.before?[clone(change.before)]:[]:[task];});
  const invalid=[];
  for(const [id,change] of candidates){
   if(!change.before){if(tasks.some(task=>(task.dependsOn||[]).includes(id)))invalid.push(id);continue;}
   const affected=tasks.filter(task=>task.id===id||(task.dependsOn||[]).includes(id));
   if(affected.some(task=>dependencyError(task,tasks)||taskConstraintError(task,tasks)||task.done&&(task.dependsOn||[]).some(before=>!tasks.find(item=>item.id===before)?.done))||validateTaskFields(change.before)||detectConflict(change.before,tasks,id))invalid.push(id);
   if(name==='update_task_status'&&isTaskActive(change.before)&&!isTaskActive(change.after)&&validateScheduleCapacity({...state,tasks},change.before))invalid.push(id);
   if((name==='update_task'||name==='task_batch')&&['due','start','end','minutes','deadline','dependsOn','scheduleBlocks'].some(key=>!same(change.before[key],change.after[key]))){
    try{validateTasks({...state,tasks},tasks,change.before,now);}catch{invalid.push(id);}
   }
  }
  if(!invalid.length)break;for(const id of invalid)candidates.delete(id);
 }
 return {updates:candidates.size?{tasks}: {},restored:candidates.size,kept:changes.length-candidates.size};
}
export function applyWriteTool(state,proposal,options={}){
 if(options.confirmed!==true)throw Error('请先确认修改');guard(proposal.request,options);
 if(options.requestId!==proposal.request.requestId)throw Error('确认请求不匹配');if((state.settings?.agentToolRuns||[]).some(run=>run.workspaceId===options.workspaceId&&run.idempotencyKey===proposal.request.idempotencyKey)||(options.appliedRequestIds||[]).includes(options.requestId))throw Error('请求已经执行');
 const fresh=previewWriteTool(state,proposal.request,options);if(!same(fresh,proposal))throw Error('资料已经变化，请重新预览');
 if(fresh.focusAction){if(options.userTriggered!==true||typeof options.onFocusAction!=='function')throw Error('专注操作必须由用户主动触发');options.onFocusAction(clone(fresh.focusAction));}
 const updates=clone(fresh.updates);
 if(fresh.request.name==='delete_overdue_tasks'){
  if(!fresh.changes.length)throw Error('没有可删除的逾期任务');
  const ids=new Set(fresh.changes.map(c=>c.id));
  updates.tasks=state.tasks.filter(t=>!ids.has(t.id));
  if(fresh.reminders.length)updates.settings={...state.settings,taskReminders:state.settings.taskReminders.filter(r=>!ids.has(r.taskId))};
 }
 updates.settings={...(updates.settings||state.settings),agentToolRuns:[...(state.settings?.agentToolRuns||[]),{requestId:options.requestId,idempotencyKey:proposal.request.idempotencyKey,workspaceId:options.workspaceId,name:proposal.request.name,status:'success',source:'user_confirmed',at:(options.now||new Date()).toISOString()}].slice(-2000)};return {updates,requestId:options.requestId,...(fresh.focusAction?{focusAction:clone(fresh.focusAction)}:{})};
}
