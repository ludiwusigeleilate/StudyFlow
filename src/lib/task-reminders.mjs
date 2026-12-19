import {isTaskActive,taskBlocks} from './task-schedule.mjs';
import {canonicalDate} from './growth-contract.mjs';

// Keep one record per task for daily counts. Multiple blocks on the same
// date still get their own alerts. Do not copy notes into notification data.
export function reminderSchedule(tasks) {
  return tasks.filter(isTaskActive).map(task=>{
    const blocks=taskBlocks(task);
    return {
      id:task.id,title:task.title,due:task.due,start:task.start,
      ...(task.scheduleBlocks?.length ? {slots:blocks.map(b=>({due:b.date,start:b.start}))} : {})
    };
  });
}

export function scheduledTaskReminders(input,now=new Date()){
  if(!input?.enabled)return [];
  const tasks=new Map((Array.isArray(input.taskSchedule)?input.taskSchedule:[])
    .filter(task=>task && !task.done && Number.isSafeInteger(task.id) && typeof task.title==='string')
    .map(task=>[task.id,task]));
  const upcoming=new Map();
  const reminders=Array.isArray(input.taskReminders)?input.taskReminders.slice(0,100):[];
  for(const reminder of reminders){
    const task=tasks.get(reminder?.taskId);
    if(!task||!Number.isInteger(reminder.minutesBefore)||reminder.minutesBefore<0||reminder.minutesBefore>1440)continue;
    const slots=Array.isArray(task.slots)&&task.slots.length?task.slots.slice(0,30):[task];
    for(const slot of slots){
      if(!canonicalDate(slot?.due)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.start))continue;
      const start=new Date(`${slot.due}T${slot.start}:00`);
      const at=new Date(start.getTime()-reminder.minutesBefore*60000);
      if(!Number.isFinite(at.getTime())||at<=now)continue;
      const key=`${task.id}:${start.getTime()}:${reminder.minutesBefore}`;
      upcoming.set(key,{taskId:task.id,title:task.title.slice(0,80),at,key});
    }
  }
  // IDs 3000–3099 are reserved for task notifications on mobile.
  return [...upcoming.values()].sort((a,b)=>a.at-b.at).slice(0,100)
    .map((item,index)=>({...item,id:3000+index}));
}
