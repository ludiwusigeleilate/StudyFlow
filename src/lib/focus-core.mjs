import {validSubject} from './subjects.mjs';
import { localDay } from './planner.mjs';
import {taskRemainingMinutes,removeTaskFocusMinutes} from './task-progress.mjs';

export const POMODORO_SECONDS = 25 * 60;
export const MIN_COUNTDOWN_MINUTES = 5;
export const MAX_COUNTDOWN_MINUTES = 600;
export const FOCUS_CHECKPOINT_MS = 15_000;
export const FOCUS_INTERRUPTION_MS = 45_000;

export function emptyFocus(taskId = null, subject = '', mode = 'stopwatch', free = false, customMinutes = 25) {
  return { taskId, subject, mode, free, customMinutes:normalizeMinutes(customMinutes), status: 'idle', segments: [], activeStart: null, interrupted: false };
}

function normalizeMinutes(value){const minutes=Number(value);return Number.isFinite(minutes)?Math.min(MAX_COUNTDOWN_MINUTES,Math.max(MIN_COUNTDOWN_MINUTES,Math.round(minutes))):25;}

function validTimestamp(value) {
  return Number.isSafeInteger(value) && value > 0 && value < 8_640_000_000_000_000;
}

export function normalizeFocus(raw, tasks) {
  const safeTasks = Array.isArray(tasks) ? tasks : [];
  const today=localDay();
  const preferred = safeTasks.find(t => !t.done&&t.status!=='paused'&&t.status!=='skipped'&&(t.scheduleBlocks?.some(block=>block.date===today)||(!t.scheduleBlocks?.length&&t.due===today))) || safeTasks.find(t => !t.done&&t.status!=='paused'&&t.status!=='skipped') || safeTasks[0];
  const free=raw?.free===true&&validSubject(raw?.subject);
  let taskId = free?null:Number.isSafeInteger(raw?.taskId) && raw.taskId > 0 ? raw.taskId : preferred?.id ?? null;
  let match = safeTasks.find(t => t.id === taskId);
  const hasProgress=Array.isArray(raw?.segments)&&raw.segments.length>0;
  const occursToday=task=>task&&(task.scheduleBlocks?.some(block=>block.date===today)||(!task.scheduleBlocks?.length&&task.due<=today));
  if(!free&&raw?.status==='idle'&&!hasProgress&&match&&!occursToday(match)&&preferred){taskId=preferred.id;match=preferred;}
  const subject = validSubject(raw?.subject) ? raw.subject : match?.subject || '';
  const mode = ['pomodoro','task-countdown','countdown'].includes(raw?.mode) ? raw.mode : 'stopwatch';
  const customMinutes=normalizeMinutes(raw?.customMinutes);
  const status = ['idle','paused','running'].includes(raw?.status) ? raw.status : 'idle';
  const sourceSegments = (Array.isArray(raw?.segments) ? raw.segments : []).slice(0, 1500)
    .filter(s => Array.isArray(s) && validTimestamp(s[0]) && validTimestamp(s[1]) && s[1] > s[0] && s[1] - s[0] <= 12 * 60 * 60 * 1000)
    .map(s => [s[0], s[1]])
    .sort((a,b) => a[0] - b[0]);
  const segments = [];
  for (const [rawStart,end] of sourceSegments) {
    const start=Math.max(rawStart,segments.at(-1)?.[1] || rawStart);
    if (end>start) segments.push([start,end]);
  }
  const activeStart = validTimestamp(raw?.activeStart) ? raw.activeStart : null;
  if(Array.isArray(tasks)&&!free&&status!=='running'&&!segments.length&&!match){
    return emptyFocus(preferred?.id??null,preferred?.subject||'',mode);
  }
  return { taskId, subject, mode, free, status: status === 'running' && activeStart === null ? 'paused' : status,
    segments, activeStart: status === 'running' ? activeStart : null, customMinutes, interrupted: !!raw?.interrupted };
}

export function focusTargetSeconds(raw, task){
  const draft=normalizeFocus(raw);
  if(draft.mode==='pomodoro')return POMODORO_SECONDS;
  if(draft.mode==='countdown')return draft.customMinutes*60;
  if(draft.mode==='task-countdown'){
    const remaining=taskRemainingMinutes(task);
    return remaining>0?Math.min(MAX_COUNTDOWN_MINUTES,remaining)*60:null;
  }
  return null;
}

