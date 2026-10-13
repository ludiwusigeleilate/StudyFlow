import {detectConflict,shiftDay,validateTaskFields} from './planner.mjs';
// Date changes are atomic: preserve fixed time slots and reject collisions.
export function rescheduleTasks(tasks,ids,date){
 try{if(shiftDay(date,0)!==date)throw Error();}catch{return {error:'请选择有效日期。'};}
 const chosen=tasks.filter(t=>ids.includes(t.id)&&!t.done);
 if(!chosen.length)return {error:'请选择未完成的任务。'};
 const selected=new Set(chosen.map(t=>t.id));
 const next=tasks.map(t=>selected.has(t.id)?{...t,due:date}:t);
 for(const t of next.filter(t=>selected.has(t.id))){const invalid=validateTaskFields(t);if(invalid)return {error:invalid};const conflict=detectConflict(t,next,t.id);if(conflict)return {error:`与「${conflict.title}」的固定时段冲突，未修改任何任务。`};}
 return {tasks:next,count:chosen.length,error:''};
}
