import {taskBlocks,isTaskActive,scheduleError,normalizeTaskSchedule,shiftTaskSchedule} from './task-schedule.mjs';
import {dependencyError,taskConstraintError,orderByDependencies} from './task-constraints.mjs';
// Pure, deterministic scheduling rules. No database or UI dependencies.
import {dayCapacity,findFreeSlot,isTaskProtected} from './schedule-capacity.mjs';
import {canonicalDate} from './growth-contract.mjs';
import {taskDetails} from './task-details.mjs';
import {DEFAULT_SUBJECTS,validSubject} from './subjects.mjs';
export const SUBJECTS = DEFAULT_SUBJECTS;
export const PRIORITIES = ['高', '中', '低'];

export function localDay(date = new Date()) {
  const pad = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function shiftDay(day, delta) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('日期格式无效');
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) throw new Error('日期格式无效');
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

export function toMinute(clock) {
  if (typeof clock !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)) return null;
  return Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
}

export function toClock(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

export function overlaps(a, b) {
  const as = toMinute(a.start), ae = toMinute(a.end);
  const bs = toMinute(b.start), be = toMinute(b.end);
  return as !== null && ae !== null && bs !== null && be !== null && as < be && bs < ae;
}

export function validateTaskFields(data) {
  const blockError=scheduleError(data);if(blockError)return blockError;
  if(data.category!==undefined&&data.category!==''&&!['learning','work','life'].includes(data.category))return '请选择有效任务类别。';
  if(data.deadline&&(!canonicalDate(data.deadline)||data.due>data.deadline))return '安排日期不可超过任务截止日期。';
  if(data.remainingMinutes!==undefined&&(!Number.isInteger(data.remainingMinutes)||data.remainingMinutes<0||data.remainingMinutes>600))return '剩余工作量需为0–600分钟。';
  if(data.dependsOn!==undefined&&(!Array.isArray(data.dependsOn)||data.dependsOn.length>30||data.dependsOn.some(id=>!Number.isSafeInteger(id)||id<=0)||new Set(data.dependsOn).size!==data.dependsOn.length))return '前置任务列表无效或重复。';
  const title = String(data.title || '').trim();
  const duration = Number(data.minutes);
  if (!title || title.length > 60) return '任务名称需填写，最多 60 字。';
  if(data.description!=null&&(typeof data.description!=='string'||data.description.length>4000))return '任务说明最多 4000 字。';
  if(data.checklist!=null&&(!Array.isArray(data.checklist)||data.checklist.length>20||data.checklist.some(s=>!s||typeof s.title!=='string'||!s.title.trim()||s.title.length>120||typeof s.id!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(s.id))) )return '最多 20 个步骤，每个步骤需填写且不超过 120 字。';
  if(data.checklist&&new Set(data.checklist.map(s=>s.id)).size!==data.checklist.length)return '步骤标识重复，请重新添加。';
  if (data.subject!=null&&data.subject!==''&&!validSubject(data.subject)) return '请选择有效科目。';
  if (!PRIORITIES.includes(data.priority)) return '请选择有效优先级。';
  try {
    if (shiftDay(data.due, 0) !== data.due) return '请选择有效日期。';
  } catch { return '请选择有效日期。'; }
  if (!Number.isInteger(duration) || duration < 5 || duration > 600) return '预计时长需为 5–600 分钟。';
  if (!data.scheduleBlocks?.length && (data.start || data.end)) {
    const a = toMinute(data.start), b = toMinute(data.end);
    if (a === null || b === null || a >= b) return '结束时间必须晚于开始时间。';
    if (b - a !== duration) return '固定时间段与预计时长必须一致。';
  }
  return '';
}

export function detectConflict(candidate, tasks, ignoreId = null) {
  if(!isTaskActive(candidate)&&!candidate.done)return null;
  return tasks.find(task => task.id !== ignoreId && (isTaskActive(task)||task.done) && taskBlocks(candidate).some(a=>taskBlocks(task).some(b=>a.date===b.date&&overlaps(a,b)))) || null;
}

export function repeatDates(day, rule, count) {
  if (!['none', 'daily', 'weekdays', 'weekly'].includes(rule)) throw new Error('不支持的重复方式');
  if (!Number.isInteger(count) || count < 1 || count > 365) throw new Error('重复次数必须为 1–365');
  if (!canonicalDate(day)) throw new Error('请选择有效日期。');
  if (rule === 'none') return [day];
  let cursor = day;
  if (rule === 'weekdays') {
    const weekday = new Date(day+'T12:00:00Z').getUTCDay();
    if (weekday === 0 || weekday === 6) cursor = shiftDay(day, weekday === 6 ? 2 : 1);
  }
  const result = [cursor];
  while (result.length < count) {
    cursor = shiftDay(cursor, rule === 'weekly' ? 7 : 1);
    if (rule === 'weekdays') {
      const weekday = new Date(`${cursor}T12:00:00Z`).getUTCDay();
      if (weekday === 0 || weekday === 6) continue;
    }
    result.push(cursor);
  }
  return result;
}

export function createTaskInstances(tasks, fields, rule = 'none', count = 1, editId = null) {
  const error = validateTaskFields(fields);
  if (error) return { created: [], error };
  const dates = repeatDates(fields.due, rule, rule === 'none' ? 1 : count);
  const highestId = tasks.reduce((max, t) => Math.max(max, Number(t.id) || 0), 0);
  let nextId = Math.max(Date.now(), highestId + 1);
  if(!Number.isSafeInteger(nextId+dates.length-1))return {created:[],error:'任务标识已达上限。'};
  const seriesId=rule==='none'?undefined:`series-${nextId}-${Math.random().toString(36).slice(2,8)}`;
  const created = dates.map((due,index) => normalizeTaskSchedule({
    id: nextId++, ...(seriesId?{seriesId,seriesIndex:index,seriesRule:rule}:{}), ...(fields.status?{status:fields.status,done:fields.status==='done'}:{}), title: String(fields.title).trim(), subject: fields.subject||'',
    minutes: Number(fields.minutes), done: fields.status==='done', actual: 0, priority: fields.priority,
    due, start: fields.start || '', end: fields.end || '',
    ...taskDetails(shiftTaskSchedule({...fields,category:fields.category||'learning',...(Array.isArray(fields.scheduleBlocks)&&editId===null?{scheduleBlocks:fields.scheduleBlocks.map(b=>({...b,id:globalThis.crypto.randomUUID()}))}:{})},due)),
  }));
  const withoutEdited = tasks.filter(t => t.id !== editId);
  for (const candidate of created) {
    const invalid=validateTaskFields(candidate);if(invalid)return {created:[],error:invalid};
    const related=[...withoutEdited,...created];const dependency=dependencyError(candidate,related);if(dependency)return {created:[],error:dependency};if(candidate.start||candidate.scheduleBlocks?.length){const constraint=taskConstraintError(candidate,related);if(constraint)return {created:[],error:constraint};}
    const conflict = detectConflict(candidate, [...withoutEdited, ...created.filter(t => t.id !== candidate.id)]);
    if (conflict) return { created: [], error: `${candidate.due} 的 ${candidate.start}–${candidate.end} 与「${conflict.title}」冲突。` };
  }
  return { created, error: '' };
}

export function createTaskBatch(tasks, fieldsList) {
  if (!Array.isArray(fieldsList) || !fieldsList.length || fieldsList.length > 365) {
    return { created: [], error: '每次可添加 1–365 项任务。' };
  }
  const created = [];
  for (const [index, fields] of fieldsList.entries()) {
    const result = createTaskInstances([...tasks, ...created], fields);
    if (result.error) return { created: [], error: `第 ${index + 1} 项：${result.error}` };
    created.push(...result.created);
  }
  return { created, error: '' };
}

const WINDOWS = [[8 * 60, 12 * 60], [14 * 60, 18 * 60], [19 * 60, 22 * 60]];

function scheduleDay(state, day, options) {
  const now = options.now || new Date();
  const candidates = state.tasks.filter(task => task.due === day && !isTaskProtected(state, task));
  const compare = (a,b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority)
    || b.minutes - a.minutes || a.id - b.id;
  const {ordered, pending} = orderByDependencies(candidates, compare);
  const records = new Map(state.tasks.map(task => [task.id,task]));
  const capacity = dayCapacity(state,day,{},now);
  const assignments = [], unscheduled = [];
  const exam = state.settings?.examToolsEnabled && state.examDate;
  const latestEnd = new Map();
  for (const task of state.tasks) {
    if (!isTaskActive(task) || !task.dependsOn?.length) continue;
    for (const block of taskBlocks(task)) {
      if (block.date > day) continue;
      const end = block.date < day ? 0 : toMinute(block.start);
      for (const id of task.dependsOn) latestEnd.set(id, Math.min(latestEnd.get(id) ?? 1440, end));
    }
  }
  // These tasks are already included in load. Do not charge them twice.
  capacity.remaining += candidates.reduce((sum,t)=>sum+(Number(t.minutes)||0),0);
  for (const task of ordered) {
    const goal = state.goals?.find(g=>g.id===task.goalId);
    const skip = reason => unscheduled.push({...task,reason});
    if (day < localDay(now)) { skip('日期已过，请先改期'); continue; }
    if ([task.deadline,goal?.deadline,exam].some(limit=>limit && day>limit)) {
      skip('超过任务、目标或考试截止日期'); continue;
    }
    const previous = (task.dependsOn || []).map(id => records.get(id));
    if (previous.some(t => !t || (!t.done && (!isTaskActive(t) || !taskBlocks(t).length)))) {
      skip('请先完成或安排前置任务'); continue;
    }
    const blocks = previous.filter(t => !t.done).flatMap(taskBlocks);
    if (blocks.some(b=>b.date>day)) { skip('前置任务在之后的日期才结束'); continue; }
    if (!capacity.enabled) { skip('常用时间表中当天没有学习时段'); continue; }
    if (capacity.load > capacity.budget) {
      skip(`当天超出可用容量 ${capacity.load-capacity.budget} 分钟，请改期或拆分任务`); continue;
    }
    const minStart = Math.max(options.minStart||0,...blocks.filter(b=>b.date===day).map(b=>toMinute(b.end)));
    const slot = findFreeSlot(capacity,Number(task.minutes),{...options,minStart});
    if (!slot) { skip(`没有连续 ${task.minutes} 分钟的空档，可拆分时段或改期`); continue; }
    if (slot.end > latestEnd.get(task.id)) { skip('无法赶在后续任务开始前完成'); continue; }
    capacity.busy.push([slot.start,slot.end]);
    capacity.remaining -= task.minutes;
    const assignment = {id:task.id,title:task.title,start:toClock(slot.start),end:toClock(slot.end),due:day};
    records.set(task.id,assignment);
    assignments.push(assignment);
  }
  for (const task of pending) unscheduled.push({...task,reason:'任务依赖存在循环，请检查前置任务'});
  return {assignments,unscheduled};
}

export function suggestSchedule(tasks, day, breakMinutes = 10) {
  if (!Array.isArray(tasks)) return scheduleDay(tasks,day,
    breakMinutes && typeof breakMinutes==='object' ? breakMinutes : {breakMinutes});
  const candidates = tasks.filter(t => t.due === day && isTaskActive(t) && !t.locked && !(t.start && t.end))
    .sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || b.minutes - a.minutes || a.id - b.id);
  const occupied = tasks.filter(t => isTaskActive(t)||t.done).flatMap(t=>taskBlocks(t).filter(b=>b.date===day)).map(t => ({ start: toMinute(t.start), end: toMinute(t.end) }))
    .filter(t => t.start !== null && t.end !== null && t.start < t.end);
  const assignments = [], unscheduled = [];
  for (const task of candidates) {
    if(task.dependsOn?.some(id=>!tasks.find(item=>item.id===id)?.done)||task.deadline&&day>task.deadline){unscheduled.push({...task,reason:'前置任务未完成或超过截止日期'});continue;}
    const duration = Number(task.minutes);
    if (!Number.isInteger(duration) || duration < 5 || duration > 600) { unscheduled.push(task); continue; }
    let slot = null;
    for (const [opening, closing] of WINDOWS) {
      // Five-minute granularity; every assignment has a ten-minute buffer from others.
      for (let start = opening; start + duration <= closing; start += 5) {
        const end = start + duration;
        if (occupied.every(range => end + breakMinutes <= range.start || start >= range.end + breakMinutes)) {
          slot = { start, end }; break;
        }
      }
      if (slot) break;
    }
    if (!slot) { unscheduled.push(task); continue; }
    occupied.push(slot);
    assignments.push({ id: task.id, title: task.title, start: toClock(slot.start), end: toClock(slot.end), due: day });
  }
  return { assignments, unscheduled };
}

