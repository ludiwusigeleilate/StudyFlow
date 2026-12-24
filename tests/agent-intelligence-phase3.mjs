import assert from 'node:assert/strict';
import {initialState} from '../src/lib/initial-state.mjs';
import {buildAssistantContext} from '../src/lib/assistant-context.mjs';
import {previewAgentSchedule,applyAssistantActions,undoAssistantActions,refineScheduleSelection,revalidateAssistantProposal,overrideScheduleChange} from '../src/lib/assistant-actions.mjs';
import {shiftDay,toClock} from '../src/lib/planner.mjs';

const clone=value=>JSON.parse(JSON.stringify(value));
const now=new Date('2026-11-03T10:00:00+08:00');
const today='2026-11-03',tomorrow='2026-11-04',dayAfter='2026-11-05';
const timetable={windows:[{id:'study',label:'学习时段',kind:'study',weekdays:[0,1,2,3,4,5,6],start:'07:00',end:'23:00'}]};
const makeState=tasks=>initialState({tasks,settings:{studyTimetable:timetable}},'2026-11-03');
const learningFor=(state,text='调整安排')=>buildAssistantContext(state,text,{includeContext:true},now);
const preview=(state,actions,text='调整安排')=>previewAgentSchedule(state,{reply:'请核对预览。',actions},learningFor(state,text),now);

{
 // Acceptance: next week's math clears fixed times; English becomes 19:00–20:00 except Wednesday.
 const tasks=[];
 for(let index=0;index<7;index++){
  const date=shiftDay('2026-11-09',index);
  tasks.push({id:301+index*2,title:`数学第${index+1}天`,subject:'数学',due:date,minutes:60,priority:'高',start:toClock(480+index*30),end:toClock(540+index*30),done:false,actual:0,seriesId:'math-week',seriesIndex:index});
  tasks.push({id:302+index*2,title:`英语第${index+1}天`,subject:'英语',due:date,minutes:60,priority:'中',start:toClock(1020+index*10),end:toClock(1080+index*10),done:false,actual:0,seriesId:'english-week',seriesIndex:index});
 }
 const state=makeState(tasks),original=clone(state);const range={startDate:'2026-11-09',endDate:'2026-11-15'};
 const proposal=preview(state,[
  {type:'edit_times',selector:{...range,subjects:['数学']},mode:'clear'},
  {type:'edit_times',selector:{...range,subjects:['英语'],excludeWeekdays:[3]},mode:'set',start:'19:00',end:'20:00'},
 ],'下周数学全部取消固定时间，英语每天晚上七点到八点，周三英语除外');
 assert.equal(proposal.changes.length,13,'seven math clear actions and six English slots, Wednesday English stays');
 assert.deepEqual(proposal.conflicts,[]);
 assert.equal(proposal.counts.matched,13);
 assert.equal(proposal.counts.changed,13);
 assert.equal(proposal.counts.unchanged,0);
 assert.equal(proposal.counts.conflicts,0);
 const math=proposal.changes.filter(change=>change.after.subject==='数学');
 assert.equal(math.length,7);assert(math.every(change=>change.after.start===''&&change.after.end===''&&change.after.minutes===60));
 assert(math.every(change=>change.after.scheduleBlocks?.length===0));
 const english=proposal.changes.filter(change=>change.after.subject==='英语');
 assert.equal(english.length,6);assert(english.every(change=>change.after.start==='19:00'&&change.after.end==='20:00'));
 assert(!proposal.changes.some(change=>change.id===306),'Wednesday English (2026-11-11) is excluded');
 assert.equal(state.tasks.find(task=>task.id===301).start,'08:00','preview never writes');
 assert.deepEqual(revalidateAssistantProposal(state,proposal,now).changes,proposal.changes);
 const applied=applyAssistantActions(state,proposal,now);
 assert.deepEqual(state,original,'apply does not mutate its input');
 assert.equal(applied.tasks.filter(task=>task.subject==='数学').every(task=>!task.start&&!task.end&&!task.scheduleBlocks?.length),true);
 assert.equal(applied.tasks.filter(task=>task.subject==='英语'&&task.id!==306).every(task=>task.start==='19:00'&&task.end==='20:00'),true);
 assert.equal(applied.tasks.find(task=>task.id===306).start,toClock(1020+2*10),'Wednesday English keeps its original time');
 const undo=undoAssistantActions({...state,...applied},proposal);
 assert.equal(undo.restored,13);
 assert.equal(undo.updates.tasks.find(task=>task.id===301).start,'08:00');
 assert.equal(undo.updates.tasks.find(task=>task.id===304).start,toClock(1020+10));
 console.log('PASS phase3 batch: 7 math clears + 6 English sets = 13 changes, Wednesday excluded, apply and whole-batch undo');
}

