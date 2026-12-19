import {getSubjects} from './subjects.mjs';
import {localDay,shiftDay} from './planner.mjs';

const text=(value,max=800)=>typeof value==='string'?value.trim().slice(0,max):'';
export const BOOK_TASK_LIMIT=200;
function chapterTasks(value){
 const links=new Map();
 for(const item of (Array.isArray(value)?value:[]).slice(0,BOOK_TASK_LIMIT)){
  const chapter=text(item?.chapter,100);
  if(Number.isSafeInteger(item?.taskId)&&item.taskId>0&&chapter)links.set(item.taskId,{taskId:item.taskId,chapter});
 }
 return [...links.values()];
}
export function normalizeLearningProfile(value={}){
 value=value&&typeof value==='object'?value:{};
 const courses=(Array.isArray(value.courses)?value.courses:[]).filter(course=>course&&typeof course==='object').slice(0,12).map(course=>{
  const books=(Array.isArray(course.books)?course.books:[{title:course.book,chapter:course.chapter}]).slice(0,20).map(book=>{
   const links=chapterTasks(book?.chapterTasks);
   return {title:text(book?.title,100),chapter:text(book?.chapter,250),practice:text(book?.practice,250),weakness:text(book?.weakness,150),...(links.length?{chapterTasks:links}:{})};
  });
  return {subject:text(course.subject,24),level:text(course.level,24),targetScore:text(String(course.targetScore||''),3),books,weakness:text(course.weakness,150)};
 });
 return {school:text(value.school,80),major:text(value.major,80),score:text(value.score,12),courses,
  target:text(value.target),materials:text(value.materials),progress:text(value.progress),weaknesses:text(value.weaknesses),preferences:text(value.preferences)};
}
export function serializeLearningProfile(value){
 const result=normalizeLearningProfile(value);
 return {...result,target:[result.school,result.major,result.score&&`目标分数 ${result.score}`,result.target].filter(Boolean).join('；').slice(0,800),
  materials:[result.materials,...result.courses.flatMap(c=>c.books.filter(b=>b.title).map(b=>`${c.subject}：${b.title}`))].filter(Boolean).join('；').slice(0,800),
  progress:[result.progress,...result.courses.map(c=>`${c.subject}：${c.level}${c.targetScore?'，目标'+c.targetScore+'分':''}；${c.books.map(b=>[b.title,b.chapter,b.practice,b.weakness].filter(Boolean).join(' / ')).join('；')}`)].filter(Boolean).join('；').slice(0,800),
  weaknesses:[result.weaknesses,...result.courses.filter(c=>c.weakness).map(c=>`${c.subject}：${c.weakness}`)].filter(Boolean).join('；').slice(0,800),
  notes:{target:result.target,materials:result.materials,progress:result.progress,weaknesses:result.weaknesses}};
}
export function editableLearningProfile(value={}){
 const result=normalizeLearningProfile(value);
 if(value?.notes)for(const key of ['target','materials','progress','weaknesses'])result[key]=text(value.notes[key]);
 return result;
}
export function bookTaskProgress(book,tasksById){
 const completed=[],pending=[];
 for(const link of book.chapterTasks||[]){
  const task=tasksById.get(link.taskId);
  if(!task)continue;
  if(task.done)completed.push(link.chapter);
  else if(!['paused','skipped'].includes(task.status))pending.push(link.chapter);
 }
 return {completed,pending};
}
export function subjectsInLearningRequest(state,request){
 const available=getSubjects(state);
 const needle=String(request||'').normalize('NFKC').toLowerCase();
 const names=available.map(subject=>({subject,key:subject.normalize('NFKC').toLowerCase()}));
 const matched=names.filter(({key})=>needle.includes(key));
 const explicit=matched.filter(({key})=>!matched.some(other=>other.key!==key&&other.key.includes(key))).map(({subject})=>subject);
 if(explicit.length)return explicit;
 const courses=editableLearningProfile(state.settings?.learningProfile).courses;
 return available.filter(subject=>courses.some(course=>course.subject===subject&&course.books.some(book=>book.title.length>=2&&needle.includes(book.title.normalize('NFKC').toLowerCase()))));
}
export function learningProfileForPlanning(state,subjects=getSubjects(state)){
 const profile=editableLearningProfile(state.settings?.learningProfile);
 const tasks=new Map((state.tasks||[]).map(task=>[task.id,task]));
 return {...profile,courses:profile.courses.filter(course=>subjects.includes(course.subject)).map(course=>({...course,books:course.books.map(book=>{
  const {chapterTasks,...fields}=book;
  const {completed,pending}=bookTaskProgress(book,tasks);
  return {...fields,...(completed.length?{completedChapters:completed.slice(-20)}:{}),...(pending.length?{pendingChapters:pending.slice(0,10)}:{})};
 })}))};
}
export function recentStudyEvidence(state,subjects,now=new Date()){
 const end=localDay(now),start=shiftDay(end,-13);
 const sessions=(state.sessions||[]).filter(session=>session.date>=start&&session.date<=end&&session.minutes>0);
 return {start,end,subjects:subjects.map(subject=>{
  const recorded=sessions.filter(session=>session.subject===subject);
  const actualMinutes=Math.round(recorded.reduce((total,session)=>total+session.minutes,0));
  return {subject,sessionCount:recorded.length,activeDays:new Set(recorded.map(session=>session.date)).size,actualMinutes,
   ...(recorded.length>=3?{typicalSessionMinutes:Math.round(actualMinutes/recorded.length)}:{})};
 })};
}
