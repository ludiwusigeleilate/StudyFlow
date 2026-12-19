// Stable notification slots are reserved exclusively for task reminders.
export function scheduledTaskReminders(input,now=new Date()){
 if(!input?.enabled)return [];
 const tasks=Array.isArray(input.taskSchedule)?input.taskSchedule:[];
 return (Array.isArray(input.taskReminders)?input.taskReminders:[]).slice(0,100).flatMap((reminder,index)=>{
  const task=tasks.find(task=>task.id===reminder?.taskId&&!task.done);
  if(!task||!Number.isSafeInteger(task.id)||typeof task.title!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(task.due)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(task.start)||!Number.isInteger(reminder.minutesBefore)||reminder.minutesBefore<0||reminder.minutesBefore>1440)return [];
  const start=new Date(`${task.due}T${task.start}:00`),at=new Date(start.getTime()-reminder.minutesBefore*60000);
  if(!Number.isFinite(at.getTime())||at<=now)return [];
  return [{id:3000+index,taskId:task.id,title:task.title.slice(0,80),at,key:`${task.id}:${start.getTime()}:${reminder.minutesBefore}`}];
 });
}
