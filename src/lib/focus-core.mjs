import { localDay } from './planner.mjs';

export const POMODORO_SECONDS = 25 * 60;
export const FOCUS_CHECKPOINT_MS = 15_000;
export const FOCUS_INTERRUPTION_MS = 45_000;

export function emptyFocus(taskId = null, subject = '', mode = 'stopwatch') {
  return { taskId, subject, mode, status: 'idle', segments: [], activeStart: null, interrupted: false };
}

function validTimestamp(value) {
  return Number.isSafeInteger(value) && value > 0 && value < 8_640_000_000_000_000;
}

export function normalizeFocus(raw, tasks) {
  const safeTasks = Array.isArray(tasks) ? tasks : [];
  const preferred = safeTasks.find(t => !t.done) || safeTasks[0];
  let taskId = Number.isSafeInteger(raw?.taskId) && raw.taskId > 0 ? raw.taskId : preferred?.id ?? null;
  // Preserve an orphaned running session until it is saved or discarded.
  if (Array.isArray(tasks) && raw?.status === 'idle' && !safeTasks.some(t => t.id === taskId)) {
    taskId = preferred?.id ?? null;
  }
  const match = safeTasks.find(t => t.id === taskId);
  const subject = match && raw?.status === 'idle' ? match.subject :
    ['数学','英语','408','政治'].includes(raw?.subject) ? raw.subject : match?.subject || '';
  const mode = raw?.mode === 'pomodoro' ? 'pomodoro' : 'stopwatch';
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
  return { taskId, subject, mode, status: status === 'running' && activeStart === null ? 'paused' : status,
    segments, activeStart: status === 'running' ? activeStart : null, interrupted: !!raw?.interrupted };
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
  if (!draft.taskId || draft.status === 'running') return draft;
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
    draft: emptyFocus(stopped.taskId, stopped.subject, stopped.mode),
  };
}
