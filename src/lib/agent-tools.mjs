import {canonicalDate} from './growth-contract.mjs';
import {WRITE_TOOL_SCHEMAS} from './agent-write-tools.mjs';
import {assistantDayCapacity} from './assistant-context.mjs';
import {shiftDay} from './planner.mjs';
import {timetableOccursOn} from './schedule-capacity.mjs';
import {COMPUTE_TOOLS,computeTool,matchesDate,matchesTask} from './agent-compute.mjs';
export {COMPUTE_TOOLS};
// Tools only see the already-consented request envelope, never the full store.
export const READ_TOOLS=Object.freeze(['get_user_profile','get_exam_goal','list_tasks','get_schedule','get_availability','get_fixed_events','get_study_history','get_learning_metrics']);
const timingStates=['overdue','today','upcoming','undated','paused','skipped','completed'];
const filterSchema=Object.freeze({type:'object',additionalProperties:false,properties:{subject:{type:'string',maxLength:32},date:{type:'string',format:'date'},startDate:{type:'string',format:'date'},endDate:{type:'string',format:'date'},taskId:{type:'integer',minimum:1}}});
const taskFilterSchema={...filterSchema,properties:{...filterSchema.properties,timingState:{enum:timingStates}}};
const modelRoute=(action,extra={})=>Object.freeze({action,...extra});
export const TOOL_REGISTRY=Object.freeze([
 ...READ_TOOLS.map(name=>({name,kind:'read',status:'available',schema:['list_tasks','get_schedule'].includes(name)?taskFilterSchema:filterSchema,modelRoute:modelRoute('query',{tool:name})})),
 ...COMPUTE_TOOLS.map(name=>({name,kind:'compute',status:'available',schema:filterSchema,modelRoute:modelRoute('query',{tool:name})})),
 {name:'decompose_goal',kind:'compute',status:'workflow',schema:{type:'object',additionalProperties:false,properties:{goal:{type:'string',maxLength:1000}}},modelRoute:modelRoute('create_plan'),reason:'通过创建计划流程调用真实规划服务'},
 {name:'organize_notes',kind:'skill',status:'available',schema:{type:'object',additionalProperties:false,properties:{}},modelRoute:modelRoute('tool',{tool:'organize_notes'})},
 ...['delete_overdue_tasks','task_batch','create_task','create_task_series','update_task','update_task_status','start_study_session','finish_study_session','create_reminder'].map(name=>({name,kind:'write',status:'workflow',schema:WRITE_TOOL_SCHEMAS[name],modelRoute:modelRoute('tool',{tool:name}),reason:'需通过用户确认及当前工作区保存流程'})),
 {name:'apply_schedule_changes',kind:'write',status:'workflow',schema:WRITE_TOOL_SCHEMAS.apply_schedule_changes,modelRoute:modelRoute('schedule_actions',{modelActions:['rolling_plan','edit_times','move_tasks','replan','update_timetable']}),reason:'通过安排预览流程执行任务改期、重排或课表变更'},
 {name:'save_user_preference',kind:'write',status:'workflow',schema:WRITE_TOOL_SCHEMAS.save_user_preference,modelRoute:modelRoute('save_user_preference'),reason:'需通过偏好预览及用户确认流程'},
].map(tool=>Object.freeze(tool)));
export function agentToolForAction(action){
 if(!action||typeof action!=='object')return null;
 return TOOL_REGISTRY.find(tool=>{
  const route=tool.modelRoute;
  return (route.action===action.type&&(!route.tool||route.tool===action.tool))||route.modelActions?.includes(action.type);
 })?.name||null;
}
function matchesWindow(window,{date,startDate,endDate}){
 if(date)return timetableOccursOn(window,date);
 if(!startDate&&!endDate)return true;
 const start=window.weekPattern&&(!startDate||startDate<window.termStart)?window.termStart:startDate;
 const end=window.weekPattern&&(!endDate||endDate>window.termEnd)?window.termEnd:endDate;
 if(!start||!end)return true;
 // A full fortnight covers every allowed weekday and odd/even rotation.
 for(let i=0;i<14;i++){
  const day=shiftDay(start,i);
  if(day>end)break;
  if(timetableOccursOn(window,day))return true;
 }
 return false;
}
function capacityFor(learning,args,now){
 const start=args.date||args.startDate,end=args.date||args.endDate;
 const days=(learning.capacity||[]).filter(d=>matchesDate(d.date,args));
 if(!start||!end||!learning.scope?.recordsComplete)return days;
 const count=(Date.parse(end)-Date.parse(start))/86400000+1;
 if(count>14)throw Error('一次最多核算连续 14 天空档，请分段查询');
 const state={tasks:learning.tasks,sessions:learning.studyHistory,settings:learning.settings,events:learning.events};
 return Array.from({length:count},(_,i)=>{
  const date=shiftDay(start,i);
  return days.find(d=>d.date===date)||assistantDayCapacity(state,date,now);
 });
}
export function runComputeTool(name,args={},learning,{now=new Date()}={}){
 if(!COMPUTE_TOOLS.includes(name))return {ok:false,error:'未注册的计算工具'};
 const validated=validateFilter(name,args,learning);
 if(!validated.ok)return validated;
 try{
  if(['calculate_free_slots','preview_reschedule','generate_schedule','detect_schedule_conflicts'].includes(name))learning={...learning,capacity:capacityFor(learning,args,now)};
  return {ok:true,data:JSON.parse(JSON.stringify(computeTool(name,args,learning,now)))};
 }catch(error){return {ok:false,error:error.message};}
}
export function runAgentTool(name,args={},learning,options){
 if(READ_TOOLS.includes(name))return runReadTool(name,args,learning,options);
 if(COMPUTE_TOOLS.includes(name))return runComputeTool(name,args,learning,options);
 const tool=TOOL_REGISTRY.find(t=>t.name===name);
 return {ok:false,error:tool?.reason||'未注册的工具',status:tool?.status||'unknown'};
}
function validateFilter(name,args,learning){
 const schema=TOOL_REGISTRY.find(t=>t.name===name).schema;
 if(!learning)return {ok:false,error:'本轮未授权读取学习资料'};
 if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some(key=>!Object.hasOwn(schema.properties,key)))return {ok:false,error:'工具参数不符合白名单'};
 if(args.date&&(args.startDate||args.endDate)||args.timingState!==undefined&&!timingStates.includes(args.timingState))return {ok:false,error:'单日和日期范围不能混用，请核对任务状态'};
 if(args.subject!==undefined&&(typeof args.subject!=='string'||args.subject.length>32)||args.date!==undefined&&(typeof args.date!=='string'||!canonicalDate(args.date))||args.startDate!==undefined&&(typeof args.startDate!=='string'||!canonicalDate(args.startDate))||args.endDate!==undefined&&(typeof args.endDate!=='string'||!canonicalDate(args.endDate))||args.taskId!==undefined&&(!Number.isSafeInteger(args.taskId)||args.taskId<=0)||args.startDate&&args.endDate&&args.startDate>args.endDate)return {ok:false,error:'工具筛选参数无效'};
 return {ok:true};
}
export function runReadTool(name,args={},learning,{now=new Date()}={}){
 if(!READ_TOOLS.includes(name))return {ok:false,error:'未注册的只读工具'};
 const validated=validateFilter(name,args,learning);
 if(!validated.ok)return validated;
 const tasks=(learning.tasks||[]).filter(task=>matchesTask(task,args));
 let days;
 if(['get_schedule','get_availability'].includes(name)){
  try{days=capacityFor(learning,args,now);}catch(error){return {ok:false,error:error.message};}
 }
 let data;
 switch(name){
  case 'get_user_profile':data=learning.learningProfile;break;
  case 'get_exam_goal':data={...learning.preparation,goals:learning.goals||[],examDate:learning.preparation?.examDate||learning.examDate||'',learningProfile:learning.learningProfile};break;
  case 'list_tasks':data={items:tasks,matchedCount:tasks.length,...(args.startDate||args.endDate?{range:{start:args.startDate||'',end:args.endDate||''}}:{}),scope:learning.scope};break;
  case 'get_schedule':data={tasks,matchedCount:tasks.length,...(args.startDate||args.endDate?{range:{start:args.startDate||'',end:args.endDate||''}}:{}),capacity:days,scope:learning.scope};break;
  case 'get_availability':data={days};break;
  case 'get_fixed_events':data={windows:(learning.settings?.studyTimetable?.windows||[]).filter(window=>window.kind==='busy'&&matchesWindow(window,args)),events:(learning.events||[]).filter(event=>matchesDate(event.date,args))};break;
  case 'get_study_history':data=learning.studyHistory&&{items:learning.studyHistory.filter(session=>(!args.taskId||session.taskId===args.taskId)&&(!args.subject||session.subject===args.subject)&&matchesDate(session.date,args)),scope:learning.scope};break;
  case 'get_learning_metrics':{
   const report=runComputeTool('generate_review',args,learning,{now});
   if(!report.ok)return report;
   const {start,until,actual,planned,due,done,completion,activeDays,subjects}=report.data;
   data={recentStudy:{start,until,actual,planned,due,done,completion,activeDays,subjects},scope:learning.scope};break;
  }
 }
 return data?{ok:true,data:JSON.parse(JSON.stringify(data))}:{ok:false,error:'本次资料范围不包含所需信息，请向用户确认具体任务、日期或资料范围；不可推断没有记录'};
}
