import {cleanTimetable} from './growth-contract.mjs';

export const DEFAULT_WINDOWS=[[480,720],[840,1080],[1140,1320]];
const minute=s=>typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s)?Number(s.slice(0,2))*60+Number(s.slice(3)):null;
const localDate=now=>`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
export function isTaskProtected(state,task){
  return !!(task.done||task.start||task.end||task.actual>0||task.checklist?.some(s=>s.done)||(state.sessions||[]).some(s=>s.taskId===task.id)||
    (state.focusDraft?.taskId===task.id&&state.focusDraft?.status!=='idle'));
}
export function dayCapacity(state,date,{budget=state.settings?.dailyBudget||360,windows=DEFAULT_WINDOWS,weekdays=[0,1,2,3,4,5,6],useTimetable=true,excludeTaskIds=[]}={},now=new Date()){
  const excluded=new Set(excludeTaskIds),records=state.tasks.filter(t=>t.due===date&&!excluded.has(t.id));
  const load=records.reduce((sum,t)=>sum+Math.max(0,Number(t.minutes)||0,Number(t.actual)||0),0)+
    (state.sessions||[]).filter(s=>s.date===date&&!records.some(t=>t.id===s.taskId)).reduce((sum,s)=>sum+Math.max(0,Number(s.minutes)||0),0);
  const buffer=Math.max(0,Math.min(40,Number(state.settings?.planningBufferPercent)||0));
  const limit=Math.floor(Math.min(Math.max(0,Number(budget)||0),Number(state.settings?.dailyBudget)||960)*(1-buffer/100));
  const definitions=state.settings?.studyTimetable?cleanTimetable(state.settings.studyTimetable).windows:[];
  const weekday=new Date(date+'T12:00:00Z').getUTCDay(),study=definitions.filter(w=>w.kind==='study');
  const raw=useTimetable&&study.length?study.filter(w=>w.weekdays.includes(weekday)).map(w=>[minute(w.start),minute(w.end)]):windows;
  const merged=[];
  for(const [a,b] of [...raw].sort((a,b)=>a[0]-b[0])){const last=merged.at(-1);if(last&&a<=last[1])last[1]=Math.max(b,last[1]);else merged.push([a,b]);}
  const busy=records.filter(t=>minute(t.start)!==null&&minute(t.end)!==null).map(t=>[minute(t.start),minute(t.end)]);
  for(const w of definitions.filter(w=>w.kind==='busy'&&w.weekdays.includes(weekday)))busy.push([minute(w.start),minute(w.end)]);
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
