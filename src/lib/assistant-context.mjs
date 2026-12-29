import {focusElapsedSeconds} from './focus-core.mjs';
import {taskRemainingMinutes} from './task-progress.mjs';
import {taskBlocks,remainingOnDay,isTaskActive,taskOccursOn,taskTimingState,taskScheduledDate} from './task-schedule.mjs';
import {recentStudyEvidence,subjectsInLearningRequest,bookTaskProgress} from './learning-profile.mjs';
import {buildExamPreparation} from './kaoyan-guide.mjs';
import {canonicalDate} from './growth-contract.mjs';
import {localDay,shiftDay,toClock} from './planner.mjs';
import {dayCapacity} from './schedule-capacity.mjs';
import {assistantFreeSlots} from './agent-conflict.mjs';
import {getSubjects} from './subjects.mjs';
import {weeklyReview} from './growth.mjs';
import {agentDate,dateWord} from './agent-language.mjs';

const pick=(record,fields)=>Object.fromEntries(fields.filter(key=>record?.[key]!==undefined).map(key=>[key,record[key]]));
const clip=(value,limit)=>String(value||'').slice(0,limit);


const moveTarget=/(?:移到|挪到|改到|放到|安排到|顺延到|推到|调到|移至|改为)/;
const interval=new RegExp('('+dateWord+')\\s*(?:到|至|—|~|～)\\s*('+dateWord+'|\\d{1,2}(?:号|日)?)(?!\\d|点|时|[:：])');
function sourceRange(text,today){
  const source=text.split(moveTarget,1)[0];
  const pair=source.match(interval);
  if(!pair){
    const single=source.match(new RegExp(dateWord,'g'))||[];
    const day=single.length===1&&agentDate(single[0],today);
    return day&&{start:day,end:day};
  }
  const start=agentDate(pair[1],today);
  if(!start)return null;
  const short=pair[2].match(/^(\d{1,2})(?:号|日)?$/);
  let end=short?start.slice(0,8)+short[1].padStart(2,'0'):agentDate(pair[2],/^\d/.test(pair[2])?start:today);
  if(end&&end<start&&!short&&/^\d{1,2}[-月/.]/.test(pair[2])&&start.slice(5,7)>end.slice(5,7))
    end=String(Number(start.slice(0,4))+1)+end.slice(4);
  return canonicalDate(end)&&start<=end?{start,end}:null;
}
function taskDates(request,history,today){
  const [draft,current]=request.includes('待确认草稿。')?request.split('\n本轮消息：'):[null,request];
  const text=current||request;
  const target=text.match(moveTarget);
  const targetDay=target&&text.slice(target.index+target[0].length).match(new RegExp(dateWord));
  const destination=targetDay&&agentDate(targetDay[0],today);
  let range=sourceRange(text,today),nearestText=text;
  if(!range&&(target||/这些|那些|这两个|这几个|刚才|上面|按这个|就先|就按|继续|最近空档/.test(text))){
    const previous=history.filter(m=>m.role==='user').map(m=>m.content);
    if(draft)previous.push(draft);
    for(const item of previous.reverse()){
      nearestText+= ' '+item;
      range=sourceRange(item,today);
      if(range)break;
    }
  }
  return {range:range||null,destination,nearestText};
}
function independentQuestion(request){
  const knowledge=/(什么是|是什么|解释|讲解|如何计算|怎么计算|证明|原理|定义|推导|怎样制定|如何制定|怎么制定|如何安排|怎样安排|怎么安排)/.test(request);
  const personal=/(我的|我.*(笔记|任务|课表)|结合|根据|这份|这些|记录中|笔记中|错题中|移到|改到|重排|调整|识别|导入)/.test(request);
  const followUp=/(刚才|上一轮|上面提到|前面说的|你说的|[这那](些|[几一二两三四五六七八九十百\d]*[项个条份批]))/.test(request);
  return knowledge&&!personal&&!followUp&&!/^(继续|再详细|再解释一下|再讲解一下)/.test(request)&&!/(今天|明天|后天|\d+[月/.]\d+)/.test(request);
}

