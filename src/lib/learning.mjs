import {isTaskActive,taskTimingState} from './task-schedule.mjs';
import {allSubjects} from './subjects.mjs';
import {localDay,shiftDay,PRIORITIES,toClock} from './planner.mjs';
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
  return {factors,tasks:state.tasks.filter(t=>isTaskActive(t)).map(t=>{
    const calibration=factors[t.subject]||{factor:1,samples:0};
    const remaining=Number.isInteger(t.remainingMinutes)?t.remainingMinutes:Math.max(5,Math.ceil(minutes(t.minutes)*calibration.factor-minutes(t.actual)));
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
  const target=state.settings?.examToolsEnabled&&/^\d{4}-\d{2}-\d{2}$/.test(state.examDate)?state.examDate:null;
  const daysToTarget=target?Math.round((Date.parse(target+'T12:00:00Z')-Date.parse(today+'T12:00:00Z'))/86400000):null;
  const backlog=work.tasks.filter(t=>taskTimingState(t,today)==='overdue').length;
  const targetNeed=daysToTarget!==null&&daysToTarget>0?Math.ceil(remaining/daysToTarget):null;
  const risk=remaining&&target&&daysToTarget<=0?'expired':enough&&target&&completionDate>target?'pace':backlog?'backlog':remaining&&!enough?'insufficient':'steady';
  return {remaining,activeDays,pace:Math.round(pace),daysNeeded,completionDate,target,daysToTarget,targetNeed,backlog,risk,
    explanation:enough?`按最近 14 个自然日的 ${total} 分钟记录计算，含未学习日；只有已录入任务参与预测。`:'最近 14 天至少需要 3 个学习日的专注记录，暂不预测完成日期。',
    suggestions:[...(risk==='pace'?[`按最近的专注记录推算，当前进度可能晚于考试目标；可以先调整近期任务。`]:[]),
      ...(backlog?[`有 ${backlog} 项逾期任务，先预览自适应重排，固定时段会保留。`]:[])]};
}

export function suggestAdaptivePlan(state,today=localDay(),{horizon=7,now}={}){
  if(!Number.isInteger(horizon)||horizon<1||horizon>30)throw new Error('排程天数无效');
  const days=Array.from({length:horizon},(_,i)=>shiftDay(today,i));
  const work=remainingWork(state);
  const candidates=work.tasks.filter(t=>!isTaskProtected(state,t)&&t.due<=days.at(-1))
    .sort((a,b)=>PRIORITIES.indexOf(a.priority)-PRIORITIES.indexOf(b.priority)||a.due.localeCompare(b.due)||a.id-b.id);
  const clock=now||(today===localDay()?new Date():new Date(today+'T00:00:00'));
  const blocked=new Set(candidates.filter(task=>task.dependsOn?.some(id=>!state.tasks.find(t=>t.id===id)?.done)).map(task=>task.id));
  // A skipped task still consumes its original day's budget. Recalculate when
  // that happens so earlier proposals never rely on capacity it cannot free.
  while(true){
    const ids=candidates.filter(t=>!blocked.has(t.id)).map(t=>t.id);
    const capacities=new Map(days.map(date=>[date,dayCapacity(state,date,{excludeTaskIds:ids},clock)]));
    const assignments=[];let restart=false;
    for(const task of candidates.filter(t=>!blocked.has(t.id))){
      const explicit=Number.isInteger(task.remainingMinutes);
      const duration=explicit?task.remaining:Math.max(task.minutes,task.remaining);
      if(duration<5||duration>600){blocked.add(task.id);restart=true;continue;}
      const examDate=state.settings?.examToolsEnabled?state.examDate:'';
      const goalDate=state.goals?.find(goal=>goal.id===task.goalId)?.deadline;
      const date=days.find(date=>(!examDate||date<=examDate)&&(!goalDate||date<=goalDate)&&(!task.deadline||date<=task.deadline)&&findFreeSlot(capacities.get(date),duration));
      if(!date){blocked.add(task.id);restart=true;continue;}
      const capacity=capacities.get(date),slot=findFreeSlot(capacity,duration);
      capacity.busy.push([slot.start,slot.end]);capacity.remaining-=duration;
      assignments.push({id:task.id,title:task.title,subject:task.subject,from:task.due,due:date,start:toClock(slot.start),end:toClock(slot.end),minutes:duration,
        reason:explicit?'采用已登记的剩余时长':task.calibration.samples>=3?'同科 '+task.calibration.samples+' 项实际用时中位比例 '+Math.round(task.calibration.factor*100)+'%，原计划 '+task.minutes+' 分钟，保留至少原时长':'同科样本不足，采用原预计时长'});
    }
    if(restart)continue;
    const skipped=candidates.filter(t=>blocked.has(t.id)).map(t=>({...t,reason:t.dependsOn?.some(id=>!state.tasks.find(task=>task.id===id)?.done)?'前置任务尚未完成，原任务保留':'可用课表空档或截止日期以内的时间不足，原任务保留'}));
    return {assignments,skipped,candidates:candidates.length,days:days.map(date=>({date,minutes:capacities.get(date).budget-capacities.get(date).remaining})),
      explanation:'按优先级、常用时间表和固定占用计算。已开始或固定任务保留；确认后生效。'};
  }
}

export function weakPoints(state,today=localDay()){
  const groups=new Map();
  for(const note of state.notes.filter(n=>n.type==='mistake')){
    const topic=note.knowledgePoint||String(note.tags||'').split(',').find(Boolean)||note.title;
    const key=JSON.stringify([note.subject,note.textbook,note.chapter,topic]);
    const item=groups.get(key)||{key,subject:note.subject,topic,count:0,due:0,again:0,notes:[],reasons:new Set()};
    item.count++;if(noteIsDue(note,today))item.due++;if(['again','hard'].includes(note.reviewLevel))item.again++;
    item.notes.push(note);if(note.reason)item.reasons.add(note.reason);groups.set(key,item);
  }
  return [...groups.values()].map(g=>({...g,reasons:[...g.reasons].slice(0,3),score:g.due*3+g.again*2+g.count,
    recentMinutes:state.sessions.filter(s=>s.subject===g.subject&&s.date>=shiftDay(today,-13)&&s.date<=today).reduce((sum,s)=>sum+minutes(s.minutes),0)}))
    .sort((a,b)=>b.score-a.score||a.key.localeCompare(b.key));
}

export function reviewTaskCandidates(state,today=localDay(),days=1){
  const until=shiftDay(today,days-1);
  const rank={again:0,hard:1,ok:3,easy:4};
  const candidates=new Map(),counts=new Map(),scheduled=new Map();
  const topic=n=>JSON.stringify([n.subject,n.textbook,n.chapter,n.knowledgePoint||n.title]);
  for(const n of state.notes)if(n.type==='mistake')counts.set(topic(n),(counts.get(topic(n))||0)+1);
  for(const t of state.tasks)if(t.reviewNoteId){
    const end=isTaskActive(t)||t.status==='paused'?'9999-12-31':t.due;
    if(end>(scheduled.get(t.reviewNoteId)||''))scheduled.set(t.reviewNoteId,end);
  }
  for(const n of state.notes){
    if(!noteIsDue(n,until)||candidates.has(n.id))continue;
    const due=n.nextReview>today?n.nextReview:today;
    if(scheduled.get(n.id)>=due)continue;
    const misses=(n.reviewHistory||[]).slice(-5).filter(r=>['again','hard'].includes(r.level)).length;
    const frequency=counts.get(topic(n))||1;
    candidates.set(n.id,{noteId:n.id,title:'复习：'+(n.knowledgePoint||n.title),subject:n.subject,minutes:n.reviewLevel==='easy'?10:misses>=2||n.reviewLevel==='again'?20:15,due,priority:'高',start:'',end:'',rank:(rank[n.reviewLevel]??2)*10-misses-Math.min(4,frequency-1),reason:[{again:'需要重学',hard:'上次较难',easy:'快速回顾',ok:'定期巩固'}[n.reviewLevel]||'首次复习',frequency>1?'同类错题 '+frequency+' 道':'',misses?'最近未掌握 '+misses+' 次':''].filter(Boolean).join(' · ')});
  }
  return [...candidates.values()].sort((a,b)=>a.due.localeCompare(b.due)||a.rank-b.rank).slice(0,10).map(({rank,...task})=>task);
}
