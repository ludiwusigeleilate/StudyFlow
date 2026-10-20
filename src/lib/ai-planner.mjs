import {cleanTimetable} from './growth-contract.mjs';
import {createTaskBatch, localDay, shiftDay, toClock, toMinute} from './planner.mjs';
import {getSubjects} from './subjects.mjs';

const fail=message=>{throw new Error(message);};
const text=(value,max,label)=>{
  if(typeof value!=='string'||!value.trim()||value.length>max)fail(`${label}需填写且不超过 ${max} 字`);
  return value.trim();
};
export function planningRules(input,now=new Date(),state={}){
  const goal=text(input.goal,1200,'学习目标');
  const progress=typeof input.progress==='string'?input.progress.trim():'';
  if(progress.length>1200)fail('当前进度最多 1200 字');
  for(const date of [input.startDate,input.endDate]){
    try{if(shiftDay(date,0)!==date)fail('日期无效');}catch{fail('请选择有效的规划日期');}
  }
  if(input.startDate<localDay(now))fail('规划开始日期不能早于今天');
  const days=[];
  for(let i=0;i<14&&shiftDay(input.startDate,i)<=input.endDate;i++)days.push(shiftDay(input.startDate,i));
  if(!days.length||days.at(-1)!==input.endDate)fail('每次规划 1–14 天；长期目标按阶段推进');
  const budget=Number(input.budget);
  if(!Number.isInteger(budget)||budget<30||budget>600)fail('每日总学习上限需为 30–600 分钟');
  const weekdays=[...new Set(input.weekdays||[])];
  if(!weekdays.length||weekdays.some(d=>!Number.isInteger(d)||d<0||d>6))fail('请至少选择一个学习日');
  if(!Array.isArray(input.windows)||!input.windows.length||input.windows.length>3)fail('请设置 1–3 个可用时段');
  const windows=input.windows.map(w=>[toMinute(w.start),toMinute(w.end)]).sort((a,b)=>a[0]-b[0]);
  if(windows.some(([a,b],i)=>a===null||b===null||b-a<15||(i>0&&a<windows[i-1][1])))fail('可用时段至少 15 分钟且不能重叠');
  if(!days.some(day=>weekdays.includes(new Date(day+'T12:00:00Z').getUTCDay())))fail('所选日期内没有学习日');
  const linkedGoal=input.goalId?state.goals?.find(g=>g.id===Number(input.goalId)):null;
  if(input.goalId&&!linkedGoal)fail('关联目标已变更，请重新选择');
  if(linkedGoal&&input.endDate>linkedGoal.deadline)fail('规划日期不能超过关联目标截止日期');
  const timetable=input.useTimetable&&state.settings?.studyTimetable?cleanTimetable(state.settings.studyTimetable):null;
  return {timetable,linkedGoal,goal,progress,startDate:input.startDate,endDate:input.endDate,budget,weekdays,windows,days,includeTitles:input.includeTitles===true};
}
function dayCapacity(state,date,rules,now){
  const tasks=state.tasks;
  const records=tasks.filter(t=>t.due===date);
  let load=records.reduce((sum,t)=>sum+Math.max(0,Number(t.minutes)||0,Number(t.actual)||0),0);
  const min=date===localDay(now)?Math.ceil((now.getHours()*60+now.getMinutes()+1)/5)*5:0;
  const busy=records.filter(t=>toMinute(t.start)!==null&&toMinute(t.end)!==null).map(t=>[toMinute(t.start),toMinute(t.end)]);
  load+=(state.sessions||[]).filter(s=>s.date===date&&!records.some(t=>t.id===s.taskId)).reduce((sum,s)=>sum+Math.max(0,Number(s.minutes)||0),0);
  const weekday=new Date(date+'T12:00:00Z').getUTCDay();
  const definitions=rules.timetable?.windows||[];
  const study=definitions.filter(w=>w.kind==='study');
  const raw=study.length?study.filter(w=>w.weekdays.includes(weekday)).map(w=>[toMinute(w.start),toMinute(w.end)]):rules.windows;
  const windows=[];for(const [a,b] of [...raw].sort((a,b)=>a[0]-b[0])){const last=windows.at(-1);if(last&&a<=last[1])last[1]=Math.max(b,last[1]);else windows.push([a,b]);}
  for(const w of definitions.filter(w=>w.kind==='busy'&&w.weekdays.includes(weekday)))busy.push([toMinute(w.start),toMinute(w.end)]);
  return {windows,date,load,min,busy,remaining:Math.max(0,rules.budget-load),enabled:rules.weekdays.includes(weekday)&&windows.length>0};
}
export function planningPrompt(input,state,now=new Date()){
  const rules=planningRules(input,now,state);
  const capacity=rules.days.map(date=>{
    const day=dayCapacity(state,date,rules,now);
    let free=[];
    for(const [a,b] of day.windows){
      let start=Math.max(a,day.min);
      for(const [x,y] of [...day.busy].sort((c,d)=>c[0]-d[0])){
        if(y+10<=start||x-10>=b)continue;
        if(x-10>start)free.push([start,Math.min(b,x-10)]);
        start=Math.max(start,y+10);
      }
      if(start<b)free.push([start,b]);
    }
    free=day.enabled?free.filter(([a,b])=>b-a>=15):[];
    return {date,dayOffset:rules.days.indexOf(date),remainingMinutes:day.enabled?Math.min(day.remaining,free.reduce((s,[a,b])=>s+b-a,0)):0,freeWindows:free.map(([a,b])=>`${toClock(a)}–${toClock(b)}`)};
  });
  return {rules,question:JSON.stringify({goal:rules.goal,currentProgress:rules.progress,subjects:rules.linkedGoal?[rules.linkedGoal.subject]:getSubjects(state),planningPeriod:{start:rules.startDate,end:rules.endDate},dailyTotalLimit:rules.budget,breakMinutes:10,capacity,...(rules.includeTitles?{existingTasks:state.tasks.filter(t=>t.due>=rules.startDate&&t.due<=rules.endDate).slice(0,60).map(t=>({title:t.title,subject:t.subject,date:t.due,done:t.done}))}:{})})};
}
export function parseAIPlan(answer,subjects,days){
  if(typeof answer!=='string'||answer.length>24000)fail('AI 规划过长或格式无效，未添加任务');
  let plan;
  try{plan=JSON.parse(answer.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));}catch{fail('AI 未返回完整的规划 JSON，未添加任务，请重试');}
  const summary=text(plan?.summary,1000,'规划说明');
  if(!Array.isArray(plan?.tasks)||!plan.tasks.length||plan.tasks.length>30)fail('AI 每次必须返回 1–30 项任务，未添加任务');
  const seen=new Set();
  const tasks=plan.tasks.map(t=>{
    if(!t||typeof t!=='object')fail('AI 任务格式无效');
    const title=text(t.title,60,'任务名称'),description=text(t.description,800,'任务说明');
    if(!subjects.includes(t.subject))fail('AI 返回了未设置的科目，请先在设置中添加科目后重试');
    if(!Number.isInteger(t.minutes)||t.minutes<15||t.minutes>90||t.minutes%5)fail('AI 任务需为 15–90 分钟，且为 5 的倍数');
    if(!Number.isInteger(t.dayOffset)||t.dayOffset<0||t.dayOffset>=days)fail('AI 任务超出本次规划日期');
    const key=`${t.dayOffset}:${t.subject}:${title}`;
    if(seen.has(key))fail('AI 返回了重复任务，未添加任务');
    seen.add(key);
    return {title,description,subject:t.subject,minutes:t.minutes,dayOffset:t.dayOffset,priority:'中'};
  });
  if(tasks.some((t,i)=>i&&t.dayOffset<tasks[i-1].dayOffset))fail('AI 任务日期顺序无效，未添加任务');
  return {summary,tasks};
}
// The model proposes content and study days. Only local code chooses times and IDs.
// All tasks are validated and inserted together; capacity failure inserts nothing.
export function placePlanItems(items,input,state,now=new Date()){
  const rules=planningRules(input,now,state);
  const days=rules.days.map(date=>dayCapacity(state,date,rules,now));
  const fields=[];let previousDay=0,previousEnd=0;
  for(const task of items){
    let placed=false;
    for(let i=Math.max(previousDay,task.dayOffset);i<days.length&&!placed;i++){
      const day=days[i];
      if(!day.enabled||day.remaining<task.minutes)continue;
      for(const [a,b] of day.windows){
        for(let start=Math.ceil(Math.max(a,day.min,i===previousDay?previousEnd:0)/5)*5;start+task.minutes<=b;start+=5){
          const end=start+task.minutes;
          if(day.busy.some(([x,y])=>start<y+10&&end+10>x))continue;
          const {dayOffset,...content}=task;
          fields.push({...content,due:day.date,start:toClock(start),end:toClock(end)});
          day.busy.push([start,end]);day.remaining-=task.minutes;
          previousDay=i;previousEnd=end+10;placed=true;break;
        }
        if(placed)break;
      }
    }
    if(!placed)fail(`空闲时段或每日额度不足，无法安放「${task.title}」。本次未添加任何任务；请扩大时段、日期范围或缩小目标后重试。`);
  }
  return fields;
}
export function scheduleAIPlan(answer,input,state,now=new Date()){
  const rules=planningRules(input,now,state),plan=parseAIPlan(answer,rules.linkedGoal?[rules.linkedGoal.subject]:getSubjects(state),rules.days.length);
  const fields=placePlanItems(plan.tasks.map(t=>({...t,planningOrigin:'ai',...(rules.linkedGoal?{goalId:rules.linkedGoal.id}:{})})),input,state,now);
  // Disallow a second identical run even when the prior batch was moved forward.
  if(fields.some(f=>state.tasks.some(t=>t.due>=rules.startDate&&t.due<=rules.endDate&&t.title===f.title&&t.subject===f.subject&&t.description===f.description)))fail('本阶段已有相同 AI 任务，未重复添加');
  const result=createTaskBatch(state.tasks,fields);
  if(result.error)fail(result.error);
  return {...result,summary:plan.summary};
}
export function undoAIPlan(state,records){
  // SQLite/remote snapshots may reorder object keys without changing a task.
  const signature=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
  const originals=new Map(records.map(t=>[t.id,t]));
  const removable=new Set(state.tasks.filter(t=>originals.has(t.id)&&signature(t)===signature(originals.get(t.id))&&!t.done&&!t.actual&&state.focusDraft?.taskId!==t.id&&!state.sessions.some(s=>s.taskId===t.id)).map(t=>t.id));
  return {tasks:state.tasks.filter(t=>!removable.has(t.id)),removed:removable.size,kept:state.tasks.filter(t=>originals.has(t.id)&&!removable.has(t.id)).length};
}