function relevantHistory(history,request){
  if(independentQuestion(request))return [];
  const valid=history.filter(m=>m&&['user','assistant'].includes(m.role)).map(m=>({role:m.role,content:String(m.content||'')}));
  const boundary=valid.findLastIndex(m=>m.role==='user'&&independentQuestion(m.content));
  return valid.slice(Math.max(0,boundary));
}

function datesIn(text,today){
  const year=today.slice(0,4),matches=[];
  const pattern=/(?:(\d{4})[-/.年]\s*)?(\d{1,2})\s*[-/.月]\s*(\d{1,2})(?:日|号)?|今天|明天|后天|昨天|前天/g;
  for(const match of text.matchAll(pattern)){
    const date=match[2]?`${match[1]||year}-${match[2].padStart(2,'0')}-${match[3].padStart(2,'0')}`:shiftDay(today,{'今天':0,'明天':1,'后天':2,'昨天':-1,'前天':-2}[match[0]]);
    if(canonicalDate(date))matches.push(date);
  }
  return [...new Set(matches.reverse())].reverse();
}

export function assistantAvailability(state,request,now=new Date()){
  if(!/空闲|空档|有空|空余|可用时段/.test(request)||/冲突|撞课|改期|重排|安排进去/.test(request))return null;
  const today=localDay(now),dates=datesIn(request,today);let range=[];
  if(/下周|下一周|下星期/.test(request)){
    const monday=shiftDay(today,8-(new Date(`${today}T12:00:00`).getDay()||7));
    range=Array.from({length:7},(_,index)=>shiftDay(monday,index));
  }else if(/本周|这周|未来七天|接下来七天|最近七天/.test(request))range=Array.from({length:7},(_,index)=>shiftDay(today,index));
  else if(dates.length===1)range=dates;
  if(!range.length||range.some(date=>date<today))return null;
  const days=range.map(date=>{const capacity=dayCapacity(state,date,{},now);return {date,remaining:capacity.remaining,slots:assistantFreeSlots(state,capacity).map(([start,end])=>`${toClock(start)}–${toClock(end)}`)};});
  return days.length===1?days[0]:{days};
}

export function assistantReview(state,request,now=new Date()){
  request=request.replace(/^\/(?:复盘|review)(?=\s|$)/i,'复盘');
  if(!/复盘|学习总结|学习效率|学得怎么样|学习得怎么样|学了多久|学了多少|完成了多少/.test(request))return null;
  const subjects=subjectsInLearningRequest(state,request);
  if(subjects.length){
    const inScope=record=>subjects.includes(record.subject);
    state={...state,subjects,tasks:state.tasks.filter(inScope),sessions:state.sessions.filter(inScope),notes:(state.notes||[]).filter(inScope),exams:(state.exams||[]).filter(inScope)};
  }
  const today=localDay(now),dates=datesIn(request,today);
  const review=(anchor,range)=>({...weeklyReview(state,anchor,today,range),scopeSubjects:subjects});
  if(dates.length>2)return null;
  if(dates.length){
    const [start,end=start]=dates;
    if(start>end||start>today||end>shiftDay(start,30))return null;
    return review(start,{start,end});
  }
  if(/(?:最近|近)(?:一周|7天|七天)/.test(request))return review(today,{start:shiftDay(today,-6),end:today});
  if(/上(?:一周|周|星期)/.test(request))return review(shiftDay(today,-7));
  if(/本周|这周|(?:学习|周)复盘|^复盘$/.test(request))return review(today);
  return null;
}

