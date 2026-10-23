import {validateGrowthSnapshot,cleanAttachments,cleanGoals,cleanExams,cleanTimetable} from './growth-contract.mjs';
import {taskDetails} from './task-details.mjs';
import {getSubjects} from './subjects.mjs';
import {validAvatar} from './avatar.mjs';
export const BACKUP_FORMAT='studyflow-backup-v1';
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const CLOCK=/^([01]\d|2[0-3]):[0-5]\d$/;
const short=(input,limit)=>typeof input==='string'?input.slice(0,limit):'';
const positive=(value,max=100000)=>Math.max(0,Math.min(max,Number.isFinite(Number(value))?Math.round(Number(value)):0));

export function createBackup(state) {
  const { page:_page, focusDraft:_focusDraft, cloudConfig:_cloudConfig, ...rest }=state;
  return JSON.stringify({format:BACKUP_FORMAT,createdAt:new Date().toISOString(),state:{...rest,page:'home',focusDraft:null}},null,2);
}

export function parseBackup(source) {
  if (typeof source!=='string'||source.length>8_000_000)throw new Error('备份文件超过大小限制（8MB）');
  let parsed;
  try{parsed=JSON.parse(source);}catch{throw new Error('文件不是有效的 JSON');}
  if(parsed?.format!==BACKUP_FORMAT)throw new Error('备份格式不受支持，请使用 StudyFlow 导出的备份');
  const s=parsed.state;
  if(!s||!Array.isArray(s.tasks)||!Array.isArray(s.notes)||!Array.isArray(s.sessions)||!Array.isArray(s.checkins))throw new Error('备份缺少必要学习数据');
  if(s.tasks.length>20000||s.notes.length>20000||s.sessions.length>100000||s.checkins.length>10000)throw new Error('记录数量超过限制');
  if(!s.tasks.every(t=>t&&Number.isSafeInteger(Number(t.id))&&Number(t.id)>0&&typeof t.title==='string'&&t.title.length<=120&&DATE.test(t.due)))throw new Error('备份任务格式有误');
  if(!s.notes.every(n=>n&&Number.isSafeInteger(Number(n.id))&&Number(n.id)>0&&typeof n.title==='string'&&n.title.length<=120))throw new Error('备份笔记格式有误');
  if(!s.sessions.every(r=>r&&Number.isSafeInteger(Number(r.id))&&Number(r.id)>0&&typeof r.date==='string'&&DATE.test(r.date)))throw new Error('备份专注记录格式有误');
  if(!s.checkins.every(d=>typeof d==='string'&&DATE.test(d)))throw new Error('备份打卡日期有误');
  if(s.tasks.length!==new Set(s.tasks.map(t=>String(t.id))).size ||
    s.notes.length!==new Set(s.notes.map(n=>String(n.id))).size ||
    s.sessions.length!==new Set(s.sessions.map(r=>String(r.id))).size)throw new Error('备份包含重复记录标识符');
  validateGrowthSnapshot(s);
  const profile=s.profile&&typeof s.profile==='object'?s.profile:{};
  const settings=s.settings&&typeof s.settings==='object'?s.settings:{};
  return {
    ...(s.goals!==undefined?{goals:cleanGoals(s.goals)}:{}),...(s.exams!==undefined?{exams:cleanExams(s.exams)}:{}),
    tasks:s.tasks.map(t=>({id:Number(t.id),title:t.title,subject:short(t.subject,32)||'408',minutes:positive(t.minutes,600),done:!!t.done,
      actual:positive(t.actual),priority:['高','中','低'].includes(t.priority)?t.priority:'中',start:CLOCK.test(t.start)?t.start:'',end:CLOCK.test(t.end)?t.end:'',due:t.due,...taskDetails(t),...(Number.isSafeInteger(t.reviewNoteId)&&t.reviewNoteId>0?{reviewNoteId:t.reviewNoteId}:{})})),
    notes:s.notes.map(n=>({...(n.attachments!==undefined?{attachments:cleanAttachments(n.attachments)}:{}),id:Number(n.id),type:n.type==='mistake'?'mistake':'note',subject:short(n.subject,32)||'408',title:n.title,content:short(n.content,50000),reason:short(n.reason,10000),tags:short(n.tags,500),reviewed:!!n.reviewed,
      updated:DATE.test(n.updated)?n.updated:'',nextReview:DATE.test(n.nextReview)?n.nextReview:'',reviewCount:positive(n.reviewCount,10000),
      ...(typeof n.knowledgePoint==='string'?{knowledgePoint:short(n.knowledgePoint,120)}:{}),
      ...(['again','hard','ok','easy'].includes(n.reviewLevel)?{reviewLevel:n.reviewLevel}:{}),
      ...(Array.isArray(n.reviewHistory)?{reviewHistory:n.reviewHistory.slice(-120).filter(r=>DATE.test(r?.date)&&['again','hard','ok','easy'].includes(r?.level)).map(r=>({date:r.date,level:r.level}))}:{}),} )),
    sessions:s.sessions.map(r=>({id:Number(r.id),taskId:r.taskId==null?null:Number.isSafeInteger(Number(r.taskId))&&Number(r.taskId)>0?Number(r.taskId):null,subject:short(r.subject,32)||'408',date:r.date,minutes:positive(r.minutes)})),
    checkins:[...new Set(s.checkins)],
    theme:['light','dark'].includes(s.theme)?s.theme:'light',
    mode:['flex','fixed'].includes(s.mode)?s.mode:'flex',
    page:'home',focusDraft:null,
    profile:{avatar:validAvatar(profile.avatar)?profile.avatar:'',nickname:short(profile.nickname,24).trim()||'考研同学',examYear:Number.isInteger(Number(profile.examYear))&&Number(profile.examYear)>=2000&&Number(profile.examYear)<=2100?Number(profile.examYear):new Date().getFullYear()+1},
    subjects:getSubjects(s),
    examDate:DATE.test(s.examDate)?s.examDate:'',
    settings:{...(Number.isFinite(settings.planningBufferPercent)?{planningBufferPercent:Math.max(0,Math.min(40,Math.round(settings.planningBufferPercent)))}:{}),...(settings.studyTimetable!==undefined?{studyTimetable:cleanTimetable(settings.studyTimetable)}:{}),reminderTime:CLOCK.test(settings.reminderTime)?settings.reminderTime:'10:00',reminderEnabled:settings.reminderEnabled!==false,autoStart:settings.autoStart===true,threshold:[0,15,30,60].includes(settings.threshold)?settings.threshold:15,...(Number.isFinite(settings.dailyBudget)?{dailyBudget:Math.max(30,Math.min(960,Math.round(settings.dailyBudget)))}:{})},
    filter:short(s.filter,32)||'全部',selectedDate:DATE.test(s.selectedDate)?s.selectedDate:new Date().toISOString().slice(0,10),
    calendarDate:DATE.test(s.calendarDate)?s.calendarDate:new Date().toISOString().slice(0,10),
    calendarMonth:/^\d{4}-(0[1-9]|1[0-2])$/.test(s.calendarMonth)?s.calendarMonth:new Date().toISOString().slice(0,7),
    calendarView:s.calendarView==='year'?'year':'month',
    calendarYear:Number.isInteger(Number(s.calendarYear))&&Number(s.calendarYear)>=2000&&Number(s.calendarYear)<=2100?Number(s.calendarYear):new Date().getFullYear(),
    noteType:['all','mistake','note'].includes(s.noteType)?s.noteType:'all',noteQuery:short(s.noteQuery,100),
    statsRange:['week','month'].includes(s.statsRange)?s.statsRange:'week',advice:short(s.advice,5000),
  };
}
