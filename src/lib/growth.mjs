import {isTaskActive,taskBlocks} from './task-schedule.mjs';
import {getSubjects} from './subjects.mjs';
import {localDay,shiftDay,createTaskBatch,toMinute} from './planner.mjs';
import {weakPoints,remainingWork} from './learning.mjs';
import {planningPrompt,placePlanItems} from './ai-planner.mjs';
import {calendarWeek,planProgress,periodStats} from './metrics.mjs';
export const recordId=records=>Math.max(Date.now(),...records.map(r=>r.id+1),1);
export const sameRecord=(a,b)=>JSON.stringify(a,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)===JSON.stringify(b,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
export function goalProgress(state,goal){
 const tasks=state.tasks.filter(t=>t.goalId===goal.id),done=tasks.filter(t=>t.done).length;
 const learned=goal.chapters.filter(c=>c.done).length;
 return {tasks,done,learned,total:goal.chapters.length,percent:goal.chapters.length?Math.round(learned/goal.chapters.length*100):0,remaining:remainingWork({...state,tasks}).tasks.reduce((s,t)=>s+t.remaining,0)};
}
export function chapterTask(state,goalId,chapterId,date=localDay()){
 const goal=state.goals?.find(g=>g.id===goalId),chapter=goal?.chapters.find(c=>c.id===chapterId);
 if(!goal||!chapter)throw new Error('目标或章节已变更，请刷新');
 if(date>goal.deadline)throw new Error('目标已经过期，请先调整截止日期');
 if(state.tasks.some(t=>t.goalId===goalId&&t.chapterId===chapterId&&!t.done))throw new Error('该章节已有未完成任务，可在计划中继续学习');
 return {title:`学习：${chapter.title}`.slice(0,60),description:`目标：${goal.title}\n学习本章并完成练习，记录薄弱点；掌握状态由你在目标看板中确认。`,goalId,chapterId,subject:goal.subject,minutes:30,priority:'中',due:date,start:'',end:''};
}
export function examWeaknesses(exams){
 const groups=new Map();
 for(const exam of exams)for(const loss of exam.losses){const key=`${exam.subject}:${loss.topic}:${loss.reason}`,g=groups.get(key)||{key,subject:exam.subject,topic:loss.topic,reason:loss.reason,points:0,count:0};g.points+=loss.points;g.count++;groups.set(key,g);}
 return [...groups.values()].sort((a,b)=>b.points-a.points||a.key.localeCompare(b.key));
}
const lossAdvice={概念不清:'重新梳理概念、适用条件与反例，闭卷复述后完成三道针对练习。',方法不熟:'整理标准解题步骤，独立完成三道同类题并核对过程。',计算失误:'逐步验算，整理符号与边界检查表，再完成三道计算练习。',审题遗漏:'圈出已知条件与所求，重做原题并检查每个条件的使用。',时间不足:'限时完成同类题，记录各步骤用时，复盘卡住的环节。',其他:'回看原卷与评分依据，明确错因并重做原题验证。'};
export function examReviewFields(state,examId,date=localDay()){
 const exam=state.exams?.find(e=>e.id===examId);if(!exam)throw new Error('模考记录已变更');
 return exam.losses.filter(l=>!state.tasks.some(t=>t.examId===examId&&t.lossId===l.id)).map(l=>({title:`复盘：${l.topic}`.slice(0,60),description:`${exam.date} · ${exam.title}\n失分 ${l.points} 分；原因：${l.reason}。\n${lossAdvice[l.reason]}`,subject:exam.subject,minutes:25,priority:'高',due:date,start:'',end:'',examId,lossId:l.id}));
}
export function weeklyReview(state,anchor=localDay(),today=localDay(),range=null){
 const {start,end}=range||calendarWeek(anchor),until=end<today?end:today;
 const inRange=d=>d>=start&&d<=until;
 const tasks=state.tasks.filter(t=>t.due>=start&&t.due<=end),sessions=state.sessions.filter(s=>inRange(s.date)),exams=(state.exams||[]).filter(e=>inRange(e.date));
 const progress=planProgress(tasks,until);
 const scheduledBySubject=new Map();
 for(const task of state.tasks){
  if(!isTaskActive(task)&&!task.done)continue;
  const blocks=taskBlocks(task);
  const minutes=blocks.length?blocks.filter(block=>inRange(block.date)).reduce((total,block)=>total+toMinute(block.end)-toMinute(block.start),0):inRange(task.due)?task.minutes:0;
  scheduledBySubject.set(task.subject,(scheduledBySubject.get(task.subject)||0)+minutes);
 }
 const sessionDays=[...new Set(sessions.map(s=>s.date))];
 const actual=periodStats({...state,sessions},sessionDays).total;
 const freeMinutes=sessions.filter(s=>s.taskId==null).reduce((sum,s)=>sum+Math.max(0,Number(s.minutes)||0),0);
 const planned=[...scheduledBySubject.values()].reduce((total,minutes)=>total+minutes,0);
 const previousStart=range?shiftDay(start,-Math.round((Date.parse(end)-Date.parse(start))/86400000)-1):shiftDay(start,-7);
 const previousEnd=shiftDay(start,-1);
 const previous=state.sessions.filter(s=>s.date>=previousStart&&s.date<=(range?previousEnd:shiftDay(until,-7))).reduce((s,r)=>s+r.minutes,0);
 const subjects=getSubjects(state).map(subject=>{const counts=planProgress(tasks.filter(t=>t.subject===subject),until);return {subject,planned:scheduledBySubject.get(subject)||0,actual:sessions.filter(s=>s.subject===subject).reduce((s,r)=>s+Math.max(0,Number(r.minutes)||0),0),due:counts.due,done:counts.completed};});
 const weak=weakPoints(state,today),losses=examWeaknesses(exams),activity=tasks.length+sessions.length+exams.length;
 const nextStart=shiftDay(end,1);
 const recommendations=[];
 if(activity){
  if(weak.length)recommendations.push({key:'weak',title:`巩固：${weak[0].topic}`.slice(0,60),subject:weak[0].subject,description:`回顾 ${weak[0].count} 条相关错题，闭卷复述知识点，完成三道针对练习。`});
  if(losses.length)recommendations.push({key:'exam',title:`练习：${losses[0].topic}`.slice(0,60),subject:losses[0].subject,description:`本周记录该知识点失分 ${losses[0].points} 分。${lossAdvice[losses[0].reason]}`});
  const behind=subjects.filter(s=>s.due>s.done).sort((a,b)=>(b.due-b.done)-(a.due-a.done))[0];
  if(behind)recommendations.push({key:'backlog',title:`梳理${behind.subject}未完成任务`,subject:behind.subject,description:`复盘区间内该科 ${behind.due-behind.done} 项到期任务未完成。确认剩余工作量，再调整下一阶段范围与可用时间。`});
  for(const item of [{key:'summary',title:'整理本周学习收获',description:'整理三个已掌握的知识点和一个仍需巩固的问题，为每个问题写下可执行的下一步。'},{key:'practice',title:'完成一次限时自测',description:'选择已学章节做一次短时自测，核对答案，记录错因并更新掌握状态。'},{key:'next',title:'确认下周学习重点',description:'核对目标截止日期与常用时间表，选出下周最重要的三个学习结果。'}])if(recommendations.length<3)recommendations.push({...item,subject:getSubjects(state)[0]});
 }
 return {start,end,until,actual,freeMinutes,planned,done:progress.completed,due:progress.due,completion:progress.percentage,activeDays:sessionDays.length,previous,delta:actual-previous,subjects,losses,weak:weak.slice(0,5).map(w=>({topic:w.topic,subject:w.subject,count:w.count,due:w.due})),exams:exams.length,nextStart,recommendations:recommendations.slice(0,3)};
}
export function weeklyTaskBatch(state,report,now=new Date()){
 const today=localDay(now),start=report.nextStart<today?today:report.nextStart;
 const items=report.recommendations.filter(r=>!state.tasks.some(t=>t.reviewWeek===report.start&&t.reviewAction===r.key));
 if(!items.length)throw new Error('本周建议已添加，或当前没有可用的复盘建议');
 const input={goal:'落实本周复盘建议',progress:'',startDate:start,endDate:shiftDay(start,6),budget:1440,weekdays:[0,1,2,3,4,5,6],windows:[{start:'08:00',end:'12:00'},{start:'14:00',end:'18:00'},{start:'19:00',end:'22:00'}],useTimetable:!!state.settings?.studyTimetable};
 const fields=placePlanItems(items.map((r,i)=>({...r,minutes:25,priority:'中',dayOffset:Math.min(i*2,6),reviewWeek:report.start,reviewAction:r.key})),input,state,now);
 return createTaskBatch(state.tasks,fields);
}
export function adjustableTasks(state,end=shiftDay(localDay(),6)){
 return state.tasks.filter(t=>isTaskActive(t)&&!t.scheduleBlocks?.length&&!t.actual&&t.due<=end&&!(state.focusDraft?.taskId===t.id&&state.focusDraft?.status!=='idle')&&!state.sessions.some(s=>s.taskId===t.id)&&(!(t.start||t.end)||t.planningOrigin==='ai'));
}
export function replanRequest(input,state,ids,now=new Date()){
 const candidates=adjustableTasks(state,input.endDate),selected=ids.map(id=>candidates.find(t=>t.id===id));
 if(!selected.length||selected.length>30||selected.some(t=>!t)||new Set(ids).size!==ids.length)throw new Error('请选择 1–30 项尚未开始的可调整任务');
 const remaining={...state,tasks:state.tasks.filter(t=>!ids.includes(t.id))};
 const availability=JSON.parse(planningPrompt(input,remaining,now).question);
 const factors=remainingWork(state).factors,report=weeklyReview(state,localDay(now),localDay(now));
 const tasks=selected.map(t=>({id:t.id,title:t.title,subject:t.subject,minutes:t.minutes,due:t.due,priority:t.priority,goalDeadline:state.goals?.find(g=>g.id===t.goalId)?.deadline||'',calibration:factors[t.subject]}));
 return {question:JSON.stringify({availability,tasks,feedback:{completion:report.completion,actualMinutes:report.actual,plannedMinutes:report.planned,weak:report.weak,examWeaknesses:report.losses.slice(0,8)}}),baseline:JSON.parse(JSON.stringify(selected))};
}
export function materializeReplan(answer,input,state,baseline,now=new Date()){
 const ids=baseline.map(t=>t.id),allowed=adjustableTasks(state,input.endDate);
 for(const before of baseline)if(!allowed.some(t=>t.id===before.id&&sameRecord(t,before)))throw new Error('所选任务已修改、开始学习或完成，请重新生成预览');
 let result;try{result=JSON.parse(String(answer).trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));}catch{throw new Error('AI 调整未返回完整 JSON，未修改日程');}
 if(typeof result?.summary!=='string'||!result.summary.trim()||result.summary.length>1000||!Array.isArray(result.changes)||result.changes.length!==ids.length)throw new Error('AI 调整必须完整覆盖所选任务');
 const seen=new Set(),days=Math.round((Date.parse(input.endDate)-Date.parse(input.startDate))/86400000)+1;
 const items=result.changes.map(change=>{
  const original=baseline.find(t=>t.id===change.id);
  if(!original||seen.has(change.id)||!Number.isInteger(change.dayOffset)||change.dayOffset<0||change.dayOffset>=days||!Number.isInteger(change.minutes)||change.minutes<5||change.minutes>600||change.minutes%5||typeof change.reason!=='string'||!change.reason.trim()||change.reason.length>300)throw new Error('AI 调整包含无效或重复任务，未修改日程');
  seen.add(change.id);return {...original,minutes:change.minutes,dayOffset:change.dayOffset,reason:change.reason};
 }).sort((a,b)=>a.dayOffset-b.dayOffset);
 const without={...state,tasks:state.tasks.filter(t=>!ids.includes(t.id))};
 const fields=placePlanItems(items,input,without,now);
 const changes=fields.map(field=>{const before=baseline.find(t=>t.id===field.id),goal=state.goals?.find(g=>g.id===before.goalId);if(goal&&field.due>goal.deadline)throw new Error(`调整超过目标「${goal.title}」的截止日期`);const {dayOffset,reason,...after}=field;return {id:before.id,before,after:{...after,planningOrigin:'ai'},reason:field.reason};});
 return {summary:result.summary,changes};
}
export function undoReplan(state,changes){
 let restored=0;const eligible=new Set(adjustableTasks(state,'9999-12-31').map(t=>t.id));
 const tasks=state.tasks.map(t=>{const change=changes.find(c=>c.id===t.id);if(change&&eligible.has(t.id)&&sameRecord(t,change.after)){restored++;return change.before;}return t;});
 return {tasks,restored,kept:changes.length-restored};
}
