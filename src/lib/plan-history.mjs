import {PREFERENCE_LABELS,preferenceValue} from './agent-preferences.mjs';
import {mergePlanHistory} from '../mobile/sync-merge.mjs';
const fields=['id','title','subject','due','start','end','minutes','priority','done','locked','dependsOn','deadline','remainingMinutes','completionCriteria','status','scheduleBlocks'];
const stable=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
const planned=task=>Object.fromEntries(fields.filter(key=>task[key]!==undefined).map(key=>[key,task[key]]));
export function scheduleVersion(state){
 const content=stable({studyPreference:state.settings?.learningProfile?.preferences,examDate:state.examDate,goals:(state.goals||[]).map(goal=>({id:goal.id,deadline:goal.deadline})).sort((a,b)=>a.id-b.id),tasks:(state.tasks||[]).map(planned).sort((a,b)=>a.id-b.id),timetable:state.settings?.studyTimetable||null,buffer:state.settings?.planningBufferPercent});
 let hash=14695981039346656037n;for(const char of content)hash=BigInt.asUintN(64,(hash^BigInt(char.charCodeAt(0)))*1099511628211n);
 return hash.toString(16);
}
export function appendPlanRevision(before,after,reason='更新学习安排',now=new Date()){
 const from=scheduleVersion(before),to=scheduleVersion(after);if(from===to)return after;
 const previous=new Map((before.tasks||[]).map(task=>[task.id,planned(task)]));
 const current=new Map((after.tasks||[]).map(task=>[task.id,planned(task)]));
 const changes=[];
 for(const id of new Set([...previous.keys(),...current.keys()])){const old=previous.get(id),next=current.get(id);if(stable(old)!==stable(next))changes.push({taskId:id,before:old||null,after:next||null});}
 const preferenceChanges=Object.keys(PREFERENCE_LABELS).filter(key=>preferenceValue(before.settings,key)!==preferenceValue(after.settings,key)).map(key=>({key,before:preferenceValue(before.settings,key),after:preferenceValue(after.settings,key)}));
 const record={id:globalThis.crypto.randomUUID(),date:now.toISOString(),reason:String(reason).slice(0,100),from,to,preferenceChanges,changes:changes.slice(0,100),total:changes.length,timetableChanged:stable(before.settings?.studyTimetable)!==stable(after.settings?.studyTimetable)};
 return {...after,settings:{...after.settings,planHistory:mergePlanHistory(before.settings?.planHistory,after.settings?.planHistory,[record])}};
}
export function cleanPlanHistory(records){
 if(!Array.isArray(records))return [];
 return records.slice(-30).filter(record=>record&&typeof record.id==='string'&&/^[a-zA-Z0-9-]{1,64}$/.test(record.id)&&typeof record.date==='string'&&Number.isFinite(Date.parse(record.date))&&typeof record.from==='string'&&typeof record.to==='string'&&Array.isArray(record.changes)).map(record=>({id:record.id,date:record.date,from:record.from.slice(0,32),to:record.to.slice(0,32),total:Number.isInteger(record.total)?Math.max(0,Math.min(20000,record.total)):record.changes.length,timetableChanged:record.timetableChanged===true,preferenceChanges:(Array.isArray(record.preferenceChanges)?record.preferenceChanges:[]).filter(change=>change&&Object.hasOwn(PREFERENCE_LABELS,change.key)).slice(0,3).map(change=>({key:change.key,before:typeof change.before==='string'?change.before.slice(0,800):typeof change.before==='number'?change.before:null,after:typeof change.after==='string'?change.after.slice(0,800):typeof change.after==='number'?change.after:null})),reason:String(record.reason||'更新学习安排').slice(0,100),changes:record.changes.slice(0,100).filter(change=>change&&Number.isSafeInteger(change.taskId)).map(change=>({taskId:change.taskId,before:change.before?planned(change.before):null,after:change.after?planned(change.after):null}))}));
}
