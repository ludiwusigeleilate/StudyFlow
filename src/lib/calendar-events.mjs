const DATE=/^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/;
const TIME=/^([01]\d|2[0-3]):[0-5]\d$/;
export function cleanEvents(input=[]){
 if(!Array.isArray(input)||input.length>5000)throw Error('日历事件数量无效');
 const ids=new Set();
 return input.map(event=>{
  if(!event||typeof event!=='object'||typeof event.id!=='string'||!event.id||event.id.length>80||ids.has(event.id))throw Error('事件标识无效或重复');
  ids.add(event.id);
  const title=String(event.title||'').trim();
  const parsedDate=typeof event.date==='string'&&DATE.test(event.date)?new Date(`${event.date}T12:00:00`):null;
  const validDate=!!parsedDate&&Number.isFinite(parsedDate.getTime())&&parsedDate.toISOString().slice(0,10)===event.date;
  if(!title||title.length>120||!validDate||!TIME.test(event.time))throw Error('请填写有效的事件名称、日期和时间');
  const minutesBefore=Number(event.minutesBefore??10);
  if(![0,5,10,15,30,60,120].includes(minutesBefore))throw Error('事件提醒时间无效');
  return {id:event.id,title,date:event.date,time:event.time,minutesBefore,sound:event.sound!==false,done:event.done===true};
 });
}

export function scheduledEventReminders(events=[],now=new Date()){
 return events.filter(event=>!event.done).flatMap(event=>{
  const start=new Date(`${event.date}T${event.time}:00`).getTime(),at=start-Number(event.minutesBefore||0)*60000;
  if(!Number.isFinite(at)||at>now.getTime()||now.getTime()-at>60000)return [];
  return [{id:event.id,title:event.title,sound:event.sound!==false,key:`${event.id}:${at}`}];
 });
}
