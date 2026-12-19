import {taskStatus,isTaskActive,taskScheduledDate} from './task-schedule.mjs';
import {allSubjects} from './subjects.mjs';
import { localDay, shiftDay } from './planner.mjs';

export function dayMinutes(sessions,day,subject='') {
  return sessions.filter(s=>s.date===day&&(!subject||s.subject===subject)).reduce((sum,s)=>sum+Math.max(0,Number(s.minutes)||0),0);
}
export function isStudyDay(state,day) {
  const min=Math.max(1,Number(state.settings?.threshold)||0);
  return state.checkins.includes(day)||state.tasks.some(t=>t.due===day&&t.done)||dayMinutes(state.sessions,day)>=min;
}
export function studyStreak(state,today=localDay()) {
  let cursor=isStudyDay(state,today)?today:shiftDay(today,-1),count=0;
  while(count<365&&isStudyDay(state,cursor)){count++;cursor=shiftDay(cursor,-1);}
  return count;
}
export function rangeDays(end=localDay(),count=7) {
  return Array.from({length:count},(_,i)=>shiftDay(end,i-count+1));
}
export function calendarWeek(anchor) {
  const weekday=new Date(anchor+'T12:00:00Z').getUTCDay();
  const start=shiftDay(anchor,-((weekday+6)%7));
  return {start,end:shiftDay(start,6)};
}
export function subjectTotals(state,days) {
  return allSubjects(state).map(subject=>({subject,minutes:days.reduce((sum,d)=>sum+dayMinutes(state.sessions,d,subject),0)}));
}
export function periodStats(state,days) {
  const total=days.reduce((sum,d)=>sum+dayMinutes(state.sessions,d),0);
  const scheduled=state.tasks.filter(t=>days.includes(t.due)&&(isTaskActive(t)||t.done));
  const completed=scheduled.filter(t=>t.done).length;
  return {total,avg:days.length?Math.round(total/days.length):0,scheduled:scheduled.length,completed,percentage:scheduled.length?Math.round(completed/scheduled.length*100):0,subjects:subjectTotals(state,days)};
}
export function monthDates(yearMonth) {
  if(!/^\d{4}-\d{2}$/.test(yearMonth))throw new Error('无效月份');
  const [year,month]=yearMonth.split('-').map(Number);
  const first=new Date(year,month-1,1),days=new Date(year,month,0).getDate();
  return {year,month,offset:(first.getDay()+6)%7,dates:Array.from({length:days},(_,i)=>localDay(new Date(year,month-1,i+1)))};
}
export function shiftMonth(yearMonth,delta) {
  const {year,month}=monthDates(yearMonth);
  const next=new Date(year,month-1+delta,1);
  return `${next.getFullYear()}-${String(next.getMonth()+1).padStart(2,'0')}`;
}

/** Planned completion excludes future, unfinished tasks from the denominator.
 * Tasks completed early count in both numerator and denominator. */
export function planProgress(tasks,today=localDay()) {
  const paused=tasks.filter(t=>taskStatus(t)==='paused').length,skipped=tasks.filter(t=>taskStatus(t)==='skipped').length;
  tasks=tasks.filter(t=>isTaskActive(t)||t.done);
  const scheduled=tasks.length;
  const due=tasks.filter(task=>taskScheduledDate(task)<=today||task.done);
  const completed=due.filter(task=>task.done).length;
  return {
    paused,skipped,scheduled,due:due.length,completed,pending:due.length-completed,
    upcoming:scheduled-due.length,
    percentage:due.length?Math.round(completed/due.length*100):null,
  };
}

export function monthPlanProgress(state,yearMonth,today=localDay()) {
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(yearMonth))throw new Error('无效月份');
  const tasks=state.tasks.filter(task=>task.due?.slice(0,7)===yearMonth);
  const progress=planProgress(tasks,today);
  const sessions=state.sessions.filter(s=>s.date?.slice(0,7)===yearMonth);
  const minutes=sessions.reduce((sum,s)=>sum+Math.max(0,Number(s.minutes)||0),0);
  const plannedMinutes=tasks.filter(task=>isTaskActive(task)||task.done).reduce((sum,task)=>sum+Math.max(0,Number(task.minutes)||0),0);
  const dueMinutes=tasks.filter(task=>(isTaskActive(task)&&taskScheduledDate(task)<=today)||task.done).reduce((sum,task)=>sum+Math.max(0,Number(task.minutes)||0),0);
  const completedMinutes=tasks.filter(task=>task.done).reduce((sum,task)=>sum+Math.max(0,Number(task.minutes)||0),0);
  const days=monthDates(yearMonth).dates;
  return {...progress,month:yearMonth,minutes,plannedMinutes,dueMinutes,completedMinutes,
    studyDays:days.filter(day=>day<=today&&isStudyDay(state,day)).length};
}

export function yearPlanProgress(state,year,today=localDay()) {
  const numeric=Number(year);
  if(!Number.isInteger(numeric)||numeric<2000||numeric>2100)throw new Error('无效年份');
  const months=Array.from({length:12},(_,i)=>monthPlanProgress(state,`${numeric}-${String(i+1).padStart(2,'0')}`,today));
  const sums=['paused','skipped','scheduled','due','completed','pending','upcoming','minutes','plannedMinutes','dueMinutes','completedMinutes','studyDays'];
  const overall=Object.fromEntries(sums.map(key=>[key,months.reduce((sum,month)=>sum+month[key],0)]));
  return {year:numeric,months,...overall,percentage:overall.due?Math.round(overall.completed/overall.due*100):null};
}
