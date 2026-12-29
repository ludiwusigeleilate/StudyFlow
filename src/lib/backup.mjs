import {localDay} from './planner.mjs';
import {scheduleError,normalizeTaskSchedule} from './task-schedule.mjs';
import {cleanPlanHistory} from './plan-history.mjs';
import {editableLearningProfile,serializeLearningProfile} from './learning-profile.mjs';
import {canonicalDate,validateGrowthSnapshot,cleanAttachments,cleanGoals,cleanExams,cleanTimetable} from './growth-contract.mjs';
import {taskDetails} from './task-details.mjs';
import {getSubjects} from './subjects.mjs';
import {validAvatar} from './avatar.mjs';
import {normalizeAppearance} from './appearance.mjs';
import {cleanEvents} from './calendar-events.mjs';
export const BACKUP_FORMAT='studyflow-backup-v1';
export const BACKUP_TEXT_LIMIT=8_000_000;
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const CLOCK=/^([01]\d|2[0-3]):[0-5]\d$/;
const short=(input,limit)=>typeof input==='string'?input.slice(0,limit):'';
const positive=(value,max=100000)=>Math.max(0,Math.min(max,Number.isFinite(Number(value))?Math.round(Number(value)):0));

export function createBackup(state) {
  const { page:_page, focusDraft:_focusDraft, cloudConfig:_cloudConfig, ...rest }=state;
  const envelope={format:BACKUP_FORMAT,createdAt:new Date().toISOString(),state:{...rest,page:'home',focusDraft:null}};
  const formatted=JSON.stringify(envelope,null,2);
  const content=formatted.length<=BACKUP_TEXT_LIMIT?formatted:JSON.stringify(envelope);
  if(content.length>BACKUP_TEXT_LIMIT)throw new Error('备份文件超过大小限制（800 万字符）');
  return content;
}