function taskRecord(state,task,today,recorded){
  const blocked=!!(task.locked||!isTaskActive(task)||task.actual>0||task.checklist?.some(s=>s.done)||(recorded?recorded.has(task.id):(state.sessions||[]).some(s=>s.taskId===task.id))||(state.focusDraft?.taskId===task.id&&state.focusDraft.status!=='idle'));
  return {...pick(task,['id','title','category','subject','due','minutes','actual','done','priority','start','end','goalId','examId','chapterId','lossId','reviewWeek','reviewAction','seriesId','seriesIndex','seriesRule','planningOrigin','locked','deadline','remainingMinutes','completionCriteria','description','checklist','dependsOn','status','scheduleBlocks']),title:clip(task.title,100),
    totalRemainingMinutes:task.done?0:taskRemainingMinutes(task),
    ...(taskOccursOn(task,today)?{remainingTodayMinutes:remainingOnDay(task,today,state.sessions)}:{}),
    scheduledDate:taskScheduledDate(task),timingState:taskTimingState(task,today),canMove:!blocked};
}

export function assistantDayCapacity(state,date,now){
 const day=dayCapacity(state,date,{},now),slots=assistantFreeSlots(state,day);
 const remaining=Math.min(day.remaining,slots.reduce((sum,[a,b])=>sum+b-a,0));
 return {date,load:day.load,budget:day.budget,remaining,enabled:day.enabled,freeWindows:slots.map(([a,b])=>[toClock(a),toClock(b)])};
}

function profileWithProgress(state){
 const profile=state.settings?.learningProfile;
 if(!Array.isArray(profile?.courses)||!profile.courses.length)return profile||null;
 const tasks=new Map((state.tasks||[]).map(task=>[task.id,task]));
 return {...profile,courses:profile.courses.map(course=>!Array.isArray(course?.books)?course:{...course,books:course.books.map(book=>{
   if(!Array.isArray(book?.chapterTasks)||!book.chapterTasks.length)return book;
   const {completed,pending}=bookTaskProgress(book,tasks);
   return {...book,completedChapters:completed,pendingChapters:pending};
 })})};
}

