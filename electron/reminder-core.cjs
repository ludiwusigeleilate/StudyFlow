'use strict';

const DEFAULT = Object.freeze({
  enabled: true,
  time: '10:00',
  autoStart: false,
  taskTitles: [],
  taskSchedule: [],
  taskReminders: [],
  taskReminderFired: [],
  events: [],
  eventReminderFired: [],
  lastFiredDate: '',
});

function validTime(time) {
  if (typeof time !== 'string' || !/^\d{2}:\d{2}$/.test(time)) return false;
  const [hour, minute] = time.split(':').map(Number);
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
}

function validDate(value) {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(value+'T12:00:00Z');
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}

function normalizeReminder(input = {}, previous = DEFAULT) {
  const data = input && typeof input === 'object' ? input : {};
  const titles = Array.isArray(data.taskTitles) ? data.taskTitles : previous.taskTitles;
  const schedule = Array.isArray(data.taskSchedule) ? data.taskSchedule : previous.taskSchedule;
  return {
    enabled: typeof data.enabled === 'boolean' ? data.enabled : previous.enabled,
    time: validTime(data.time) ? data.time : previous.time,
    autoStart: typeof data.autoStart === 'boolean' ? data.autoStart : previous.autoStart,
    taskTitles: titles.filter(t => typeof t === 'string').slice(0, 32).map(t => t.slice(0, 80)),
    taskSchedule: schedule.filter(t => t && typeof t === 'object' && typeof t.title === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.due))
      .slice(0, 500).map(t => ({ id:Number.isSafeInteger(t.id)?t.id:null, due: t.due, start:validTime(t.start)?t.start:'', done:t.done===true, title: t.title.slice(0, 80),
        ...(Array.isArray(t.slots)?{slots:t.slots.filter(b=>validDate(b?.due)&&validTime(b.start)).slice(0,30).map(b=>({due:b.due,start:b.start}))}:{})
      })),
    taskReminders: (Array.isArray(data.taskReminders)?data.taskReminders:previous.taskReminders||[]).filter(r=>r&&Number.isSafeInteger(r.taskId)&&r.taskId>0&&Number.isInteger(r.minutesBefore)&&r.minutesBefore>=0&&r.minutesBefore<=1440).slice(0,100).map(r=>({taskId:r.taskId,minutesBefore:r.minutesBefore})),
    taskReminderFired: (Array.isArray(previous.taskReminderFired)?previous.taskReminderFired:[]).filter(key=>typeof key==='string').slice(-200),
    events: (Array.isArray(data.events)?data.events:previous.events||[]).filter(e=>e&&typeof e.id==='string'&&typeof e.title==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(e.date)&&validTime(e.time)&&Number.isInteger(e.minutesBefore)&&e.minutesBefore>=0&&e.minutesBefore<=120).slice(0,5000).map(e=>({id:e.id.slice(0,80),title:e.title.slice(0,120),date:e.date,time:e.time,minutesBefore:e.minutesBefore,sound:e.sound!==false,done:e.done===true})),
    eventReminderFired: (Array.isArray(previous.eventReminderFired)?previous.eventReminderFired:[]).filter(key=>typeof key==='string').slice(-500),
    lastFiredDate: typeof previous.lastFiredDate === 'string' ? previous.lastFiredDate : '',
  };
}

function localDateKey(date) {
  const pad = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function shouldFireReminder(settings, date) {
  if (!settings.enabled) return false;
  const at = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return settings.time === at && settings.lastFiredDate !== localDateKey(date);
}

function reminderText(titles) {
  const pending = titles.filter(Boolean);
  if (pending.length === 0) return '今天还没有待完成任务，打开 StudyFlow 制定学习计划吧。';
  return `今日 ${pending.length} 项待完成：${pending.slice(0, 3).join('、')}${pending.length > 3 ? ' 等' : ''}`.slice(0, 180);
}

function dueTitles(settings, date) {
  // `taskTitles` is retained for compatibility with older prototype states.
  if (!Array.isArray(settings.taskSchedule)) return settings.taskTitles || [];
  const today=localDateKey(date);
  return settings.taskSchedule.filter(item => !item.done && (item.slots?.length
    ? item.slots.some(slot=>slot.due===today) : item.due===today)).map(item => item.title);
}

module.exports = { DEFAULT, validTime, normalizeReminder, localDateKey, shouldFireReminder, reminderText, dueTitles };

function dueTaskReminders(settings,now=new Date()){
 if(!settings.enabled)return [];
 const tasks=new Map((settings.taskSchedule||[]).map(task=>[task.id,task]));
 const fired=new Set(settings.taskReminderFired||[]);
 const alerts=[];
 for(const reminder of settings.taskReminders||[]){
  const task=tasks.get(reminder.taskId);
  if(!task||task.done)continue;
  for(const slot of task.slots?.length?task.slots:[task]){
   if(!validDate(slot.due)||!validTime(slot.start))continue;
   const start=new Date(`${slot.due}T${slot.start}:00`).getTime();
   const at=start-reminder.minutesBefore*60000,key=`${task.id}:${start}:${reminder.minutesBefore}`;
   if(!Number.isFinite(at)||at>now.getTime()||now.getTime()-at>60000||fired.has(key))continue;
   fired.add(key);
   alerts.push({key,title:task.title});
  }
 }
 return alerts;
}
module.exports.dueTaskReminders=dueTaskReminders;
function dueEventReminders(settings,now=new Date()){
 return (settings.events||[]).flatMap(event=>{
  if(event.done)return [];
  const at=new Date(`${event.date}T${event.time}:00`).getTime()-event.minutesBefore*60000,key=`${event.id}:${at}`;
  if(!Number.isFinite(at)||at>now.getTime()||now.getTime()-at>60000||(settings.eventReminderFired||[]).includes(key))return [];
  return [{key,title:event.title,sound:event.sound}];
 });
}
module.exports.dueEventReminders=dueEventReminders;