{
 // "Move tomorrow's math to the day after, then make it start at 09:00" touches the original task once.
 const state=makeState([
  {id:401,title:'数学错题',subject:'数学',due:tomorrow,minutes:60,priority:'高',start:'08:00',end:'09:00',done:false,actual:0},
  {id:402,title:'数学复习',subject:'数学',due:dayAfter,minutes:60,priority:'中',start:'10:00',end:'11:00',done:false,actual:0},
 ]);
 const proposal=preview(state,[
  {type:'move_tasks',ids:[401],date:dayAfter},
  {type:'edit_times',ids:[401],mode:'set',start:'09:00'},
 ],'把明天数学移到后天并改成九点开始');
 assert.equal(proposal.changes.length,1,'the same task referenced by two actions produces one diff');
 assert.equal(proposal.changes[0].id,401);
 assert.equal(proposal.changes[0].before.due,tomorrow);
 assert.equal(proposal.changes[0].after.due,dayAfter);
 assert.equal(proposal.changes[0].after.start,'09:00');
 assert.equal(proposal.changes[0].after.end,'10:00');
 assert.equal(proposal.counts.matched,1);assert.equal(proposal.counts.changed,1);
 assert.equal(state.tasks.length,2,'preview does not add duplicates');
 const applied=applyAssistantActions(state,proposal,now);
 assert.equal(applied.tasks.length,2);
 assert.equal(applied.tasks.filter(task=>task.id===401).length,1);
 assert.equal(applied.tasks.find(task=>task.id===401).due,dayAfter);
 assert.equal(undoAssistantActions({...state,...applied},proposal).restored,1);
 console.log('PASS phase3 same-ID actions: move then retime is composed once, final start 09:00, no duplicate task');
}

{
 // Two edit_times actions that swap two tasks' slots must not report a false intermediate conflict.
 const state=makeState([
  {id:501,title:'任务甲',subject:'数学',due:tomorrow,minutes:60,priority:'高',start:'08:00',end:'09:00',done:false,actual:0},
  {id:502,title:'任务乙',subject:'英语',due:tomorrow,minutes:60,priority:'中',start:'09:00',end:'10:00',done:false,actual:0},
 ]);
 const proposal=preview(state,[
  {type:'edit_times',ids:[501],mode:'set',start:'09:00',end:'10:00'},
  {type:'edit_times',ids:[502],mode:'set',start:'08:00',end:'09:00'},
 ],'交换两项任务的时段');
 assert.deepEqual(proposal.conflicts,[]);
 assert.equal(proposal.changes.length,2);
 assert.equal(proposal.changes.find(change=>change.id===501).after.start,'09:00');
 assert.equal(proposal.changes.find(change=>change.id===502).after.start,'08:00');
 const applied=applyAssistantActions(state,proposal,now);
 assert.equal(applied.tasks.find(task=>task.id===501).start,'09:00');
 assert.equal(applied.tasks.find(task=>task.id===502).start,'08:00');
 assert.equal(undoAssistantActions({...state,...applied},proposal).restored,2);
 console.log('PASS phase3 swaps: same-batch old slots are released before final validation; no intermediate conflict false positive');
}

