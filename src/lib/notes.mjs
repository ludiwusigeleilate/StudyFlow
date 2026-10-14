import {validSubject} from './subjects.mjs';
import { localDay, shiftDay } from './planner.mjs';

const intervals = [1, 3, 7, 14, 30, 60];
export function noteIsDue(note, day=localDay()) {
  if(note.type!=='mistake')return false;
  return note.nextReview ? note.nextReview<=day : !note.reviewed;
}

export function validateNote(note) {
  if(!['mistake','note'].includes(note.type))return '请选择记录类型。';
  if(!validSubject(note.subject))return '请选择有效科目。';
  if(!String(note.title||'').trim() || String(note.title).trim().length>80)return '标题不能为空且最多 80 字。';
  if(!String(note.content||'').trim() || String(note.content).length>50000)return '内容不能为空且最多 50000 字。';
  if(String(note.tags||'').length>500)return '标签最多 500 字。';
  return '';
}

export function normalizeNoteInput(note,day=localDay()) {
  const error=validateNote(note);
  if(error)return {error};
  return {error:'',fields:{type:note.type,subject:note.subject,title:String(note.title).trim(),content:String(note.content).trim(),
    reason:String(note.reason||'').slice(0,10000),tags:[...new Set(String(note.tags||'').split(/[,，]/).map(s=>s.trim()).filter(Boolean))].join(','),
    knowledgePoint:String(note.knowledgePoint||'').trim().slice(0,120),updated:day,
  }};
}

export function reviewNote(note,day=localDay(),level='ok') {
  if(!['again','hard','ok','easy'].includes(level))throw new Error('复习反馈无效');
  const count=Math.max(0,Math.floor(Number(note.reviewCount)||0));
  const baseInterval=intervals[Math.min(count,intervals.length-1)];
  const interval=level==='again'?1:level==='hard'?Math.max(1,Math.ceil(baseInterval/2)):level==='easy'?Math.min(90,baseInterval*2):baseInterval;
  return {...note,reviewed:true,reviewCount:count+1,nextReview:shiftDay(day,interval),updated:day,reviewLevel:level,reviewHistory:[...(note.reviewHistory||[]).slice(-119),{date:day,level}]};
}

export function queryNotes(notes,{type='all',subject='全部',query='',dueOnly=false,day=localDay()}={}) {
  const q=query.trim().toLowerCase();
  return notes.filter(n=>(type==='all'||n.type===type)&&(subject==='全部'||n.subject===subject)&&(!dueOnly||noteIsDue(n,day))&&
    (!q||[n.title,n.content,n.subject,n.tags,n.reason,n.knowledgePoint].some(s=>String(s||'').toLowerCase().includes(q))));
}