export function parseBackup(source) {
  if (typeof source!=='string'||source.length>BACKUP_TEXT_LIMIT)throw new Error('备份文件超过大小限制（800 万字符）');
  let parsed;
  try{parsed=JSON.parse(source);}catch{throw new Error('文件不是有效的 JSON');}
  if(parsed?.format!==BACKUP_FORMAT)throw new Error('备份格式不受支持，请使用 StudyFlow 导出的备份');
  const s=parsed.state;
  if(!s||!Array.isArray(s.tasks)||!Array.isArray(s.notes)||!Array.isArray(s.sessions)||!Array.isArray(s.checkins))throw new Error('备份缺少必要学习数据');
  if(s.tasks.length>20000||s.notes.length>20000||s.sessions.length>100000||s.checkins.length>10000||(s.events?.length||0)>5000)throw new Error('记录数量超过限制');
  if((s.habits?.length||0)>500||(s.habitLogs?.length||0)>100000)throw new Error('每日习惯记录数量超过限制');
  if(!s.tasks.every(t=>t&&Number.isSafeInteger(Number(t.id))&&Number(t.id)>0&&typeof t.title==='string'&&t.title.length<=120&&canonicalDate(t.due)&&(!t.deadline||canonicalDate(t.deadline))))throw new Error('备份任务格式有误');
  if(!s.notes.every(n=>n&&Number.isSafeInteger(Number(n.id))&&Number(n.id)>0&&typeof n.title==='string'&&n.title.length<=120))throw new Error('备份笔记格式有误');
  if(!s.sessions.every(r=>r&&Number.isSafeInteger(Number(r.id))&&Number(r.id)>0&&typeof r.date==='string'&&canonicalDate(r.date)))throw new Error('备份专注记录格式有误');
  if(!s.checkins.every(d=>typeof d==='string'&&canonicalDate(d)))throw new Error('备份打卡日期有误');
  if(s.tasks.length!==new Set(s.tasks.map(t=>Number(t.id))).size ||
    s.notes.length!==new Set(s.notes.map(n=>Number(n.id))).size ||
    s.sessions.length!==new Set(s.sessions.map(r=>Number(r.id))).size)throw new Error('备份包含重复记录标识符');
  for(const task of s.tasks){
    const error=scheduleError(task);
    if(error)throw new Error(error);
    if(!task.scheduleBlocks?.length&&(task.start||task.end)&&
       (!CLOCK.test(task.start)||!CLOCK.test(task.end)||task.start>=task.end)){
      throw new Error('备份中的任务时段无效');
    }
  }
  validateGrowthSnapshot(s);
  const profile=s.profile&&typeof s.profile==='object'?s.profile:{};
  const settings=s.settings&&typeof s.settings==='object'?s.settings:{};
  const habits=(Array.isArray(s.habits)?s.habits:[]).filter(h=>h&&typeof h.id==='string'&&h.id.length<=80&&typeof h.name==='string'&&h.name.trim()&&h.name.length<=32).slice(0,500).map(h=>({id:h.id,name:h.name.trim(),icon:short(h.icon,8)||'🌱',active:h.active!==false,createdAt:DATE.test(h.createdAt)?h.createdAt:'',...(Array.isArray(h.weekdays)?{weekdays:[...new Set(h.weekdays.filter(d=>Number.isInteger(d)&&d>=0&&d<=6))]}:{}),...(Number.isInteger(h.goal)&&h.goal>0?{goal:Math.min(9999,h.goal),unit:short(h.unit,8)||'次'}:{}),...(DATE.test(h.archivedAt)?{archivedAt:h.archivedAt}:{})}));
  const habitIds=new Set(habits.map(h=>h.id));
  const habitLogs=(Array.isArray(s.habitLogs)?s.habitLogs:[]).filter(log=>log&&typeof log.id==='string'&&log.id.length<=120&&habitIds.has(log.habitId)&&DATE.test(log.date)).slice(-100000).map(log=>({id:log.id,habitId:log.habitId,date:log.date,...(Number.isInteger(log.value)&&log.value>0?{value:Math.min(9999,log.value)}:{})}));
  return {
    ...(s.goals!==undefined?{goals:cleanGoals(s.goals)}:{}),...(s.exams!==undefined?{exams:cleanExams(s.exams)}:{}),
    tasks:s.tasks.map(t=>normalizeTaskSchedule({id:Number(t.id),...(typeof t.seriesId==='string'&&/^series-[\w-]{1,100}$/.test(t.seriesId)&&Number.isInteger(t.seriesIndex)&&t.seriesIndex>=0&&['daily','weekdays','weekly'].includes(t.seriesRule)?{seriesId:t.seriesId,seriesIndex:t.seriesIndex,seriesRule:t.seriesRule}:{}),title:t.title,subject:short(t.subject,32),minutes:positive(t.minutes,600),done:!!t.done,
      actual:positive(t.actual),priority:['高','中','低'].includes(t.priority)?t.priority:'中',start:CLOCK.test(t.start)?t.start:'',end:CLOCK.test(t.end)?t.end:'',due:t.due,...taskDetails(t),...(Number.isSafeInteger(t.reviewNoteId)&&t.reviewNoteId>0?{reviewNoteId:t.reviewNoteId}:{})})),
    notes:s.notes.map(n=>({...(n.attachments!==undefined?{attachments:cleanAttachments(n.attachments)}:{}),id:Number(n.id),type:n.type==='mistake'?'mistake':'note',subject:short(n.subject,32)||'408',title:n.title,content:short(n.content,50000),reason:short(n.reason,10000),tags:short(n.tags,500),reviewed:!!n.reviewed,
      updated:DATE.test(n.updated)?n.updated:'',nextReview:DATE.test(n.nextReview)?n.nextReview:'',reviewCount:positive(n.reviewCount,10000),
      ...(typeof n.textbook==='string'?{textbook:short(n.textbook,100)}:{}),...(typeof n.chapter==='string'?{chapter:short(n.chapter,100)}:{}),...(typeof n.knowledgePoint==='string'?{knowledgePoint:short(n.knowledgePoint,120)}:{}),
      ...(['again','hard','ok','easy'].includes(n.reviewLevel)?{reviewLevel:n.reviewLevel}:{}),
      ...(Number.isInteger(n.intervalDays)&&n.intervalDays>0?{intervalDays:Math.min(365,n.intervalDays)}:{}),...(Number.isFinite(n.easeFactor)?{easeFactor:Math.max(1.3,Math.min(3,n.easeFactor))}:{}),
      ...(Array.isArray(n.reviewHistory)?{reviewHistory:n.reviewHistory.slice(-120).filter(r=>DATE.test(r?.date)&&['again','hard','ok','easy'].includes(r?.level)).map(r=>({date:r.date,level:r.level}))}:{}),} )),
    sessions:s.sessions.map(r=>({id:Number(r.id),taskId:r.taskId==null?null:Number.isSafeInteger(Number(r.taskId))&&Number(r.taskId)>0?Number(r.taskId):null,subject:short(r.subject,32)||'408',date:r.date,minutes:positive(r.minutes),...(Number.isInteger(r.taskProgressMinutes)&&r.taskProgressMinutes>=0?{taskProgressMinutes:Math.min(positive(r.minutes),r.taskProgressMinutes)}:{})})),
    checkins:[...new Set(s.checkins)],
    events:cleanEvents(Array.isArray(s.events)?s.events:[]),
    habits,habitLogs,
    theme:['light','dark'].includes(s.theme)?s.theme:'light',
    mode:['flex','fixed'].includes(s.mode)?s.mode:'flex',
    page:'home',focusDraft:null,
    profile:{avatar:validAvatar(profile.avatar)?profile.avatar:'',nickname:short(profile.nickname,24).trim()||'学习同学',examYear:Number.isInteger(Number(profile.examYear))&&Number(profile.examYear)>=2000&&Number(profile.examYear)<=2100?Number(profile.examYear):new Date().getFullYear()+1},
    subjects:getSubjects(s),
    examDate:canonicalDate(s.examDate)?s.examDate:'',
    settings:{examToolsEnabled:settings.examToolsEnabled===true,...(Number.isInteger(settings.onboardingVersion)&&settings.onboardingVersion>=0&&settings.onboardingVersion<=100?{onboardingVersion:settings.onboardingVersion}:{}),...(Number.isInteger(settings.onboardingStep)&&settings.onboardingStep>=0&&settings.onboardingStep<=5?{onboardingStep:settings.onboardingStep}:{}),...(typeof settings.onboardingDismissed==='boolean'?{onboardingDismissed:settings.onboardingDismissed}:{}),...(typeof settings.agentIncludeContext==='boolean'?{agentIncludeContext:settings.agentIncludeContext}:{}),...(typeof settings.agentWebSearch==='boolean'?{agentWebSearch:settings.agentWebSearch}:{}),...(typeof settings.agentAnswerTemplate==='string'&&['auto','explain','solve','review'].includes(settings.agentAnswerTemplate)?{agentAnswerTemplate:settings.agentAnswerTemplate}:{}),...(settings.taskReminders!==undefined?{taskReminders:cleanTaskReminders(settings.taskReminders)}:{}),...(settings.agentToolRuns!==undefined?{agentToolRuns:cleanAgentToolRuns(settings.agentToolRuns)}:{}),...(settings.planHistory?{planHistory:cleanPlanHistory(settings.planHistory)}:{}),...(settings.learningProfile?{learningProfile:serializeLearningProfile(editableLearningProfile(settings.learningProfile))}:{}),appearance:normalizeAppearance(settings.appearance),...(Number.isFinite(settings.planningBufferPercent)?{planningBufferPercent:Math.max(0,Math.min(40,Math.round(settings.planningBufferPercent)))}:{}),...(settings.studyTimetable!==undefined?{studyTimetable:cleanTimetable(settings.studyTimetable)}:{}),reminderTime:CLOCK.test(settings.reminderTime)?settings.reminderTime:'10:00',reminderEnabled:settings.reminderEnabled!==false,autoStart:settings.autoStart===true,threshold:[0,15,30,60].includes(settings.threshold)?settings.threshold:15},
    filter:short(s.filter,32)||'全部',selectedDate:canonicalDate(s.selectedDate)?s.selectedDate:localDay(),
    calendarDate:canonicalDate(s.calendarDate)?s.calendarDate:localDay(),
    calendarMonth:/^\d{4}-(0[1-9]|1[0-2])$/.test(s.calendarMonth)?s.calendarMonth:localDay().slice(0,7),
    calendarView:s.calendarView==='year'?'year':'month',
    calendarYear:Number.isInteger(Number(s.calendarYear))&&Number(s.calendarYear)>=2000&&Number(s.calendarYear)<=2100?Number(s.calendarYear):new Date().getFullYear(),
    noteType:['all','mistake','note'].includes(s.noteType)?s.noteType:'all',noteQuery:short(s.noteQuery,100),
    statsRange:['week','month'].includes(s.statsRange)?s.statsRange:'week',advice:short(s.advice,5000),
  };
}

