import {matchesTask} from './agent-compute.mjs';
import assistantRouting from '../../shared/assistant-routing.json' with {type:'json'};
import {taskBlocks,isTaskActive,shiftTaskSchedule} from './task-schedule.mjs';
import {previewPreferences,patchPreferences,preferenceValue} from './agent-preferences.mjs';
import {scheduleVersion} from './plan-history.mjs';
import {taskConstraintError} from './task-constraints.mjs';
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

export function buildAssistantQuestion(state,request,{includeContext=true,history=[],hasImages=false}={},now=new Date()){
  if(typeof request!=='string'||!request.trim()||request.length>8000)throw Error('问题或文字课表需在 1–8000 字之间');
  const messages=includeContext?compactAssistantHistory(history,request.trim()):[];
  const learning=buildAssistantContext(state,request.trim(),{includeContext,history:messages,hasImages},now);
  const question=JSON.stringify({request:request.trim(),today:localDay(now),learning,history:messages});
  if(question.length>250000)throw Error('本次学习资料与聊天历史超过单次模型容量，完整内容没有发送。请按任务、笔记、专注记录、习惯等类别分次读取；不会用不完整内容冒充全部资料。');
  return question;
}

export function parseAssistantAnswer(answer){
  if(typeof answer!=='string'||!answer.trim()||answer.length>24000)throw Error('助手未返回完整有效的回答，请重试');
  const text=answer.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
  if(!text.startsWith('{'))return {reply:answer,actions:[]};
  let result;try{result=JSON.parse(text);}catch{throw Error('助手返回的调整内容不完整，未修改数据，请重试');}
  if(typeof result.reply!=='string'||result.reply.length>12000||!Array.isArray(result.actions)||result.actions.length>(result.actions.every(a=>a?.type==='query')?assistantRouting.queryLimit:3))throw Error('助手的调整格式无效，未修改数据');
  if(result.actions.some(a=>!a||!['edit_times','move_tasks','update_timetable','replan','create_plan','query','save_user_preference','tool'].includes(a.type)))throw Error('不支持这类助手操作，未修改数据');
  if(result.actions.some(a=>a.type==='tool')&&(result.actions.length!==1||Object.keys(result.actions[0]).some(key=>!['type','tool','args'].includes(key))))throw Error('写入工具需单独预览确认');
  if(result.actions.some(a=>a.type==='query')&&result.actions.some(a=>a.type!=='query'))throw Error('查询与修改需分步执行，未修改数据');
  if(result.actions.some(a=>a.type==='create_plan')&&result.actions.length!==1)throw Error('新增计划与调整已有任务需分步确认，未修改数据');
  if(result.actions.some(action=>action.type==='save_user_preference'&&Object.keys(action).some(key=>!['type','values'].includes(key))))throw Error('学习偏好工具包含未知参数');
  if(result.actions.some(action=>action.type==='save_user_preference')&&result.actions.length!==1)throw Error('学习偏好需单独预览确认');
  return {reply:result.reply,actions:result.actions};
}

function editTimes(task,action,working,now){
  const {mode,start,end,offsetMinutes}=action;
  const fields={clear:[],set:['start','end'],shift:['offsetMinutes']}[mode];
  if(typeof mode!=='string'||!Array.isArray(fields)||Object.keys(action).some(k=>!['type','ids','mode',...fields].includes(k)))throw Error('修改时段只接受 clear、set 或 shift 对应的参数');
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
    const day=dayCapacity(working,b.date,{windows:[[0,1440]]},now);
    const event=working.events?.find(e=>!e.done&&e.date===b.date&&e.time>=toClock(a)&&e.time<toClock(z));
    if(event)throw Error('「'+task.title+'」与 '+b.date+' '+event.time+' 的事件「'+event.title+'」冲突');
    if(a<day.min||!day.windows.some(([x,y])=>x<=a&&z<=y)||day.busy.some(([x,y])=>a<y&&z>x))
      throw Error('「'+task.title+'」'+b.date+' '+toClock(a)+'–'+toClock(z)+' 与已有日程或可用时间冲突，请保留原日期并说明冲突');
    return {...b,start:toClock(a),end:toClock(z)};
  });
  const minutes=mode==='set'?toMinute(slots[0].end)-toMinute(slots[0].start):task.minutes;
  if(minutes!==task.minutes&&Number.isInteger(task.remainingMinutes)&&task.remainingMinutes!==task.minutes)throw Error('已有独立剩余时长，请保持原时长或单独调整');
  return {...task,start:slots[0].start,end:slots[0].end,minutes,
    ...(task.scheduleBlocks?.length?{scheduleBlocks:slots}:{}),
    ...(minutes!==task.minutes&&Number.isInteger(task.remainingMinutes)?{remainingMinutes:minutes}:{})};
}

