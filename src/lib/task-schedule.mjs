import {taskRemainingMinutes} from './task-progress.mjs';
const clock=value=>typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value)?Number(value.slice(0,2))*60+Number(value.slice(3)):null;
export function taskStatus(task){return task.done?'done':['paused','skipped'].includes(task.status)?task.status:'pending';}
export function isTaskActive(task){return taskStatus(task)==='pending';}
export function taskBlocks(task){return Array.isArray(task.scheduleBlocks)&&task.scheduleBlocks.length?task.scheduleBlocks:task.start&&task.end?[{id:`legacy-${task.id??'new'}`,date:task.due,start:task.start,end:task.end}]:[];}
export function taskScheduledDate(task){
 const dates=taskBlocks(task).map(block=>block.date).filter(date=>/^\d{4}-\d{2}-\d{2}$/.test(date||''));
 return dates.length?dates.reduce((latest,date)=>date>latest?date:latest):/^\d{4}-\d{2}-\d{2}$/.test(task.due||'')?task.due:'';
}
export function taskTimingState(task,today){
 const status=taskStatus(task);
 if(status!=='pending')return status==='done'?'completed':status;
 if(today&&taskOccursOn(task,today))return 'today';
 const date=taskScheduledDate(task);
 return !date?'undated':date<today?'overdue':date===today?'today':'upcoming';
}
export function taskOccursOn(task,date){return taskBlocks(task).length?taskBlocks(task).some(block=>block.date===date):task.due===date;}
export function scheduleError(task){
 if(task.status!==undefined&&!['pending','done','paused','skipped'].includes(task.status))return '任务状态无效。';
 if(task.scheduleBlocks===undefined)return '';
 const blocks=task.scheduleBlocks;if(!Array.isArray(blocks)||blocks.length>30)return '每项任务最多安排30个时段。';
 const ids=new Set();
 for(const block of blocks){
  if(!block||typeof block.id!=='string'||!/^[\w-]{1,80}$/.test(block.id)||ids.has(block.id))return '时段标识无效或重复。';ids.add(block.id);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(block.date)||Number.isNaN(Date.parse(block.date+'T12:00:00Z'))||new Date(block.date+'T12:00:00Z').toISOString().slice(0,10)!==block.date)return '时段日期无效。';
  if(clock(block.start)===null||clock(block.end)===null||clock(block.end)-clock(block.start)<5)return '时段结束时间必须晚于开始时间。';
  if(task.deadline&&block.date>task.deadline)return '安排日期不可超过任务截止日期。';
 }
 if(blocks.reduce((sum,b)=>sum+clock(b.end)-clock(b.start),0)>600)return '分段学习总时长最多600分钟。';
 if(blocks.some((a,i)=>blocks.some((b,j)=>j>i&&a.date===b.date&&a.start<b.end&&b.start<a.end)))return '同一任务的学习时段不能重叠。';
 return '';
}
export function normalizeTaskSchedule(task){
 const status=taskStatus(task);
 if(!Array.isArray(task.scheduleBlocks)||!task.scheduleBlocks.length)return {...task,status,done:status==='done'};
 const scheduleBlocks=task.scheduleBlocks.map(b=>({id:b.id,date:b.date,start:b.start,end:b.end})).sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start));
 const first=scheduleBlocks[0];
 return {...task,status,done:status==='done',scheduleBlocks,...(first?{due:first.date,start:first.start,end:first.end,minutes:scheduleBlocks.reduce((sum,b)=>sum+clock(b.end)-clock(b.start),0)}:{start:'',end:''})};
}
export function shiftTaskSchedule(task,date){
 const delta=(Date.parse(date)-Date.parse(task.due))/86400000;
 return normalizeTaskSchedule({...task,due:date,...(Array.isArray(task.scheduleBlocks)?{scheduleBlocks:task.scheduleBlocks.map(b=>({...b,date:new Date(Date.parse(b.date)+delta*86400000).toISOString().slice(0,10)}))}:{})});
}

// A split task has a day allocation in addition to its overall remaining effort.
export function remainingOnDay(task,date,sessions=[]){
 if(!isTaskActive(task)||!taskOccursOn(task,date))return 0;
 const remaining=taskRemainingMinutes(task);
 if(!task.scheduleBlocks?.length)return remaining;
 const recorded=sessions.reduce((sum,s)=>s.taskId===task.id&&s.date===date?sum+(s.taskProgressMinutes??s.minutes):sum,0);
 return Math.min(remaining,Math.max(0,taskDayView(task,date).minutes-recorded));
}

// A view of one day's work. Keep the original task for editing and actions.
export function taskDayView(task,date){
 const blocks=taskBlocks(task).filter(block=>!date||block.date===date)
   .sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start));
 return {
   start:blocks[0]?.start||'',
   slots:blocks.map(b=>b.start+'—'+b.end).join('、'),
   minutes:blocks.length?blocks.reduce((sum,b)=>sum+clock(b.end)-clock(b.start),0):task.minutes,
 };
}
