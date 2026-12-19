import {localDay,shiftDay,toClock} from './planner.mjs';
import {dayCapacity,findFreeSlot,isTaskProtected} from './schedule-capacity.mjs';
import {sameRecord} from './growth.mjs';

export function suggestOverdueRecovery(state,options,now=new Date()){
  const {ids,mode,date,sessionMinutes=30}=options,today=localDay(now);
  const examDate=state.settings?.examToolsEnabled?state.examDate:'';
  if(!['reschedule','shrink','defer'].includes(mode)||!Array.isArray(ids)||!ids.length||ids.length>100||new Set(ids).size!==ids.length)throw new Error('请选择 1–100 项任务和调整方式');
  if(shiftDay(date,0)!==date||date<today)throw new Error('请选择今天或之后的有效日期');
  if(mode==='shrink'&&(!Number.isInteger(sessionMinutes)||sessionMinutes<5||sessionMinutes>600||sessionMinutes%5))throw new Error('本次学习时长需为 5–600 分钟，且为 5 的倍数');
  const idSeed=options.idSeed||now.getTime();
  let working=[...state.tasks],nextId=Math.max(idSeed,...state.tasks.map(t=>t.id+1),...(state.sessions||[]).map(s=>(Number(s.taskId)||0)+1));
  const changes=[],added=[],skipped=[];
  function place(record,start,tasks){
    const goal=state.goals?.find(g=>g.id===record.goalId);
    for(let i=0;i<7;i++){
      const due=shiftDay(start,i);
      if(due>shiftDay(date,6))break;
      if((record.deadline&&due>record.deadline)||(goal&&due>goal.deadline)||(examDate&&due>examDate))break;
      const capacity=dayCapacity({...state,tasks},due,{},now),slot=findFreeSlot(capacity,record.minutes);
      if(slot)return {...record,due,start:toClock(slot.start),end:toClock(slot.end)};
    }
    return null;
  }
  for(const id of ids){
    const before=state.tasks.find(t=>t.id===id);
    let reason='';
    if(!before||before.due>=today||isTaskProtected(state,before))reason='仅调整未开始的逾期灵活任务';
    else if(before.dependsOn?.some(id=>!state.tasks.find(task=>task.id===id)?.done))reason='前置任务尚未完成，请先安排前置任务';
    else if(mode==='defer'&&before.deadline&&date>before.deadline)reason='超过任务截止日期';
    else if(mode==='shrink'&&state.tasks.some(task=>task.dependsOn?.includes(before.id)))reason='该任务被后续任务依赖，暂不自动拆分';
    else if(mode==='shrink'&&Number.isInteger(before.remainingMinutes)&&before.remainingMinutes<=sessionMinutes)reason='剩余工作量不超过本次时长，无需拆分';
    else if(mode==='shrink'&&before.reviewNoteId)reason='关联错题复习的任务请完整复习，暂不拆分';
    else if(mode==='shrink'&&before.minutes<=sessionMinutes)reason='任务已不超过本次时长，无需缩小';
    else if(mode==='defer'&&((examDate&&date>examDate)||state.goals?.some(g=>g.id===before.goalId&&date>g.deadline)))reason='暂缓日期超过目标或考试日期';
    if(reason){skipped.push({id,title:before?.title||'任务已移除',reason});continue;}
    const trial=working.filter(t=>t.id!==id);
    let after,remainder;
    if(mode==='defer')after={...before,due:date};
    else{
      after=place({...before,minutes:mode==='shrink'?sessionMinutes:before.minutes},date,trial);
      if(after&&mode==='shrink')remainder=place({...before,id:nextId,minutes:before.minutes-sessionMinutes},after.due,[...trial,after]);
      if(!after||(mode==='shrink'&&!remainder)){skipped.push({id,title:before.title,reason:'未来七天可用时段或学习额度不足，原任务保留'});continue;}
    }
    if(remainder&&Number.isInteger(before.remainingMinutes)){after={...after,remainingMinutes:Math.min(after.minutes,before.remainingMinutes)};remainder={...remainder,remainingMinutes:Math.max(0,before.remainingMinutes-after.remainingMinutes)};}
    changes.push({id,before,after,addedIds:remainder?[remainder.id]:[]});
    if(remainder){added.push(remainder);nextId++;}
    working=[...trial,after,...(remainder?[remainder]:[])];
  }
  return {options:{ids:[...ids],mode,date,sessionMinutes,idSeed},changes,added,skipped};
}
export function applyOverdueRecovery(state,proposal,now=new Date()){
  const fresh=suggestOverdueRecovery(state,proposal.options,now);
  if(!sameRecord(fresh,proposal))throw new Error('任务或可用时间已经变化，请重新查看调整预览');
  const replacements=new Map(fresh.changes.map(c=>[c.id,c.after]));
  return {tasks:[...state.tasks.map(t=>replacements.get(t.id)||t),...fresh.added]};
}
export function undoOverdueRecovery(state,proposal){
  let tasks=[...state.tasks],restored=0,kept=0;
  const started=t=>t.actual>0||t.done||(state.sessions||[]).some(s=>s.taskId===t.id)||(state.focusDraft?.taskId===t.id&&state.focusDraft.status!=='idle');
  for(const change of proposal.changes){
    const references=tasks.some(t=>t.dependsOn?.some(id=>change.addedIds.includes(id)))||
      state.settings?.taskReminders?.some(r=>change.addedIds.includes(r.taskId));
    if(references){kept++;continue;}
    const originals=[change.after,...proposal.added.filter(t=>change.addedIds.includes(t.id))];
    if(originals.some(expected=>{const current=tasks.find(t=>t.id===expected.id);return !current||started(current)||!sameRecord(current,expected);})){kept++;continue;}
    tasks=tasks.filter(t=>!change.addedIds.includes(t.id)).map(t=>t.id===change.id?change.before:t);restored++;
  }
  return {tasks,restored,kept};
}