export function cleanTaskReminders(value){return (Array.isArray(value)?value:[]).slice(0,100).filter(item=>item&&Number.isSafeInteger(item.taskId)&&item.taskId>0&&Number.isInteger(item.minutesBefore)&&item.minutesBefore>=0&&item.minutesBefore<=1440).map(item=>({taskId:item.taskId,minutesBefore:item.minutesBefore}));}
export function cleanAgentToolRuns(value){
 const tools=['get_user_profile','get_exam_goal','list_tasks','get_schedule','get_availability','get_fixed_events','get_study_history','get_learning_metrics','estimate_task_duration','calculate_free_slots','generate_schedule','detect_schedule_conflicts','preview_reschedule','analyze_plan_risk','generate_review','decompose_goal','delete_overdue_tasks','create_task','update_task','update_task_status','apply_schedule_changes','start_study_session','finish_study_session','create_reminder','save_user_preference'];
 const key=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(value);
 return (Array.isArray(value)?value:[]).slice(-2000).filter(item=>item&&key(item.requestId)&&(item.idempotencyKey===undefined||key(item.idempotencyKey))&&(item.status===undefined||['success','failed'].includes(item.status))&&typeof item.workspaceId==='string'&&item.workspaceId.length>0&&item.workspaceId.length<=100&&tools.includes(item.name)&&typeof item.at==='string'&&Number.isFinite(Date.parse(item.at))).map(item=>({requestId:item.requestId,...(item.idempotencyKey!==undefined?{idempotencyKey:item.idempotencyKey}:{}),...(item.status!==undefined?{status:item.status}:{}),...( ['assistant','user_confirmed'].includes(item.source)?{source:item.source}:{}),...(['SCOPE_UNAVAILABLE','INVALID_ARGUMENT','EXECUTION_FAILED','SAVE_FAILED'].includes(item.reasonCode)?{reasonCode:item.reasonCode}:{}),workspaceId:item.workspaceId,name:item.name,at:new Date(item.at).toISOString()}));
}
