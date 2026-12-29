import { isDay, localDay } from './planner.mjs';

export const BACKUP_FORMAT='studyflow-backup-v1';

const CLOCK=/^([01]\d|2[0-3]):[0-5]\d$/;
const validId = id => (typeof id === 'number' || (typeof id === 'string' && /^\d+$/.test(id)))
  && Number.isSafeInteger(Number(id)) && Number(id) > 0;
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
  if(!s.tasks.every(t=>t&&validId(t.id)&&typeof t.title==='string'&&t.title.length<=120&&isDay(t.due)))throw new Error('备份任务格式有误');
  if(!s.notes.every(n=>n&&validId(n.id)&&typeof n.title==='string'&&n.title.length<=120))throw new Error('备份笔记格式有误');
  if(!s.sessions.every(r=>r&&validId(r.id)&&typeof r.date==='string'&&isDay(r.date)))throw new Error('备份专注记录格式有误');
  if(!s.checkins.every(d=>typeof d==='string'&&isDay(d)))throw new Error('备份打卡日期有误');
  if(s.tasks.length!==new Set(s.tasks.map(t=>Number(t.id))).size ||
    s.notes.length!==new Set(s.notes.map(n=>Number(n.id))).size ||
    s.sessions.length!==new Set(s.sessions.map(r=>Number(r.id))).size)throw new Error('备份包含重复记录标识符');
  const profile=s.profile&&typeof s.profile==='object'?s.profile:{};
  const settings=s.settings&&typeof s.settings==='object'?s.settings:{};
  return {
    tasks:s.tasks.map(t=>({id:Number(t.id),title:t.title,subject:short(t.subject,32)||'408',minutes:positive(t.minutes,600),done:!!t.done,
      actual:positive(t.actual),priority:['高','中','低'].includes(t.priority)?t.priority:'中',start:CLOCK.test(t.start)?t.start:'',end:CLOCK.test(t.end)?t.end:'',due:t.due})),
    notes:s.notes.map(n=>({id:Number(n.id),type:n.type==='mistake'?'mistake':'note',subject:short(n.subject,32)||'408',title:n.title,content:short(n.content,50000),reason:short(n.reason,10000),tags:short(n.tags,500),reviewed:!!n.reviewed,
      updated:isDay(n.updated)?n.updated:'',nextReview:isDay(n.nextReview)?n.nextReview:'',reviewCount:positive(n.reviewCount,10000)})),
    sessions:s.sessions.map(r=>({id:Number(r.id),taskId:r.taskId==null?null:validId(r.taskId)?Number(r.taskId):null,subject:short(r.subject,32)||'408',date:r.date,minutes:positive(r.minutes)})),
    checkins:[...new Set(s.checkins)],
    theme:['light','dark'].includes(s.theme)?s.theme:'light',
    mode:['flex','fixed'].includes(s.mode)?s.mode:'flex',
    page:'home',focusDraft:null,
    profile:{nickname:short(profile.nickname,24).trim()||'考研同学',examYear:[2027,2028,2029,2030,2031].includes(Number(profile.examYear))?Number(profile.examYear):2028},
    examDate:isDay(s.examDate)?s.examDate:'',
    settings:{reminderTime:CLOCK.test(settings.reminderTime)?settings.reminderTime:'10:00',reminderEnabled:settings.reminderEnabled!==false,autoStart:settings.autoStart===true,threshold:[0,15,30,60].includes(settings.threshold)?settings.threshold:15},
    filter:short(s.filter,32)||'全部',selectedDate:isDay(s.selectedDate)?s.selectedDate:localDay(),
    calendarDate:isDay(s.calendarDate)?s.calendarDate:localDay(),
    calendarMonth:/^\d{4}-(0[1-9]|1[0-2])$/.test(s.calendarMonth)?s.calendarMonth:localDay().slice(0,7),
    calendarView:s.calendarView==='year'?'year':'month',
    calendarYear:Number.isInteger(Number(s.calendarYear))&&Number(s.calendarYear)>=2000&&Number(s.calendarYear)<=2100?Number(s.calendarYear):new Date().getFullYear(),
    noteType:['all','mistake','note'].includes(s.noteType)?s.noteType:'all',noteQuery:short(s.noteQuery,100),
    statsRange:['week','month'].includes(s.statsRange)?s.statsRange:'week',advice:short(s.advice,5000),
  };
}
