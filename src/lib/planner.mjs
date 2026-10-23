// Pure, deterministic scheduling rules. No database or UI dependencies.
import {dayCapacity,findFreeSlot,isTaskProtected} from './schedule-capacity.mjs';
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
  const title = String(data.title || '').trim();
  const duration = Number(data.minutes);
  if (!title || title.length > 60) return '任务名称需填写，最多 60 字。';
  if(data.description!=null&&(typeof data.description!=='string'||data.description.length>4000))return '任务说明最多 4000 字。';
  if(data.checklist!=null&&(!Array.isArray(data.checklist)||data.checklist.length>20||data.checklist.some(s=>!s||typeof s.title!=='string'||!s.title.trim()||s.title.length>120||typeof s.id!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(s.id))) )return '最多 20 个步骤，每个步骤需填写且不超过 120 字。';
  if(data.checklist&&new Set(data.checklist.map(s=>s.id)).size!==data.checklist.length)return '步骤标识重复，请重新添加。';
  if (!validSubject(data.subject)) return '请选择有效科目。';
  if (!PRIORITIES.includes(data.priority)) return '请选择有效优先级。';
  try {
    if (shiftDay(data.due, 0) !== data.due) return '请选择有效日期。';
  } catch { return '请选择有效日期。'; }
  if (!Number.isInteger(duration) || duration < 5 || duration > 600) return '预计时长需为 5–600 分钟。';
  if (data.start || data.end) {
    const a = toMinute(data.start), b = toMinute(data.end);
    if (a === null || b === null || a >= b) return '结束时间必须晚于开始时间。';
    if (b - a !== duration) return '固定时间段与预计时长必须一致。';
  }
  return '';
}

export function detectConflict(candidate, tasks, ignoreId = null) {
  if (!candidate.start || !candidate.end) return null;
  return tasks.find(task => task.due === candidate.due && task.id !== ignoreId && overlaps(task, candidate)) || null;
}

export function repeatDates(day, rule, count) {
  if (!['none', 'daily', 'weekdays', 'weekly'].includes(rule)) throw new Error('不支持的重复方式');
  if (!Number.isInteger(count) || count < 1 || count > 30) throw new Error('重复次数必须为 1–30');
  if (rule === 'none') return [day];
  const result = [day];
  let cursor = day;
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
  const created = dates.map(due => ({
    id: nextId++, title: String(fields.title).trim(), subject: fields.subject,
    minutes: Number(fields.minutes), done: false, actual: 0, priority: fields.priority,
    due, start: fields.start || '', end: fields.end || '',
    ...taskDetails(fields),
  }));
  const withoutEdited = tasks.filter(t => t.id !== editId);
  for (const candidate of created) {
    const conflict = detectConflict(candidate, [...withoutEdited, ...created.filter(t => t.id !== candidate.id)]);
    if (conflict) return { created: [], error: `${candidate.due} 的 ${candidate.start}–${candidate.end} 与「${conflict.title}」冲突。` };
  }
  return { created, error: '' };
}

export function createTaskBatch(tasks, fieldsList) {
  if (!Array.isArray(fieldsList) || !fieldsList.length || fieldsList.length > 30) {
    return { created: [], error: '每次可添加 1–30 项任务。' };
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

export function suggestSchedule(tasks, day, breakMinutes = 10) {
  if(!Array.isArray(tasks)){
    const state=tasks,options=typeof breakMinutes==='object'?breakMinutes:{};
    const candidates=state.tasks.filter(t=>t.due===day&&!isTaskProtected(state,t))
      .sort((a,b)=>PRIORITIES.indexOf(a.priority)-PRIORITIES.indexOf(b.priority)||b.minutes-a.minutes||a.id-b.id);
    const capacity=dayCapacity(state,day,{},options.now||new Date());
    if(capacity.load>capacity.budget)return {assignments:[],unscheduled:candidates};
    capacity.remaining+=candidates.reduce((sum,t)=>sum+Number(t.minutes),0);
    const assignments=[],unscheduled=[];
    for(const task of candidates){
      const slot=findFreeSlot(capacity,Number(task.minutes),options);
      if(!slot){unscheduled.push(task);continue;}
      capacity.busy.push([slot.start,slot.end]);capacity.remaining-=task.minutes;
      assignments.push({id:task.id,title:task.title,start:toClock(slot.start),end:toClock(slot.end),due:day});
    }
    return {assignments,unscheduled};
  }
  const candidates = tasks.filter(t => t.due === day && !t.done && !(t.start && t.end))
    .sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || b.minutes - a.minutes || a.id - b.id);
  const occupied = tasks.filter(t => t.due === day && t.start && t.end).map(t => ({ start: toMinute(t.start), end: toMinute(t.end) }))
    .filter(t => t.start !== null && t.end !== null && t.start < t.end);
  const assignments = [], unscheduled = [];
  for (const task of candidates) {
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
export function suggestRecovery(tasks, today = localDay(), { dailyBudget = 360, horizon = 7 } = {}) {
  if (shiftDay(today, 0) !== today) throw new Error('日期无效');
  if (!Number.isInteger(dailyBudget) || dailyBudget < 30 || dailyBudget > 960) throw new Error('每日预算超出范围');
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > 30) throw new Error('恢复天数超出范围');
  const days = Array.from({length:horizon}, (_,i) => shiftDay(today,i+1));
  const usage = new Map(days.map(day => [day, tasks.filter(task => task.due === day)
    .reduce((total,task) => total + (Number(task.minutes)||0), 0)]));
  const overdue = tasks.filter(task => !task.done && task.due < today);
  const movable = overdue.filter(task => !(task.start && task.end))
    .sort((a,b) => PRIORITIES.indexOf(a.priority)-PRIORITIES.indexOf(b.priority)
      || a.due.localeCompare(b.due) || a.id-b.id);
  const assignments = [];
  const skipped = overdue.filter(task => task.start && task.end).map(task => ({...task,reason:'固定时段任务需手动调整'}));
  for (const task of movable) {
    const duration = Number(task.minutes);
    if (!Number.isInteger(duration) || duration < 5 || duration > 600) {
      skipped.push({...task,reason:'预计时长无效'});continue;
    }
    const day = days.find(date => usage.get(date)+duration <= dailyBudget);
    if (!day) {skipped.push({...task,reason:'未来 7 天容量不足'});continue;}
    usage.set(day,usage.get(day)+duration);
    assignments.push({id:task.id,title:task.title,subject:task.subject,from:task.due,due:day,minutes:duration});
  }
  return { assignments, skipped, backlog:overdue.length, dailyBudget, days:days.map(date => ({date,minutes:usage.get(date)})) };
}
