import {isTaskActive,taskOccursOn} from './task-schedule.mjs';
import { localDay } from './planner.mjs';
import { noteIsDue } from './notes.mjs';

export function nextStudyTask(state, day=localDay()) {
  const tasks=(state.tasks||[]).filter(t=>taskOccursOn(t,day)&&isTaskActive(t));
  return tasks.find(t=>t.priority==='高') || tasks[0] || null;
}

export function todaySummary(state, day=localDay()) {
  const tasks=(state.tasks||[]).filter(task=>taskOccursOn(task,day));
  const minutes=(state.sessions||[]).filter(session=>session.date===day).reduce((total,s)=>total+Math.max(0,Number(s.minutes)||0),0);
  const remaining=tasks.filter(isTaskActive);
  return `日期：${day}\n任务：共 ${tasks.length} 项，已完成 ${tasks.length-remaining.length} 项。\n今日有效专注：${Math.round(minutes)} 分钟。\n待办清单：${remaining.slice(0,18).map(t=>`${t.subject}｜${t.title}｜预计${t.minutes}分钟｜优先级${t.priority}`).join('；') || '暂无'}`;
}

export function offlineAdvice(state, day=localDay()) {
  const remaining=(state.tasks||[]).filter(t=>taskOccursOn(t,day)&&isTaskActive(t));
  const due=(state.notes||[]).filter(n=>noteIsDue(n,day));
  if(!remaining.length && !due.length)return '今天没有待办任务或到期错题。可以整理一条复盘笔记，也别忘了休息。';
  const priority=nextStudyTask(state,day);
  const parts=[];
  if(priority) parts.push(`先用 25 分钟启动「${priority.title}」，完成后再评估是否继续。`);
  if(due.length)parts.push(`当前有 ${due.length} 道到期错题，建议安排 15–30 分钟针对性回顾。`);
  if(remaining.length>3)parts.push('今日任务较多，建议优先保留前 3 项重要任务，降低计划过载。');
  return parts.join('\n');
}
