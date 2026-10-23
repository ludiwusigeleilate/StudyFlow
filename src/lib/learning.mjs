import {allSubjects} from './subjects.mjs';
import {localDay,shiftDay,PRIORITIES} from './planner.mjs';
import {noteIsDue} from './notes.mjs';
import {dayCapacity,findFreeSlot,isTaskProtected} from './schedule-capacity.mjs';
const clamp=(n,low,high)=>Math.max(low,Math.min(high,n));
const minutes=n=>Math.max(0,Number(n)||0);
const median=values=>{const sorted=[...values].sort((a,b)=>a-b);return sorted.length?sorted[Math.floor(sorted.length/2)]:1;};

export function remainingWork(state){
  const factors=Object.fromEntries(allSubjects(state).map(subject=>{
    const completed=state.tasks.filter(t=>t.subject===subject&&t.done&&t.actual>0&&t.minutes>0);
    return [subject,{factor:completed.length>=3?clamp(median(completed.map(t=>t.actual/t.minutes)),.5,2.5):1,samples:completed.length}];
  }));
  return {factors,tasks:state.tasks.filter(t=>!t.done).map(t=>{
    const calibration=factors[t.subject]||{factor:1,samples:0};
    const remaining=Math.max(5,Math.ceil(minutes(t.minutes)*calibration.factor-minutes(t.actual)));
    return {...t,remaining,calibration};
  })};
}

export function learningForecast(state,today=localDay()){
  const work=remainingWork(state);
  const days=Array.from({length:14},(_,i)=>shiftDay(today,i-13));
  const daily=days.map(day=>state.sessions.filter(s=>s.date===day).reduce((sum,s)=>sum+minutes(s.minutes),0));
  const activeDays=daily.filter(n=>n>0).length;
  const total=daily.reduce((a,b)=>a+b,0),pace=total/14;
  const remaining=work.tasks.reduce((sum,t)=>sum+t.remaining,0);
  const enough=activeDays>=3&&pace>0;
  const daysNeeded=remaining?enough?Math.ceil(remaining/pace):null:0;
  const completionDate=daysNeeded!==null?shiftDay(today,daysNeeded):null;
  const target=/^\d{4}-\d{2}-\d{2}$/.test(state.examDate)?state.examDate:null;
  const daysToTarget=target?Math.round((Date.parse(target+'T12:00:00Z')-Date.parse(today+'T12:00:00Z'))/86400000):null;
  const backlog=work.tasks.filter(t=>t.due<today).length;
  const budget=clamp(Number(state.settings?.dailyBudget)||360,30,960);
  const targetNeed=daysToTarget!==null&&daysToTarget>0?Math.ceil(remaining/daysToTarget):null;
  const overloaded=Array.from({length:7},(_,i)=>shiftDay(today,i)).map(date=>({date,minutes:work.tasks.filter(t=>t.due===date).reduce((s,t)=>s+t.remaining,0)})).filter(d=>d.minutes>budget);
  const risk=remaining&&target&&daysToTarget<=0?'expired':targetNeed!==null&&targetNeed>budget?'capacity':enough&&target&&completionDate>target?'pace':backlog?'backlog':remaining&&!enough?'insufficient':'steady';
  return {remaining,activeDays,pace:Math.round(pace),daysNeeded,completionDate,target,daysToTarget,targetNeed,budget,backlog,overloaded,risk,
    explanation:enough?`按最近 14 个自然日的 ${total} 分钟记录计算，含未学习日；只有已录入任务参与预测。`:'最近 14 天至少需要 3 个学习日的专注记录，暂不预测完成日期。',
    suggestions:[...(targetNeed!==null&&targetNeed>budget?[`目标需要每天约 ${targetNeed} 分钟，超出可用 ${budget} 分钟；先缩减低优先级任务或调整目标。`]:[]),
      ...(risk==='pace'?[`当前节奏预计晚于考试目标，建议先完成高优先级任务，并重新分配未来 7 天。`]:[]),
      ...(backlog?[`有 ${backlog} 项逾期任务，先预览自适应重排，固定时段会保留。`]:[]),
      ...(overloaded.length?[`未来一周有 ${overloaded.length} 天超出每天 ${budget} 分钟容量，建议分散安排。`]:[])]};
}