export function removeFocusSession(state,id){
  const session=state.sessions.find(s=>s.id===id);
  if(!session)return {sessions:state.sessions,tasks:state.tasks};
  return {sessions:state.sessions.filter(s=>s.id!==id),tasks:state.tasks.map(t=>t.id===session.taskId?removeTaskFocusMinutes(t,session):t)};
}

export function restoreFocus(raw, tasks = []) {
  const draft = normalizeFocus(raw, tasks);
  // After a process crash/restart, only checkpointed intervals are verifiable.
  // Never count the offline gap; let the student choose when to resume.
  return draft.status === 'running'
    ? { ...draft, status: 'paused', activeStart: null, interrupted: true }
    : draft;
}

export function appendSegment(segments, start, end) {
  if (!validTimestamp(start) || !validTimestamp(end) || end <= start) return segments.map(s => [...s]);
  const result = segments.map(s => [...s]);
  const last = result[result.length - 1];
  if (last && last[1] === start && end - last[0] <= 12 * 60 * 60 * 1000) last[1] = end;
  else result.push([start, end]);
  return result;
}

export function focusElapsedSeconds(raw, now = Date.now()) {
  const draft = normalizeFocus(raw);
  const recorded = draft.segments.reduce((sum,s) => sum + s[1] - s[0], 0);
  const live = draft.status === 'running' && draft.activeStart !== null ? Math.max(0, now - draft.activeStart) : 0;
  return Math.floor((recorded + live) / 1000);
}

export function startFocus(raw, now = Date.now()) {
  const draft = normalizeFocus(raw);
  if ((!draft.taskId&&!draft.free) || draft.status === 'running') return draft;
  return { ...draft, status: 'running', activeStart: now, interrupted: false };
}

export function pauseFocus(raw, now = Date.now()) {
  const draft = normalizeFocus(raw);
  if (draft.status !== 'running') return draft;
  return { ...draft, status: 'paused', activeStart: null,
    segments: appendSegment(draft.segments, draft.activeStart, now) };
}

export function checkpointFocus(raw, now = Date.now()) {
  const draft = normalizeFocus(raw);
  if (draft.status !== 'running') return draft;
  return { ...draft, activeStart: now,
    segments: appendSegment(draft.segments, draft.activeStart, now) };
}

// Minutes are integer like existing sessions. Allocate remaining rounded whole
// minutes to the days with the largest fractional remainder (sum stays exact).
export function minutesByLocalDay(segments) {
  const millis = new Map();
  for (const [start, end] of segments) {
    if (!validTimestamp(start) || !validTimestamp(end) || end <= start) continue;
    let cursor = start;
    while (cursor < end) {
      const date = new Date(cursor);
      const nextMidnight = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
      const boundary = Math.min(end, nextMidnight);
      const key = localDay(date);
      millis.set(key, (millis.get(key) || 0) + boundary - cursor);
      cursor = boundary;
    }
  }
  const days = [...millis].map(([date, milliseconds]) => ({ date, minutes: Math.floor(milliseconds / 60000), rem: milliseconds % 60000 }));
  const total = Math.floor([...millis.values()].reduce((sum, ms) => sum + ms, 0) / 60000);
  let remaining = total - days.reduce((sum, d) => sum + d.minutes, 0);
  for (const day of [...days].sort((a,b) => b.rem - a.rem || a.date.localeCompare(b.date))) {
    if (remaining-- <= 0) break;
    day.minutes += 1;
  }
  return days.filter(d => d.minutes > 0).sort((a,b) => a.date.localeCompare(b.date))
    .map(({date,minutes}) => ({ date, minutes }));
}

export function finishFocus(raw, now = Date.now()) {
  const stopped = pauseFocus(raw, now);
  return {
    minutes: minutesByLocalDay(stopped.segments),
    elapsedSeconds: focusElapsedSeconds(stopped, now),
    draft: emptyFocus(stopped.taskId, stopped.subject, stopped.mode, stopped.free),
  };
}