function allLearningData(state,request,now,history){
 const notes=(state.notes||[]).map(note=>({id:note.id,type:note.type,subject:note.subject,title:note.title,content:note.content||'',reason:note.reason||'',tags:note.tags||'',textbook:note.textbook||'',chapter:note.chapter||'',knowledgePoint:note.knowledgePoint||'',reviewed:!!note.reviewed,reviewCount:note.reviewCount||0,intervalDays:note.intervalDays||0,nextReview:note.nextReview||'',reviewHistory:note.reviewHistory||[],attachments:(note.attachments||[]).map(({name,width,height})=>({name,width,height}))}));
 const sessions=(state.sessions||[]).map(session=>pick(session,['id','taskId','subject','date','minutes']));
 const habits=(state.habits||[]).map(habit=>pick(habit,['id','name','icon','active','createdAt','weekdays','goal','unit','archivedAt']));
 const habitLogs=(state.habitLogs||[]).map(log=>pick(log,['id','habitId','date','value']));
 const events=(state.events||[]).map(event=>pick(event,['id','title','date','time','minutesBefore','sound','done','createdAt']));
 const subjects=getSubjects(state),examEnabled=state.settings?.examToolsEnabled===true,preparation=examEnabled?buildExamPreparation(state,now,subjects):null;
 const today=localDay(now);
 const {range:taskRange,destination,nearestText}=taskDates(request,history,today);
 const dates=datesIn(request,today);
 const span=taskRange?(Date.parse(taskRange.end)-Date.parse(taskRange.start))/86400000+1:0;
 const widePlanRange=/重排|重新规划|制定计划|生成计划|安排任务/.test(request)&&!destination&&span>14;
 const recorded=new Set(sessions.map(session=>session.taskId));
 const allTasks=(state.tasks||[]).map(task=>taskRecord(state,task,today,recorded));
 const rangeTasks=taskRange?allTasks.filter(task=>taskBlocks(task).some(block=>block.date>=taskRange.start&&block.date<=taskRange.end)||(!taskBlocks(task).length&&task.due>=taskRange.start&&task.due<=taskRange.end)):allTasks;
 const temporalCounts=Object.fromEntries(['overdue','today','upcoming','undated','paused','skipped','completed'].map(status=>[`${status}Tasks`,allTasks.filter(task=>task.timingState===status).length]));
 const nearestMove=!destination&&(!!taskRange||/逾期/.test(request))&&/最近(?:的|有|可用的?)?(?:空闲|空档|有空|空余|可用时段|空)/.test(nearestText)&&!/(?:全放在|都放在|放到)同一天|一天内|一起放|待确认草稿/.test(request);
 const capacityDates=widePlanRange?[]:destination?[destination]:nearestMove||!dates.length&&!span?Array.from({length:14},(_,i)=>shiftDay(today,i)):
   span&&span<=14?Array.from({length:span},(_,i)=>shiftDay(taskRange.start,i)):dates.slice(-14);
 return {scope:{kind:'all',complete:true,nearestMove,recordsComplete:true,capacityComplete:!widePlanRange,counts:{tasks:allTasks.length,totalTasks:allTasks.length,...temporalCounts,notes:notes.length,sessions:sessions.length,goals:(state.goals||[]).length,events:events.length,habits:habits.length,habitLogs:habitLogs.length,checkins:(state.checkins||[]).length},...(taskRange?{taskRange:{...taskRange,matched:rangeTasks.length,total:allTasks.length}}:{}),omitted:{mockExams:true,attachmentImages:true,accountCredentials:true,modelKeys:true},clarification:widePlanRange?'日期范围超过 14 天。本次已读取全部任务，但没有生成不完整的逐日容量表；请缩小计划日期范围后再安排。':''},
  tasks:allTasks,notes,sessions,studyHistory:sessions,recentStudyBySubject:recentStudyEvidence(state,subjects,now),
  goals:state.goals||[],events,habits,habitLogs,checkins:state.checkins||[],subjects,preparation,
  profile:pick(state.profile,examEnabled?['nickname','examYear']:['nickname']),examDate:examEnabled?(state.examDate||''):'',
  focus:state.focusDraft?{...pick(state.focusDraft,['taskId','status','mode','free','subject']),elapsedSeconds:focusElapsedSeconds(state.focusDraft,+now)}:null,
  learningProfile:profileWithProgress(state),settings:pick(state.settings,['examToolsEnabled','planningBufferPercent','studyTimetable']),
  capacity:capacityDates.map(date=>assistantDayCapacity(state,date,now)),
  planHistory:(state.settings?.planHistory||[]).map(({preferenceChanges=[],...record})=>({...record,preferenceChanges:preferenceChanges.filter(change=>change.key!=='studyPreference')}))};
}

export function matchDatedMove(state,text,now=new Date()){
  const date='(?:\\d{4}[-/.年]\\s*)?\\d{1,2}\\s*[-/.月]\\s*\\d{1,2}(?:日|号)?|今天|明天|后天|昨天|前天';
  const pattern=new RegExp(`^(?:请)?(?:帮我)?把\\s*(${date})\\s*(?:没有完成|没完成|没做完|未完成)的([\\p{L}\\p{N} ]{0,24}?)(?:任务)?\\s*(?:移到|挪到|改到)\\s*(${date})\\s*(上午|下午|晚上)?[。！!]?$`,'u');
  const match=text.replace(/今晚|明晚|后晚/g,word=>({今晚:'今天晚上',明晚:'明天晚上',后晚:'后天晚上'})[word]).match(pattern);
  if(!match)return null;
  const [,from,subject,to,period]=match;
  const today=localDay(now),source=datesIn(from,today)[0],target=datesIn(to,today)[0];
  if(!source||!target)return {error:'请检查原日期和目标日期。'};
  if(target<today)return {error:'目标日期已经过去。请写明年份，或选择今天及之后的日期。'};
  const name=subject.trim();
  if(name&&!getSubjects(state).includes(name))return null;
  const tasks=(state.tasks||[]).filter(t=>taskOccursOn(t,source)&&(!name||t.subject===name)).map(t=>taskRecord(state,t,today));
  const ids=tasks.filter(t=>t.canMove).map(t=>t.id);
  if(!ids.length)return {error:'这一天没有可移动的待办。已有学习记录、已锁定或暂停的任务会保留。'};
  return {ids,source,date:target,period:({上午:'morning',下午:'afternoon',晚上:'evening'})[period]||''};
}

