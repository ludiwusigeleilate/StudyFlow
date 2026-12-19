'use strict';
// Pure snapshot contract, mirrored to Electron and parity-tested.
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const ID=/^[A-Za-z0-9_-]{1,64}$/;
const bad=message=>{throw new Error(message);};
const string=(v,max,label)=>{if(typeof v!=='string'||!v.trim()||v.length>max)bad(`${label}需填写且不超过 ${max} 字`);return v.trim();};
const subject=v=>{const s=string(v,32,'科目');if(s==='全部'||/[\x00-\x1f]/.test(s))bad('科目无效');return s;};
const number=(v,min,max,label)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)bad(`${label}需在 ${min}–${max} 之间`);return v;};
const id=v=>{if(!Number.isSafeInteger(v)||v<=0)bad('记录标识无效');return v;};
const key=v=>{if(typeof v!=='string'||!ID.test(v))bad('项目标识无效');return v;};
function canonicalDate(value){return typeof value==='string'&&DATE.test(value)&&Number.isFinite(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;}
const date=v=>{if(!canonicalDate(v))bad('日期无效');return v;};
const unique=items=>{if(new Set(items.map(i=>String(i.id))).size!==items.length)bad('记录标识重复');return items;};
function cleanGoals(value=[]){
 if(!Array.isArray(value)||value.length>100)bad('最多保存 100 个学习目标');
 return unique(value.map(g=>{
  if(!Array.isArray(g.chapters)||g.chapters.length>80)bad('每个目标最多 80 个章节');
  return {id:id(g.id),title:string(g.title,80,'目标名称'),subject:subject(g.subject),deadline:date(g.deadline),description:typeof g.description==='string'?g.description.slice(0,1000):'',chapters:unique(g.chapters.map(c=>({id:key(c.id),title:string(c.title,80,'章节名称'),done:c.done===true})))};
 }));
}
const LOSS_REASONS=['概念不清','方法不熟','计算失误','审题遗漏','时间不足','其他'];
function cleanExams(value=[]){
 if(!Array.isArray(value)||value.length>300)bad('最多保存 300 次模考');
 return unique(value.map(e=>{
  const maxScore=number(e.maxScore,1,1000,'满分'),score=number(e.score,0,maxScore,'得分'),duration=number(e.duration,1,600,'用时');
  if(!Number.isInteger(duration)||!Array.isArray(e.losses)||e.losses.length>30)bad('模考用时需为整数，每次最多 30 个失分点');
  const losses=unique(e.losses.map(l=>{if(!LOSS_REASONS.includes(l.reason))bad('请选择有效的失分原因');return {id:key(l.id),topic:string(l.topic,80,'失分知识点'),reason:l.reason,points:number(l.points,.1,1000,'失分')};}));
  if(losses.reduce((s,l)=>s+l.points,0)>maxScore-score+.001)bad('已填写的失分不能超过实际失分');
  return {id:id(e.id),title:string(e.title,80,'模考名称'),subject:subject(e.subject),date:date(e.date),maxScore,score,duration,losses};
 }));
}
const minute=s=>typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s)?Number(s.slice(0,2))*60+Number(s.slice(3)):null;
function cleanTimetable(value){
 if(!value||!Array.isArray(value.windows)||value.windows.length>30)bad('常用时间表最多 30 个时段');
 return {windows:unique(value.windows.map(w=>{
  if(!['study','busy'].includes(w.kind)||!Array.isArray(w.weekdays)||!w.weekdays.length||w.weekdays.some(d=>!Number.isInteger(d)||d<0||d>6))bad('请选择时段类型和星期');
  const a=minute(w.start),b=minute(w.end);if(a===null||b===null||b-a<5)bad('时段结束需晚于开始，至少 5 分钟');
  const pattern=w.weekPattern||'weekly';
  if(!['weekly','odd','even'].includes(pattern))bad('请选择每周、单周或双周');
  const recurrence={};
  if(pattern!=='weekly'){
   const termStart=date(w.termStart),termEnd=date(w.termEnd);
   if(new Date(termStart+'T12:00:00Z').getUTCDay()!==1||termEnd<termStart)bad('单双周需要第一周周一与有效的学期结束日期');
   Object.assign(recurrence,{weekPattern:pattern,termStart,termEnd});
  }
  return {id:key(w.id),label:string(w.label,40,'时段名称'),kind:w.kind,weekdays:[...new Set(w.weekdays)].sort(),start:w.start,end:w.end,...recurrence};
 }))};
}
function photoDimensions(data){
 if(typeof data!=='string'||data.length>340000||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(data))return null;
 try{
  const b=atob(data.slice(data.indexOf(',')+1));if(b.length<4)return null;
  let i=2;
  while(i+8<b.length&&i<65536){
   if(b.charCodeAt(i++)!==255)return null;
   let marker=b.charCodeAt(i++);while(marker===255)marker=b.charCodeAt(i++);
   if(marker===217||marker===218)return null;
   if(marker===1||(marker>=208&&marker<=215))continue;
   const length=b.charCodeAt(i)*256+b.charCodeAt(i+1);if(length<2||i+length>b.length)return null;
   if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)){
    const height=b.charCodeAt(i+3)*256+b.charCodeAt(i+4),width=b.charCodeAt(i+5)*256+b.charCodeAt(i+6);
    return width>0&&height>0&&width<=2000&&height<=2000&&width*height<=4000000?{width,height}:null;
   }
   i+=length;
  }
 }catch{/* invalid image */}
 return null;
}
function cleanAttachments(value=[]){
 if(!Array.isArray(value)||value.length>6)bad('每条笔记最多 6 张图片');
 return unique(value.map(a=>{
  const size=photoDimensions(a.data);if(!size)bad('笔记图片无效或过大，请重新选择 JPG/PNG/WebP 图片');
  return {id:key(a.id),name:string(a.name,80,'图片名称'),data:a.data,...size};
 }));
}
function validateGrowthSnapshot(snapshot){
 if(snapshot.goals!==undefined)cleanGoals(snapshot.goals);
 if(snapshot.exams!==undefined)cleanExams(snapshot.exams);
 if(snapshot.settings?.studyTimetable!==undefined)cleanTimetable(snapshot.settings.studyTimetable);
 let total=0;
 for(const n of snapshot.notes||[]){if(n.attachments!==undefined){cleanAttachments(n.attachments);total+=n.attachments.reduce((s,a)=>s+a.data.length,0);}}
 if(total>4000000)bad('笔记图片总量已达 4 MB，请导出备份并清理不需要的图片后再添加');
 return true;
}
function taskGrowthDetails(t){
 const out={};
 for(const name of ['goalId','examId'])if(Number.isSafeInteger(t[name])&&t[name]>0)out[name]=t[name];
 for(const name of ['chapterId','lossId','reviewWeek','reviewAction'])if(typeof t[name]==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(t[name]))out[name]=t[name];
 if(typeof t.seriesId==='string'&&/^series-[\w-]{1,100}$/.test(t.seriesId)&&Number.isInteger(t.seriesIndex)&&t.seriesIndex>=0&&['daily','weekdays','weekly'].includes(t.seriesRule)){out.seriesId=t.seriesId;out.seriesIndex=t.seriesIndex;out.seriesRule=t.seriesRule;}
 if(t.planningOrigin==='ai')out.planningOrigin='ai';
 return out;
}

module.exports={canonicalDate,cleanGoals,cleanExams,LOSS_REASONS,cleanTimetable,photoDimensions,cleanAttachments,validateGrowthSnapshot,taskGrowthDetails};
