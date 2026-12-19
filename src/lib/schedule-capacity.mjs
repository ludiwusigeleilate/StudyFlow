import {taskBlocks,isTaskActive,taskOccursOn} from './task-schedule.mjs';
import {cleanTimetable} from './growth-contract.mjs';

export const DEFAULT_WINDOWS=[[480,720],[840,1080],[1140,1320]];
const minute=s=>typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s)?Number(s.slice(0,2))*60+Number(s.slice(3)):null;
const localDate=now=>`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
const inTerm=(window,date)=>!window.weekPattern||(date>=window.termStart&&date<=window.termEnd);
export function timetableOccursOn(window,date){
  const weekday=new Date(date+'T12:00:00Z').getUTCDay();
  if(!window.weekdays.includes(weekday)||!inTerm(window,date))return false;
  if(!window.weekPattern)return true;
  const week=Math.floor((Date.parse(date)-Date.parse(window.termStart))/604800000);
  return week%2===(window.weekPattern==='odd'?0:1);
}
export function isTaskProtected(state,task){
  return !!(!isTaskActive(task)||taskBlocks(task).length||task.locked||task.done||task.start||task.end||task.actual>0||task.checklist?.some(s=>s.done)||(state.sessions||[]).some(s=>s.taskId===task.id)||
    (state.focusDraft?.taskId===task.id&&state.focusDraft?.status!=='idle'));
}
export function dayCapacity(state,date,{windows=DEFAULT_WINDOWS,weekdays=[0,1,2,3,4,5,6],useTimetable=true,excludeTaskIds=[]}={},now=new Date()){
  const excluded=new Set(excludeTaskIds),records=state.tasks.filter(t=>taskOccursOn(t,date)&&!excluded.has(t.id)&&(isTaskActive(t)||t.done));
  const planned=t=>taskBlocks(t).length?taskBlocks(t).filter(b=>b.date===date).reduce((sum,b)=>sum+minute(b.end)-minute(b.start),0):Math.max(0,Number(t.minutes)||0);
  const actual=t=>(state.sessions||[]).filter(s=>s.taskId===t.id&&s.date===date).reduce((sum,s)=>sum+Math.max(0,Number(s.minutes)||0),0);
  const load=records.reduce((sum,t)=>sum+Math.max(planned(t),actual(t),taskBlocks(t).length?0:Number(t.actual)||0),0)+
    (state.sessions||[]).filter(s=>s.date===date&&!records.some(t=>t.id===s.taskId)).reduce((sum,s)=>sum+Math.max(0,Number(s.minutes)||0),0);
  const buffer=Math.max(0,Math.min(40,Number(state.settings?.planningBufferPercent)||0));
  const definitions=state.settings?.studyTimetable?cleanTimetable(state.settings.studyTimetable).windows:[];
  const weekday=new Date(date+'T12:00:00Z').getUTCDay(),study=definitions.filter(w=>w.kind==='study'&&inTerm(w,date));
  const raw=useTimetable&&study.length?study.filter(w=>timetableOccursOn(w,date)).map(w=>[minute(w.start),minute(w.end)]):windows;
  const merged=[];
  for(const [a,b] of [...raw].sort((a,b)=>a[0]-b[0])){const last=merged.at(-1);if(last&&a<=last[1])last[1]=Math.max(b,last[1]);else merged.push([a,b]);}
  const limit=Math.floor(merged.reduce((sum,[a,b])=>sum+b-a,0)*(1-buffer/100));
  const busy=records.flatMap(t=>taskBlocks(t).filter(b=>b.date===date).map(b=>[minute(b.start),minute(b.end)]));
  for(const w of definitions.filter(w=>w.kind==='busy'&&timetableOccursOn(w,date)))busy.push([minute(w.start),minute(w.end)]);
  const today=localDate(now),min=date<today?1440:date===today?Math.ceil((now.getHours()*60+now.getMinutes()+1)/5)*5:0;
  return {date,windows:merged,busy,min,load,budget:limit,remaining:Math.max(0,limit-load),enabled:date>=today&&weekdays.includes(weekday)&&merged.length>0};
}
export function freeSlots(day,{breakMinutes=10,minMinutes=5}={}){
  if(!day.enabled)return [];
  const free=[];
  for(const [a,b] of day.windows){
    let start=Math.max(a,day.min);
    for(const [x,y] of [...day.busy].sort((a,b)=>a[0]-b[0])){
      if(y+breakMinutes<=start||x-breakMinutes>=b)continue;
      if(x-breakMinutes>start)free.push([start,Math.min(b,x-breakMinutes)]);
      start=Math.max(start,y+breakMinutes);
    }
    if(start<b)free.push([start,b]);
  }
  return free.filter(([a,b])=>b-a>=minMinutes);
}
export function findFreeSlot(day,duration,{breakMinutes=10,minStart=0}={}){
  if(!Number.isFinite(duration)||duration<5||day.remaining<duration)return null;
  for(const [a,b] of freeSlots(day,{breakMinutes,minMinutes:duration})){
    const start=Math.ceil(Math.max(a,minStart)/5)*5;
    if(start+duration<=b)return {start,end:start+duration};
  }
  return null;
}
// Manual edits check each block's day without counting the task's total on every day.
export function validateScheduleCapacity(state,candidate,ignoreId=candidate.id){
  if(!isTaskActive(candidate))return '';
  const blocks=taskBlocks(candidate),dates=[...new Set(blocks.length?blocks.map(b=>b.date):[candidate.due])];
  const next={...state,tasks:[...state.tasks.filter(t=>t.id!==ignoreId),candidate]};
  const definitions=state.settings?.studyTimetable?cleanTimetable(state.settings.studyTimetable).windows:[];
  for(const date of dates){
    const day=dayCapacity(next,date);
    if(blocks.filter(b=>b.date===date).some(b=>!day.windows.some(([a,z])=>a<=minute(b.start)&&z>=minute(b.end))))return `${date} 的时段不在可用学习时间内。`;
    if(day.load>day.budget)return `${date} 超过每日学习容量（含预留缓冲）。`;
    const busy=definitions.filter(w=>w.kind==='busy'&&timetableOccursOn(w,date));
    if(blocks.filter(b=>b.date===date).some(b=>busy.some(w=>b.start<w.end&&w.start<b.end)))return `${date} 的学习时段与时间表固定占用冲突。`;
  }
  return '';
}
