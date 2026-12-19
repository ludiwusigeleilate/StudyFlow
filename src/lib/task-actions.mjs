import {validateScheduleCapacity} from './schedule-capacity.mjs';
import {taskDetails} from './task-details.mjs';
import {normalizeTaskSchedule,shiftTaskSchedule,isTaskActive,taskBlocks,taskScheduledDate} from './task-schedule.mjs';
import {taskConstraintError,dependencyError} from './task-constraints.mjs';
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

// Validate the proposed final state once. A batch may complete an entire
// chain together, but cannot reopen only the prerequisite of a completed task.
export function taskChangeError(tasks, changedIds) {
  const changed = new Set(changedIds);
  const byId = new Map(tasks.map(t=>[t.id,t]));
  for (const task of tasks) {
    const affected = task.dependsOn?.some(id=>changed.has(id));
    if (!affected && !changed.has(task.id)) continue;
    if (task.done && task.dependsOn?.some(id=>!byId.get(id)?.done)) {
      return affected ? '已有完成的后续任务，请先取消其完成状态。' : '请先完成前置任务。';
    }
    if (taskBlocks(task).length) {
      const error = taskConstraintError(task,tasks);
      if (error) return error;
    }
  }
  return '';
}

export function restoreDeletedTasks(state, records) {
  const ids = new Set(state.tasks.map(t=>t.id));
  if (records.some(t=>ids.has(t.id))) return {error:'任务标识已被使用，未覆盖现有任务。'};
  const tasks = [...state.tasks,...records];
  const error = taskChangeError(tasks,records.map(t=>t.id));
  if (error) return {error};
  for (const task of records) {
    if (dependencyError(task,tasks)) return {error:'前置任务已变化，暂时无法恢复。'};
    const conflict = detectConflict(task,tasks,task.id);
    if (conflict) return {error:`时段已被「${conflict.title}」占用，请先调整安排再撤销。`};
  }
  return {tasks};
}

// Later occurrences own their progress. A bulk edit must not copy the
// selected occurrence's completed steps or overwrite historical work.
export function editableSeries(state, original) {
  const started = new Set((state.sessions || []).map(s=>s.taskId));
  if (state.focusDraft?.status && state.focusDraft.status!=='idle') started.add(state.focusDraft.taskId);
  return state.tasks.filter(task => task.id===original.id || (
    original.seriesId && task.seriesId===original.seriesId && task.seriesIndex>original.seriesIndex &&
    isTaskActive(task) && !task.locked && !task.actual && !started.has(task.id) &&
    !task.checklist?.some(step=>step.done)
  ));
}

export function seriesUpdate(task, original, fields) {
  const current = task.id===original.id;
  const delta = Math.round((Date.parse(task.due)-Date.parse(original.due))/86400000);
  const due = shiftDay(fields.due,delta);
  const blocks = fields.scheduleBlocks?.map((block,index)=>({
    ...block, date:shiftDay(block.date,delta),
    id:current ? block.id : (task.scheduleBlocks?.[index]?.id || globalThis.crypto.randomUUID())
  }));
  const result = {
    ...task,...fields,...taskDetails(fields),due,
    minutes:Number(fields.minutes),title:fields.title.trim(),
    scheduleBlocks:blocks?.length ? blocks : undefined
  };
  if (!current) {
    result.status=task.status;
    result.done=task.done;
    result.checklist=(fields.checklist||[]).map(step=>({...step,done:false}));
    if (original.remainingMinutes===fields.remainingMinutes) result.remainingMinutes=task.remainingMinutes;
  }
  return normalizeTaskSchedule(result);
}