{
 // Partial acceptance: unselecting tasks recomputes only the selected changes and rechecks dependencies.
 const state=makeState([
  {id:511,title:'数学一',subject:'数学',due:tomorrow,minutes:60,priority:'高',start:'08:00',end:'09:00',done:false,actual:0},
  {id:512,title:'英语一',subject:'英语',due:tomorrow,minutes:60,priority:'中',start:'19:00',end:'20:00',done:false,actual:0},
  {id:513,title:'数学二',subject:'数学',due:dayAfter,minutes:60,priority:'高',start:'08:00',end:'09:00',done:false,actual:0},
  {id:514,title:'英语二',subject:'英语',due:dayAfter,minutes:60,priority:'中',start:'19:00',end:'20:00',done:false,actual:0},
 ]);
 const full=preview(state,[{type:'edit_times',selector:{subjects:['数学','英语']},mode:'shift',offsetMinutes:30}],'四项都后移半小时');
 assert.equal(full.changes.length,4);assert.equal(full.counts.matched,4);
 const partial=refineScheduleSelection(state,full,[512,514],now);
 assert.equal(partial.changes.length,2,'only selected English changes remain');
 assert.deepEqual(partial.changes.map(change=>change.id),[512,514]);
 assert(partial.changes.every(change=>change.after.start==='19:30'));
 assert.equal(partial.counts.matched,2);assert.equal(partial.counts.changed,2);
 assert.deepEqual(revalidateAssistantProposal(state,partial,now).changes,partial.changes);
 assert.equal(state.tasks.find(task=>task.id===512).start,'19:00','selection preview never writes');
 const applied=applyAssistantActions(state,partial,now);
 assert.equal(applied.tasks.find(task=>task.id===511).start,'08:00','unselected math remains original');
 assert.equal(applied.tasks.find(task=>task.id===512).start,'19:30');
 assert.equal(undoAssistantActions({...state,...applied},partial).restored,2);
 assert.throws(()=>refineScheduleSelection(state,full,[9999],now),/勾选|变化|范围/);
 assert.equal(refineScheduleSelection(state,full,[],now).changes.length,0,'unchecking all leaves no pending changes');
 const edited=overrideScheduleChange(state,partial,512,{date:tomorrow,start:'20:00',end:'21:00'},now);
 assert.equal(edited.changes.find(change=>change.id===512).after.start,'20:00');
 assert.equal(edited.changes.find(change=>change.id===514).after.start,'19:30','editing one item keeps the other selected changes');
 assert.deepEqual(revalidateAssistantProposal(state,edited,now).changes,edited.changes);
 const editedApplied=applyAssistantActions(state,edited,now);
 assert.equal(editedApplied.tasks.find(task=>task.id===512).start,'20:00');
 assert.equal(editedApplied.tasks.find(task=>task.id===511).start,'08:00');
 assert.equal(undoAssistantActions({...state,...editedApplied},edited).restored,2);
 assert.throws(()=>overrideScheduleChange(state,partial,512,{date:tomorrow,start:'08:30',end:'09:30'},now),/冲突|不可用|占用/,'editing into an occupied slot is rejected against the current original data');
 console.log('PASS phase3 selection: selected subset recomputes, unselected tasks stay original, whole undo restores only selected');
}

{
 // Dependency recheck: moving a prerequisite later while leaving its dependent earlier is rejected when unselecting the dependent.
 const state=makeState([
  {id:601,title:'前置任务',subject:'数学',due:tomorrow,minutes:60,priority:'高',start:'08:00',end:'09:00',done:false,actual:0},
  {id:602,title:'后续任务',subject:'数学',due:tomorrow,minutes:60,priority:'中',start:'09:10',end:'10:10',done:false,actual:0,dependsOn:[601]},
 ]);
 const full=preview(state,[{type:'move_tasks',ids:[601,602],date:dayAfter,timeWindow:{start:'08:00',end:'12:00'}}],'把两项都移到后天');
 assert.equal(full.changes.length,2);
 assert.throws(()=>refineScheduleSelection(state,full,[601],now),/前置|依赖/,'unchecking the dependent must not leave an invalid dependency order');
 const valid=refineScheduleSelection(state,full,[602],now);
 assert.equal(valid.changes.length,1);
 assert.equal(valid.changes[0].id,602);
 assert.equal(valid.changes[0].after.due,dayAfter);
 assert.equal(state.tasks.find(task=>task.id===602).due,tomorrow);
 console.log('PASS phase3 dependencies: unchecking changes rechecks task constraints and rejects an invalid subset');
}

console.log('PASS AGENT INTELLIGENCE PHASE 3: batch composition, same-ID actions, slot swaps, partial selection and dependency recheck');

{
 const due='2030-01-04', clock=new Date('2030-01-03T09:00:00');
 const blocks=['08:00','09:00'].map((start,i)=>({id:'s'+i,date:due,start,end:i?'09:30':'08:30'}));
 const task={id:42,title:'分段',due,minutes:60,priority:'中',actual:0,start:'08:00',end:'08:30',scheduleBlocks:blocks};
 const input={tasks:[task],settings:{},sessions:[]};
 const {previewAssistantActions,applyAssistantActions}=await import('../src/lib/assistant-actions.mjs');
 const plan=previewAssistantActions(input,{reply:'调整',actions:[{type:'edit_times',mode:'shift',offsetMinutes:30,ids:[42]}]},clock);
 const patch={blocks:[blocks[0],{...blocks[1],start:'11:00',end:'11:30'}]};
 const edited=overrideScheduleChange(input,plan,42,patch,clock);
 assert.deepEqual(applyAssistantActions(input,edited,clock).tasks[0].scheduleBlocks,patch.blocks);
 assert.throws(()=>overrideScheduleChange(input,plan,42,{blocks:[blocks[0],blocks[0]]},clock));
}
