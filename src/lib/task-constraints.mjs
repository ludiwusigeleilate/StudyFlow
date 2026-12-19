import {taskBlocks,isTaskActive} from './task-schedule.mjs';
export function taskConstraintError(task,tasks){
 if(!isTaskActive(task)&&!task.done)return '';
 if(task.deadline&&[task.due,...taskBlocks(task).map(b=>b.date)].some(date=>date>task.deadline))return '安排日期超过任务截止日期';
 for(const id of task.dependsOn||[]){
  const before=tasks.find(item=>item.id===id);
  if(!before)return '前置任务不存在，请先修正依赖';
  if(before.done)continue;
  const blocks=taskBlocks(task),previous=taskBlocks(before);
  const first=blocks.map(b=>b.date+'T'+b.start).sort()[0],last=previous.map(b=>b.date+'T'+b.end).sort().at(-1);
  if(isTaskActive(before)&&first&&last&&last<=first)continue;
  return `需先完成或排好前置任务「${before.title}」`;
 }
 return '';
}
export function dependencyError(task,tasks){
 const all=new Map(tasks.map(item=>[item.id,item]));all.set(task.id,task);
 const visiting=new Set(),done=new Set();
 function visit(id){if(visiting.has(id))return true;if(done.has(id))return false;const item=all.get(id);if(!item)return true;visiting.add(id);for(const before of item.dependsOn||[])if(visit(before))return true;visiting.delete(id);done.add(id);return false;}
 return visit(task.id)?'任务依赖存在循环或引用了不存在的任务':'';
}