/** A preview-only recovery planner for unfinished, overdue tasks.
 * Does not silently move today's tasks, fixed time blocks, or completed work.
 * The plan is deterministic so the UI can recheck it just before applying. */
export function suggestRecovery(tasks, today = localDay(), { horizon = 7 } = {}) {
  if (shiftDay(today, 0) !== today) throw new Error('日期无效');
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > 30) throw new Error('恢复天数超出范围');
  const days = Array.from({length:horizon}, (_,i) => shiftDay(today,i+1));
  const usage = new Map(days.map(day => [day, tasks.filter(task => task.due === day)
    .reduce((total,task) => total + (Number(task.minutes)||0), 0)]));
  const overdue = tasks.filter(task => isTaskActive(task) && !task.scheduleBlocks?.length && task.due < today);
  const movable = overdue.filter(task => !task.locked && !(task.start && task.end)&&!(task.dependsOn||[]).some(id=>!tasks.find(item=>item.id===id)?.done))
    .sort((a,b) => PRIORITIES.indexOf(a.priority)-PRIORITIES.indexOf(b.priority)
      || a.due.localeCompare(b.due) || a.id-b.id);
  const assignments = [];
  const skipped = overdue.filter(task => task.locked || task.start && task.end||(task.dependsOn||[]).some(id=>!tasks.find(item=>item.id===id)?.done)).map(task => ({...task,reason:'固定时段任务需手动调整'}));
  for (const task of movable) {
    const duration = Number(task.minutes);
    if (!Number.isInteger(duration) || duration < 5 || duration > 600) {
      skipped.push({...task,reason:'预计时长无效'});continue;
    }
    const day = days.find(date => (!task.deadline||date<=task.deadline));
    if (!day) {skipped.push({...task,reason:'任务截止日期早于可安排日期'});continue;}
    usage.set(day,usage.get(day)+duration);
    assignments.push({id:task.id,title:task.title,subject:task.subject,from:task.due,due:day,minutes:duration});
  }
  return { assignments, skipped, backlog:overdue.length, days:days.map(date => ({date,minutes:usage.get(date)})) };
}
