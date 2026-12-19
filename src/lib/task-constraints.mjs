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
  if(task.dependsOn==null||Array.isArray(task.dependsOn)&&!task.dependsOn.length)return '';
  const error='任务依赖存在循环或引用了不存在的任务';
  const all=new Map(tasks.map(item=>[item.id,item]));
  all.set(task.id,task);
  // A valid imported plan can have 20,000 tasks in one dependency chain.
  // Track the next edge per node instead of using the JavaScript call stack.
  const visiting=new Set([task.id]),done=new Set();
  const stack=[{item:task,index:0}];
  while(stack.length){
    const frame=stack.at(-1);
    const required=frame.item.dependsOn??[];
    if(!Array.isArray(required))return error;
    if(frame.index===required.length){
      visiting.delete(frame.item.id);
      done.add(frame.item.id);
      stack.pop();
      continue;
    }
    const id=required[frame.index++];
    if(done.has(id))continue;
    const item=all.get(id);
    if(!item||visiting.has(id))return error;
    visiting.add(id);
    stack.push({item,index:0});
  }
  return '';
}

// Only dependencies inside the selection affect traversal. The caller checks
// fixed, completed and missing predecessors against the full task list.
export function orderByDependencies(candidates, compare) {
  const ids = new Set(candidates.map(task => task.id));
  const waiting = new Map(), dependents = new Map(), ready = [];
  function insert(task) {
    let lo = 0, hi = ready.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (compare(ready[mid], task) > 0) lo = mid + 1;
      else hi = mid;
    }
    ready.splice(lo, 0, task);
  }
  for (const task of candidates) {
    const required = (task.dependsOn || []).filter(id => ids.has(id));
    if (!required.length) insert(task);
    else waiting.set(task.id, required.length);
    for (const id of required) {
      if (!dependents.has(id)) dependents.set(id, []);
      dependents.get(id).push(task);
    }
  }
  const ordered = [];
  while (ready.length) {
    const task = ready.pop();
    ordered.push(task);
    for (const next of dependents.get(task.id) || []) {
      const count = waiting.get(next.id) - 1;
      if (count) waiting.set(next.id, count);
      else {
        waiting.delete(next.id);
        insert(next);
      }
    }
  }
  return {ordered, pending:candidates.filter(task => waiting.has(task.id))};
}
