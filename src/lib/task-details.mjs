import {taskGrowthDetails} from './growth-contract.mjs';
export function taskCategoryLabel(task){
 if(task?.category==='work')return '工作';
 if(task?.category==='life')return '生活';
 if(task?.category==='learning'||task?.subject)return '学习';
 return '未分类';
}
export function taskDetails(fields){
 const category=['learning','work','life'].includes(fields.category)?fields.category:undefined;
 const description=typeof fields.description==='string'?fields.description.trim().slice(0,4000):'';
 const checklist=Array.isArray(fields.checklist)?fields.checklist.slice(0,20).filter(s=>s&&typeof s.title==='string'&&s.title.trim()).map((s,i)=>({id:typeof s.id==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(s.id)?s.id:`step-${i}`,title:s.title.trim().slice(0,120),done:s.done===true})):[];
 return {...taskGrowthDetails(fields),...(category?{category}:{}),...(fields.autoCompletedByFocus===true?{autoCompletedByFocus:true}:{}),...(fields.status!==undefined?{status:fields.status}:{}),...(Array.isArray(fields.scheduleBlocks)?{scheduleBlocks:fields.scheduleBlocks.map(b=>({...b}))}:{}),...(Array.isArray(fields.dependsOn)?{dependsOn:[...new Set(fields.dependsOn.filter(id=>Number.isSafeInteger(id)&&id>0))].slice(0,30)}:{}),...(typeof fields.deadline==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(fields.deadline)?{deadline:fields.deadline}:{}),...(Number.isInteger(fields.remainingMinutes)&&fields.remainingMinutes>=0&&fields.remainingMinutes<=600?{remainingMinutes:fields.remainingMinutes}:{}),...(typeof fields.completionCriteria==='string'&&fields.completionCriteria.trim()?{completionCriteria:fields.completionCriteria.trim().slice(0,500)}:{}),...(fields.locked===true?{locked:true}:{}),...(description?{description}:{}),...(checklist.length?{checklist}:{})};
}
