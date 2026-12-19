import {validateScheduleCapacity} from './schedule-capacity.mjs';
import {shiftTaskSchedule,isTaskActive,taskBlocks,taskScheduledDate} from './task-schedule.mjs';
import {taskConstraintError} from './task-constraints.mjs';
import {detectConflict,shiftDay,validateTaskFields} from './planner.mjs';
// Date changes are atomic: preserve fixed time slots and reject collisions.
export function rescheduleTasks(tasks,ids,date,state={}){
 try{if(shiftDay(date,0)!==date)throw Error();}catch{return {error:'请选择有效日期。'};}
 if(tasks.some(t=>ids.includes(t.id)&&t.locked))return {error:'所选任务含锁定安排，请先在任务编辑中解除锁定。'};
 const chosen=tasks.filter(t=>ids.includes(t.id)&&isTaskActive(t));
 if(!chosen.length)return {error:'请选择未完成的任务。'};
 const selected=new Set(chosen.map(t=>t.id));
 const next=tasks.map(t=>selected.has(t.id)?shiftTaskSchedule(t,date):t);
 for(const t of next.filter(t=>selected.has(t.id))){const invalid=validateTaskFields(t);if(invalid)return {error:invalid};const conflict=detectConflict(t,next,t.id);if(conflict)return {error:`与「${conflict.title}」的固定时段冲突，未修改任何任务。`};}
 for(const task of next){if(selected.has(task.id)||(task.dependsOn||[]).some(id=>selected.has(id))){const invalid=taskConstraintError(task,next);if(invalid)return {error:invalid};}}
 for(const task of next){
   if(!selected.has(task.id))continue;
   const last=taskScheduledDate(task);
   const goal=state.goals?.find(g=>g.id===task.goalId);
   if(goal?.deadline&&last>goal.deadline)return {error:'改期将超过关联目标截止日期，未修改任何任务。'};
   if(state.settings?.examToolsEnabled&&state.examDate&&last>state.examDate)return {error:'改期将超过考试日期，未修改任何任务。'};
   if(taskBlocks(task).length){
     const error=validateScheduleCapacity({...state,tasks:next},task);
     if(error)return {error};
   }
 }
 return {tasks:next,count:chosen.length,error:''};
}