export function buildAssistantContext(state,request,{includeContext=true,history=[]}={},now=new Date()){
  if(!includeContext)return null;
  return allLearningData(state,request,now,relevantHistory(history,request).slice(-60));
}

export function compactAssistantHistory(history=[],request=''){
  const valid=relevantHistory(history,request);
  // Reserve space for every user instruction, then favor the latest responses.
  const recent=valid.slice(-60);
  let remaining=36000;
  const userLimit=Math.min(1500,Math.floor(30000/Math.max(1,recent.filter(m=>m.role==='user').length)));
  const contents=recent.map(m=>m.role==='user'?clip(m.content,userLimit):'');
  remaining-=contents.reduce((sum,text)=>sum+text.length,0);
  for(let i=recent.length-1;i>=0&&remaining>0;i--){
    if(recent[i].role!=='assistant')continue;
    contents[i]=clip(recent[i].content,Math.min(1500,remaining));
    remaining-=contents[i].length;
  }
  return recent.map((m,i)=>({role:m.role,content:contents[i]})).filter(m=>m.content);
}

export function buildAssistantContextSummary(state,request,options={},now=new Date()){
  const learning=buildAssistantContext(state,String(request||''),options,now);
  const history=options.includeContext===false?[]:compactAssistantHistory(options.history||[],String(request||''));
  return describeAssistantContext(learning,history,options.includeContext);
}

export function describeAssistantContext(learning,history,includeContext=true){
  const historySummary=history.length?`；已附当前对话最近 ${history.length} 条消息（最多30轮）`:'';
  if(!learning)return (includeContext===false?'本次不读取学习资料':history.length?'本次不读取学习记录':'本次仅发送问题，不读取学习记录')+historySummary;
  const {scope}=learning,labels={all:scope.omitted?.noteBodies?'学习资料（笔记仅含目录）':'全部学习资料',tasks:'任务与日期',timetable:'课表与近期安排',notes:'相关笔记片段',overview:'近期学习概况',preparation:'备考阶段与近期容量',creation:'新计划目标与可用容量'};
  const profileSummary=learning.learningProfile?' · 相关学习档案':'';
  if(learning.review)return `本次发送 ${learning.review.start} 至 ${learning.review.until} 的复盘摘要${profileSummary}${historySummary}`;
  const allCounts=scope.kind==='all'?` · ${scope.counts.sessions} 条专注 · ${scope.counts.goals} 个目标 · ${scope.counts.events} 个日历事件 · ${scope.counts.habits} 个习惯 · ${scope.counts.habitLogs} 条习惯记录 · ${scope.counts.checkins} 次打卡（不含模考、图片原文件、账号凭据和模型密钥）`:'';
  const daySummary=scope.kind==='all'?'':` · ${scope.counts.days} 天容量`;
  const taskRange=scope.taskRange?` · ${scope.taskRange.start} 至 ${scope.taskRange.end} 命中 ${scope.taskRange.matched} 项任务（全部 ${scope.taskRange.total} 项）`:'';
  return `本次读取：${labels[scope.kind]} · ${scope.counts.tasks} 项任务${taskRange} · ${scope.counts.notes} 份笔记${allCounts}${daySummary}${profileSummary}${learning.studyHistory?.length&&scope.kind!=='all'?' · '+learning.studyHistory.length+' 条相关专注记录':''}${scope.clarification?'；存在未读取范围时必须说明，不能声称数据完整':''}${historySummary}`;
}
