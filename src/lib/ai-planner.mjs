import {BOOK_TASK_LIMIT,editableLearningProfile,learningProfileForPlanning,recentStudyEvidence,serializeLearningProfile} from './learning-profile.mjs';
import {buildExamPreparation} from './kaoyan-guide.mjs';
import {cleanTimetable} from './growth-contract.mjs';
import {dayCapacity,freeSlots} from './schedule-capacity.mjs';
import {createTaskBatch, localDay, shiftDay, toClock, toMinute} from './planner.mjs';
import {weakPoints} from './learning.mjs';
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
  const budget=Number.isInteger(input.budget)?Math.min(1440,Math.max(0,input.budget)):1440;
  if(!Array.isArray(input.weekdays))fail('请至少选择一个学习日');
  const weekdays=[...new Set(input.weekdays)];
  if(!weekdays.length||weekdays.some(d=>!Number.isInteger(d)||d<0||d>6))fail('请至少选择一个学习日');
  if(!Array.isArray(input.windows)||!input.windows.length||input.windows.length>3)fail('请设置 1–3 个可用时段');
  const windows=input.windows.map(w=>[toMinute(w.start),toMinute(w.end)]).sort((a,b)=>a[0]-b[0]);
  if(windows.some(([a,b],i)=>a===null||b===null||b-a<15||(i>0&&a<windows[i-1][1])))fail('可用时段至少 15 分钟且不能重叠');
  if(!days.some(day=>weekdays.includes(new Date(day+'T12:00:00Z').getUTCDay())))fail('所选日期内没有学习日');
  const linkedGoal=input.goalId?state.goals?.find(g=>g.id===Number(input.goalId)):null;
  if(input.goalId&&!linkedGoal)fail('关联目标已变更，请重新选择');
  if(linkedGoal&&input.endDate>linkedGoal.deadline)fail('规划日期不能超过关联目标截止日期');
  const availableSubjects=getSubjects(state);
  if(input.subjects!==undefined&&(!Array.isArray(input.subjects)||!input.subjects.length||input.subjects.some(subject=>!availableSubjects.includes(subject))))fail('请选择已设置的规划科目');
  const subjects=input.subjects?[...new Set(input.subjects)]:linkedGoal?[linkedGoal.subject]:availableSubjects;
  if(linkedGoal&&subjects.some(subject=>subject!==linkedGoal.subject))fail('关联目标和规划科目不一致');
  const restDates=input.restDates??[],dailyLimits=input.dailyLimits??{};
  if(!Array.isArray(restDates)||restDates.some(date=>!days.includes(date)))fail('休息日需在本次规划日期内');
  if(typeof dailyLimits!=='object'||Array.isArray(dailyLimits)||Object.entries(dailyLimits).some(([date,minutes])=>!days.includes(date)||!Number.isInteger(minutes)||minutes<0||minutes>1440))fail('你指定的单日时长需在规划日期内，且不超过 1440 分钟');
  if(!days.some(date=>!restDates.includes(date)&&dailyLimits[date]!==0&&weekdays.includes(new Date(date+'T12:00:00Z').getUTCDay())))fail('所选日期内没有可安排的学习日');
  const timetable=input.useTimetable&&state.settings?.studyTimetable?cleanTimetable(state.settings.studyTimetable):null;
  return {useTimetable:input.useTimetable!==false,timetable,linkedGoal,goal,progress,startDate:input.startDate,endDate:input.endDate,budget,weekdays,windows,days,subjects,restDates,dailyLimits,includeTitles:input.includeTitles===true};
}
function planningDay(state,date,rules,now){
  const day=dayCapacity(state,date,rules,now);
  if(rules.restDates.includes(date))return {...day,budget:0,remaining:0};
  const requested=rules.dailyLimits[date];
  if(Number.isInteger(requested))return {...day,budget:Math.min(day.budget,requested),remaining:Math.max(0,Math.min(day.remaining,requested-day.load))};
  return day;
}
export function planningPrompt(input,state,now=new Date()){
  const rules=planningRules(input,now,state);
  const capacity=rules.days.map(date=>{
    const day=planningDay(state,date,rules,now);
    const free=day.remaining>=15?freeSlots(day,{minMinutes:15}):[];
    const rest=rules.restDates.includes(date)||rules.dailyLimits[date]===0||!rules.weekdays.includes(new Date(date+'T12:00:00Z').getUTCDay());
    return {date,dayOffset:rules.days.indexOf(date),rest,availableMinutes:rest?0:day.budget,existingMinutes:day.load,
      remainingMinutes:day.enabled?Math.min(day.remaining,free.reduce((s,[a,b])=>s+b-a,0)):0,freeWindows:free.map(([a,b])=>`${toClock(a)}–${toClock(b)}`)};
  });
  const profile=learningProfileForPlanning(state,rules.subjects);
  const recentStudy=recentStudyEvidence(state,rules.subjects,now);
  const reviewTopics=state.settings?.examToolsEnabled?weakPoints({notes:state.notes||[],sessions:state.sessions||[]},localDay(now))
    .filter(item=>item.due&&item.topic&&rules.subjects.includes(item.subject)).slice(0,6)
    .map(({subject,topic,due})=>({subject,topic:String(topic).slice(0,60),due})):[];
  const preparation=buildExamPreparation(state,now,rules.subjects);
  return {rules,profile,recentStudy,preparation,capacity,reviewTopics,question:JSON.stringify({goal:rules.goal,...(reviewTopics.length?{reviewTopics}:{}),currentProgress:rules.progress,...(state.settings?.learningProfile?{learningProfile:profile}:{}),recentStudy,preparation,subjects:rules.subjects,planningPeriod:{start:rules.startDate,end:rules.endDate},restDates:rules.restDates,breakMinutes:10,capacity,...(rules.includeTitles?{existingTasks:state.tasks.filter(t=>t.due>=rules.startDate&&t.due<=rules.endDate).slice(0,60).map(t=>({title:t.title,subject:t.subject,date:t.due,done:t.done}))}:{})})};
}
export function parseAIPlan(answer,subjects,days){
  if(typeof answer!=='string'||answer.length>24000)fail('AI 规划过长或格式无效，未添加任务');
  let plan;
  try{plan=JSON.parse(answer.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));}catch{fail('AI 未返回完整的规划 JSON，未添加任务，请重试');}
  const summary=text(plan?.summary,1000,'规划说明');
  if(!Array.isArray(plan?.tasks))fail('模型返回的计划缺少有效任务列表，请重新生成。');
  if(!plan.tasks.length)fail('模型没有给出可安排的任务。请检查日期、学习时段，或补充想完成的目标后重试。');
  if(plan.tasks.length>365)fail(`模型返回了 ${plan.tasks.length} 项学习任务，超过单次可处理的 365 项，请缩短计划范围。`);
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
    let chapterLink;
    if(t.chapterLink!=null){
      if(typeof t.chapterLink!=='object'||Array.isArray(t.chapterLink))fail('教材章节关联格式无效');
      chapterLink={book:text(t.chapterLink.book,100,'教材名称'),chapter:text(t.chapterLink.chapter,100,'章节名称')};
    }
    return {title,description,subject:t.subject,minutes:t.minutes,dayOffset:t.dayOffset,priority:'中',...(chapterLink?{chapterLink}:{})};
  });
  if(tasks.some((t,i)=>i&&t.dayOffset<tasks[i-1].dayOffset))fail('AI 任务日期顺序无效，未添加任务');
  return {summary,tasks};
}
// The model proposes content and study days. Only local code chooses times and IDs.
// All tasks are validated and inserted together; capacity failure inserts nothing.
export function placePlanItems(items,input,state,now=new Date()){
  return allocatePlanItems(items,input,state,now,false).fields;
}
function allocatePlanItems(items,input,state,now,allowPartial){
  const rules=planningRules(input,now,state);
  const days=rules.days.map(date=>planningDay(state,date,rules,now));
  const fields=[],placedIndices=[],unscheduled=[];let previousDay=0,previousEnd=0;
  for(const [index,task] of items.entries()){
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
          placedIndices.push(index);
          day.busy.push([start,end]);day.remaining-=task.minutes;
          previousDay=i;previousEnd=end+10;placed=true;break;
        }
        if(placed)break;
      }
    }
    if(!placed){
      if(!allowPartial)fail(`课表空档不足，无法安放「${task.title}」。本次未添加任何任务；请扩大可用时段或日期范围后重试。`);
      const candidates=days.slice(Math.max(previousDay,task.dayOffset)).filter(day=>day.enabled&&day.budget>0);
      const reason=candidates.some(day=>day.remaining>=task.minutes)?'剩余学习时段不够连续，或需避开课表与休息间隔':candidates.length?'课表空档不足':'建议日期之后没有可用学习日';
      unscheduled.push({title:task.title,subject:task.subject,minutes:task.minutes,requestedDate:rules.days[task.dayOffset],reason});
    }
  }
  return {fields,placedIndices,unscheduled};
}
export function scheduleAIPlan(answer,input,state,now=new Date()){
  const rules=planningRules(input,now,state),plan=parseAIPlan(answer,rules.subjects,rules.days.length);
  const {fields,placedIndices,unscheduled}=allocatePlanItems(plan.tasks.map(({chapterLink,...task})=>({...task,planningOrigin:'ai',...(rules.linkedGoal?{goalId:rules.linkedGoal.id}:{})})),input,state,now,input.allowPartial===true);
  if(!fields.length)fail('当前课表或日期范围无法容纳建议任务。请调整可用时段或规划日期后再试。');
  // Disallow a second identical run even when the prior batch was moved forward.
  if(fields.some(f=>state.tasks.some(t=>t.due>=rules.startDate&&t.due<=rules.endDate&&t.title===f.title&&t.subject===f.subject&&t.description===f.description)))fail('本阶段已有相同 AI 任务，未重复添加');
  const result=createTaskBatch(state.tasks,fields);
  if(result.error)fail(result.error);
  const chapterLinks=placedIndices.flatMap((original,index)=>{
    const task=plan.tasks[original];
    return task.chapterLink?[{index,subject:task.subject,...task.chapterLink}]:[];
  });
  if(!chapterLinks.length)return {...result,summary:plan.summary,chapterLinks,unscheduled};
  const profile=editableLearningProfile(state.settings?.learningProfile);
  const knownTaskIds=new Set(state.tasks.map(task=>task.id));
  const chapterKey=value=>value.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
  for(const link of chapterLinks){
    const books=profile.courses.filter(course=>course.subject===link.subject).flatMap(course=>course.books).filter(book=>book.title===link.book);
    if(books.length!==1)fail(`「${link.book}」无法唯一对应到 ${link.subject} 的档案教材，请明确教材后重试。`);
    const book=books[0],links=(book.chapterTasks||[]).filter(item=>knownTaskIds.has(item.taskId));
    if(links.some(item=>chapterKey(item.chapter)===chapterKey(link.chapter)))fail(`「${link.book} · ${link.chapter}」已有章节记录，请改为复习或选择其他章节。`);
    if(links.length>=BOOK_TASK_LIMIT)fail(`「${link.book}」已达到关联章节上限。`);
    const taskId=result.created[link.index].id;
    book.chapterTasks=[...links,{taskId,chapter:link.chapter}];
    knownTaskIds.add(taskId);
  }
  return {...result,summary:plan.summary,chapterLinks,unscheduled,learningProfile:serializeLearningProfile(profile)};
}
export function undoAIPlan(state,records){
  // SQLite/remote snapshots may reorder object keys without changing a task.
  const signature=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
  const originals=new Map(records.map(t=>[t.id,t]));
  const removable=new Set(state.tasks.filter(t=>originals.has(t.id)&&signature(t)===signature(originals.get(t.id))&&!t.done&&!t.actual&&state.focusDraft?.taskId!==t.id&&!state.sessions.some(s=>s.taskId===t.id)).map(t=>t.id));
  let changed=true;while(changed){changed=false;for(const task of state.tasks.filter(task=>!removable.has(task.id)))for(const id of task.dependsOn||[])if(removable.delete(id))changed=true;}
  return {tasks:state.tasks.filter(t=>!removable.has(t.id)),removed:removable.size,kept:state.tasks.filter(t=>originals.has(t.id)&&!removable.has(t.id)).length};
}