export function suggestAdaptivePlan(state,today=localDay(),{horizon=7,now}={}){
  if(!Number.isInteger(horizon)||horizon<1||horizon>30)throw new Error('排程天数无效');
  const budget=clamp(Math.round(Number(state.settings?.dailyBudget)||360),30,960);
  const days=Array.from({length:horizon},(_,i)=>shiftDay(today,i));
  const work=remainingWork(state);
  const candidates=work.tasks.filter(t=>!isTaskProtected(state,t)&&t.due<=days.at(-1))
    .sort((a,b)=>PRIORITIES.indexOf(a.priority)-PRIORITIES.indexOf(b.priority)||a.due.localeCompare(b.due)||a.id-b.id);
  const clock=now||(today===localDay()?new Date():new Date(today+'T00:00:00'));
  const blocked=new Set();
  // A skipped task still consumes its original day's budget. Recalculate when
  // that happens so earlier proposals never rely on capacity it cannot free.
  while(true){
    const ids=candidates.filter(t=>!blocked.has(t.id)).map(t=>t.id);
    const capacities=new Map(days.map(date=>[date,dayCapacity(state,date,{excludeTaskIds:ids},clock)]));
    const assignments=[];let restart=false;
    for(const task of candidates.filter(t=>!blocked.has(t.id))){
      const duration=Math.max(task.minutes,task.remaining);
      const date=days.find(date=>(!state.examDate||date<=state.examDate)&&findFreeSlot(capacities.get(date),duration));
      if(!date){blocked.add(task.id);restart=true;continue;}
      const capacity=capacities.get(date),slot=findFreeSlot(capacity,duration);
      capacity.busy.push([slot.start,slot.end]);capacity.remaining-=duration;
      if(date!==task.due)assignments.push({id:task.id,title:task.title,subject:task.subject,from:task.due,due:date,minutes:task.remaining,
        reason:`${task.priority}优先级；剩余约 ${task.remaining} 分钟；${task.calibration.samples>=3?`按 ${task.calibration.samples} 项已完成同科任务校准`:'同科样本不足，采用原预计时长'}`});
    }
    if(restart)continue;
    const skipped=candidates.filter(t=>blocked.has(t.id)).map(t=>({...t,reason:'可用时段、每日额度或考试日期以内的容量不足，原任务保留'}));
    return {assignments,skipped,budget,candidates:candidates.length,days:days.map(date=>({date,minutes:capacities.get(date).budget-capacities.get(date).remaining})),
      explanation:'按优先级、常用时间表、固定占用与每日额度计算。已开始或固定任务保留；确认后生效。'};
  }
}

export function weakPoints(state,today=localDay()){
  const groups=new Map();
  for(const note of state.notes.filter(n=>n.type==='mistake')){
    const topic=note.knowledgePoint||String(note.tags||'').split(',').find(Boolean)||note.title;
    const key=`${note.subject}:${topic}`;
    const item=groups.get(key)||{key,subject:note.subject,topic,count:0,due:0,again:0,notes:[],reasons:new Set()};
    item.count++;if(noteIsDue(note,today))item.due++;if(['again','hard'].includes(note.reviewLevel))item.again++;
    item.notes.push(note);if(note.reason)item.reasons.add(note.reason);groups.set(key,item);
  }
  return [...groups.values()].map(g=>({...g,reasons:[...g.reasons].slice(0,3),score:g.due*3+g.again*2+g.count,
    recentMinutes:state.sessions.filter(s=>s.subject===g.subject&&s.date>=shiftDay(today,-13)&&s.date<=today).reduce((sum,s)=>sum+minutes(s.minutes),0)}))
    .sort((a,b)=>b.score-a.score||a.key.localeCompare(b.key));
}

export function reviewTaskCandidates(state,today=localDay()){
  return state.notes.filter(n=>noteIsDue(n,today)&&!state.tasks.some(t=>!t.done&&t.reviewNoteId===n.id)).slice(0,10)
    .map(n=>({noteId:n.id,title:`复习：${n.knowledgePoint||n.title}`,subject:n.subject,minutes:15,due:today,priority:'高',start:'',end:''}));
}