export function previewAssistantActions(state,response,now=new Date()){
  const {reply,actions}=parseAssistantAnswer(JSON.stringify(response)),today=localDay(now);
  if(actions[0]?.type==='save_user_preference')return copy({reply,actions,changes:[],timetable:null,preferences:previewPreferences(state,actions[0].values),baseScheduleVersion:scheduleVersion(state)});
  let working={...state,tasks:[...state.tasks],settings:{...state.settings}};
  const touched=new Set(),changes=[];let timetable=null;
  for(const action of [...actions].sort((a,b)=>Number(b.type==='update_timetable')-Number(a.type==='update_timetable'))){
    if(action.type==='update_timetable'){
      if(timetable)throw Error('一次只支持一份课表调整');
      if(!['merge','replace'].includes(action.mode)||!Array.isArray(action.windows)||!action.windows.length)throw Error('课表缺少有效时段或更新方式');
      const before=state.settings?.studyTimetable||null,old=action.mode==='merge'?(before?.windows||[]):[],windows=copy(old),used=new Set(windows.map(w=>w.id));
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
    if(new Set(action.ids).size!==action.ids.length||action.ids.some(id=>touched.has(id)))throw Error('调整中存在重复任务，请重新生成');
    const dateMap=action.type==='move_tasks'?action.dateMap:null;
    if(dateMap&&(!Array.isArray(dateMap)||dateMap.length!==action.ids.length||dateMap.some(item=>!item||!action.ids.includes(item.id)||!canonicalDate(item.date))||new Set(dateMap.map(item=>item.id)).size!==dateMap.length))throw Error('逐日改期映射无效，请重新选择日期范围');
    const start=dateMap?dateMap.map(item=>item.date).sort()[0]:action.type==='move_tasks'?action.date:action.startDate,end=dateMap?dateMap.map(item=>item.date).sort().at(-1):action.type==='move_tasks'?action.date:action.endDate;
    const {timeWindow}=action;
    if(timeWindow!==undefined&&(!timeWindow||!['start','end'].every(key=>typeof timeWindow[key]==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(timeWindow[key]))||timeWindow.start>=timeWindow.end))throw Error('请提供有效的学习时段');
    if(action.type!=='edit_times'&&(!canonicalDate(start)||!canonicalDate(end)||start<today||end<start))throw Error('调整日期需为今天或之后的有效日期');
    if(action.type==='replan'&&end>shiftDay(start,13))throw Error('每次时间重排最多覆盖 14 天');
    const records=action.ids.map(id=>{
      const task=state.tasks.find(t=>t.id===id);
      if(!task)throw Error('待调整任务已不存在，请重新生成');
      if(!task.done&&!isTaskActive(task))throw Error(`「${task.title}」已暂停或跳过，请先恢复任务`);
      if(progressed(state,task))throw Error(`「${task.title}」已完成或已有学习记录，请保留原记录并单独安排剩余学习`);
      if(!Number.isFinite(task.minutes)||task.minutes<5||task.minutes>960)throw Error(`「${task.title}」的预计时长无法排入时段，请先编辑任务`);
      return task;
    });
    working={...working,tasks:working.tasks.filter(t=>!action.ids.includes(t.id))};
    for(const before of records){
      if(action.type==='edit_times'){
        const after=editTimes(before,action,working,now);
        touched.add(before.id);working.tasks.push(after);
        if(!sameRecord(before,after))changes.push({id:before.id,before:copy(before),after});
        continue;
      }
      let after=null;
      const exactDate=dateMap?.find(item=>item.id===before.id)?.date;
      const deadline=[before.deadline,state.settings?.examToolsEnabled?state.examDate:'',state.goals?.find(g=>g.id===before.goalId)?.deadline].filter(Boolean).sort()[0];
      if(deadline&&(exactDate||start)>deadline)throw Error(`「${before.title}」的目标或考试截止日期早于所选日期`);
      for(let due=exactDate||start;due<=(exactDate||end)&&(!deadline||due<=deadline);due=shiftDay(due,1)){
        if(before.scheduleBlocks?.length){
          const shifted=shiftTaskSchedule(before,due),blocks=taskBlocks(shifted);
          if(timeWindow&&blocks.some(b=>b.start<timeWindow.start||b.end>timeWindow.end))continue;
          if(action.type==='replan'&&blocks.some(b=>b.date>end))continue;
          if(deadline&&blocks.some(b=>b.date>deadline))continue;
          if(detectConflict(shifted,working.tasks)||validateScheduleCapacity(working,shifted))continue;
          after=shifted;break;
        }
        const capacity=dayCapacity(working,due,{},now);
        if(timeWindow)capacity.windows=capacity.windows.map(([a,b])=>[Math.max(a,clockMinute(timeWindow.start)),Math.min(b,clockMinute(timeWindow.end))]).filter(([a,b])=>a<b);
        const slot=findFreeSlot(capacity,before.minutes);
        if(slot){after={...before,due,start:toClock(slot.start),end:toClock(slot.end)};break;}
      }
      if(!after)throw Error(`「${before.title}」无法放入目标日期，连续空档不足，请核对课表或时段`);
      touched.add(before.id);working={...working,tasks:[...working.tasks,after]};
      if(!sameRecord(before,after))changes.push({id:before.id,before:copy(before),after});
    }
  }
  for(const task of working.tasks){if(changes.some(change=>change.id===task.id)||(task.dependsOn||[]).some(id=>changes.some(change=>change.id===id))){const invalid=taskConstraintError(task,working.tasks);if(invalid)throw Error(invalid);}}
  return copy({reply,actions,changes,timetable,baseScheduleVersion:scheduleVersion(state)});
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

// Resolve model-selected ranges once. Confirmation replays only the exact IDs shown.
export function previewAgentSchedule(state,parsed,learning,now=new Date()){
  const actions=parsed.actions.map(({nearestSlot,selector,...action})=>{
    if(nearestSlot!==undefined&&(typeof nearestSlot!=='boolean'||action.type!=='move_tasks'||parsed.actions.length!==1))throw Error('最近空档请单独使用 move_tasks');
    if(selector===undefined)return action;
    const editing=action.type==='edit_times';
    if((!editing&&action.type!=='move_tasks')||action.ids!==undefined||action.dateMap!==undefined||!selector||typeof selector!=='object'||Array.isArray(selector)||
      Object.keys(selector).some(k=>!['startDate','endDate','subjects','timingState',...(editing?['all','seriesId']:[])].includes(k)))throw Error('任务范围请使用 selector，不能同时传入 ids 或 dateMap');
    const {startDate,endDate,subjects,timingState}=selector;
    const dated=startDate!==undefined||endDate!==undefined;
    if(editing&&(selector.all!==undefined&&(selector.all!==true||Object.keys(selector).length!==1)||
      selector.seriesId!==undefined&&(typeof selector.seriesId!=='string'||!selector.seriesId.trim())))throw Error('请选择明确的任务范围');
    if(dated&&timingState!==undefined)throw Error('原日期区间与全部逾期是两种选择方式。区间内未完成请去掉 timingState，若只要其中逾期项请明确选取对应 ids。');
    if(!learning?.scope?.recordsComplete||(!dated&&timingState!=='overdue'&&!(editing&&(selector.all||selector.seriesId||subjects)))||dated&&(!canonicalDate(startDate)||!canonicalDate(endDate)||startDate>endDate)||
      timingState!==undefined&&timingState!=='overdue')throw Error('请提供有效的原任务起止范围，或只选逾期任务');
    if(subjects!==undefined&&(!Array.isArray(subjects)||!subjects.length||subjects.some(s=>typeof s!=='string'||!s.trim()||!learning.tasks.some(t=>t.subject===s))))throw Error('请核对所选科目');
    const ids=learning.tasks.filter(t=>t.canMove===true&&
      (!editing||((!selector.seriesId||selector.seriesId===t.seriesId)&&(action.mode==='set'||taskBlocks(t).length)))&&(!subjects||subjects.includes(t.subject))&&matchesTask(t,selector)).map(t=>t.id);
    if(!ids.length)throw Error('所选范围没有可移动的待办，请保留原安排');
    return {...action,ids};
  });
  if(actions.some(item=>item.ids?.some(id=>!learning.tasks.some(task=>task.id===id))))throw Error('任务不在本轮资料范围');
  const allowSearch=parsed.actions[0]?.nearestSlot===true||learning.scope?.nearestMove===true&&actions[0]?.ids?.length>1;
  const preview=previewAssistantActionsInNearestSlots(state,{...parsed,actions},now,{allowSearch});
  if(actions.length&&actions.every(a=>a.type==='edit_times'))preview.reply=preview.changes.length
    ?'将调整 '+preview.changes.length+' 项任务的时段，日期不变。请核对清单，确认后才会保存。'
    :'所选任务的时段无需调整。';
  return preview;
}

export function previewAssistantActionsInNearestSlots(state,response,now=new Date(),{allowSearch=false}={}){
  const parsed=parseAssistantAnswer(JSON.stringify(response)),action=parsed.actions[0];
  if(parsed.actions.length!==1||action?.type!=='move_tasks')return previewAssistantActions(state,response,now);
  if(!allowSearch)return summarizeTaskMovePreview(previewAssistantActions(state,response,now));
  if(!Array.isArray(action.ids)||!action.ids.length)return previewAssistantActions(state,response,now);
  const originalMap=Array.isArray(action.dateMap)?action.dateMap:action.ids.map(id=>({id,date:action.date}));
  if(new Set(originalMap.map(item=>item?.id)).size!==action.ids.length||originalMap.length!==action.ids.length||originalMap.some(item=>!item||!action.ids.includes(item.id)||!canonicalDate(item.date)))throw Error('逐项改期日期无效，无法继续寻找空档');
  const records=action.ids.map(id=>{
    const task=state.tasks.find(item=>item.id===id);if(!task)throw Error('待调整任务已不存在，请重新生成');
    const source=(task.scheduleBlocks||[]).map(block=>block.date).filter(canonicalDate).sort()[0]||task.due;
    return {id,source,desired:originalMap.find(item=>item.id===id).date};
  }).sort((a,b)=>a.source.localeCompare(b.source)||a.id-b.id);
  const groups=[];for(const record of records){const group=groups.at(-1);if(!group||group[0].source!==record.source)groups.push([record]);else group.push(record);}
  const today=localDay(now);let cursor=today;const dateMap=[];
  for(const group of groups){
    const desired=group.map(item=>item.desired).sort()[0],start=desired>cursor?desired:cursor;let placed=false;
    for(let offset=0;offset<366;offset++){
      const date=shiftDay(start,offset),candidate=[...dateMap,...group.map(item=>({id:item.id,date}))],candidateAction={...action,ids:candidate.map(item=>item.id),dateMap:candidate};
      try{previewAssistantActions(state,{...parsed,actions:[candidateAction]},now);dateMap.push(...group.map(item=>({id:item.id,date})));cursor=shiftDay(date,1);placed=true;break;}catch{}
    }
    if(!placed)throw Error(`「${state.tasks.find(task=>task.id===group[0].id)?.title||'任务'}」在接下来可用日期内找不到空档。`);
  }
  const adjusted={...action,ids:dateMap.map(item=>item.id),dateMap},changed=dateMap.some(item=>item.date!==originalMap.find(original=>original.id===item.id)?.date);
  const preview=previewAssistantActions(state,{...parsed,...(changed?{reply:`${parsed.reply}\n\n本机已按原日期分组、目标日期递增和最近可用时段重新核对这份预览。`}:{}),actions:[adjusted]},now);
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

export function applyAssistantActions(state,proposal,now=new Date()){
  let fresh;try{fresh=previewAssistantActions(state,{reply:proposal.reply,actions:proposal.actions},now);}catch{throw Error('任务、课表或可用时间已经变化，请重新查看预览');}
  const {autoShifted,...expected}=proposal;
  if(!sameRecord(fresh,expected))throw Error('任务、课表或可用时间已经变化，请重新查看预览');
  if(fresh.preferences)return {settings:patchPreferences(state.settings,fresh.preferences.after)};
  const changes=new Map(fresh.changes.map(c=>[c.id,c.after]));
  return {tasks:state.tasks.map(t=>changes.get(t.id)||t),...(fresh.timetable?{settings:{...state.settings,studyTimetable:fresh.timetable.after}}:{}),...(fresh.changes.length?{selectedDate:fresh.changes[0].after.due,mode:'fixed'}:{})};
}

export function undoAssistantActions(state,proposal){
  if(proposal.preferences){const entries=Object.entries(proposal.preferences.after);if(entries.some(([key,value])=>preferenceValue(state.settings,key)!==value))return {updates:{},restored:0,kept:1};return {updates:{settings:patchPreferences(state.settings,proposal.preferences.before)},restored:1,kept:0};}

  const changes=new Map(proposal.changes.map(c=>[c.id,c]));
  const candidates=new Set(proposal.changes.filter(c=>{const t=state.tasks.find(t=>t.id===c.id);return t&&!progressed(state,t)&&sameRecord(t,c.after);}).map(c=>c.id));
  const blocked=(t,table)=>{
    if(t.scheduleBlocks?.length)return taskBlocks(t).some(b=>blocked({...t,scheduleBlocks:undefined,due:b.date,start:b.start,end:b.end},table));
    if(!t.start||!t.end)return false;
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
