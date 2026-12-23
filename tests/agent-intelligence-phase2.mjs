import assert from 'node:assert/strict';
import {initialState} from '../src/lib/initial-state.mjs';
import {buildAssistantContext} from '../src/lib/assistant-context.mjs';
import {previewAgentSchedule,previewAssistantActions,applyAssistantActions,revalidateAssistantProposal,selectScheduleConflictCandidate,undoAssistantActions} from '../src/lib/assistant-actions.mjs';

const clone=value=>JSON.parse(JSON.stringify(value));
const now=new Date('2026-12-23T10:00:00+08:00');
const date='2026-12-24',nextDate='2026-12-25';
const windows=[
 {id:'evening',label:'晚间学习',kind:'study',weekdays:[0,1,2,3,4,5,6],start:'18:00',end:'23:00'},
 {id:'class-evening',label:'晚课',kind:'busy',weekdays:[4],start:'19:00',end:'20:00'},
];
const task=overrides=>({id:201,title:'英语阅读',subject:'英语',due:date,minutes:60,priority:'中',start:'',end:'',done:false,actual:0,...overrides});
const makeState=(tasks,{events=[],timetable=windows}={})=>initialState({tasks,events,settings:{studyTimetable:{windows:timetable}}},'2026-12-23');
const learningFor=state=>buildAssistantContext(state,'安排英语阅读',{includeContext:true},now);
const preview=(state,action,options={})=>previewAgentSchedule(state,{reply:'安排英语阅读',actions:[action]},learningFor(state),now,options);
const assertNoOverlap=(candidate,blocks)=>assert(!blocks.some(block=>candidate.date===block.date&&candidate.start<block.end&&block.start<candidate.end),`${candidate.start}–${candidate.end} must not overlap ${JSON.stringify(blocks)}`);

{
 // Acceptance: tomorrow 19:00–20:00 class, want English 19:00 for 60 minutes.
 const state=makeState([task()]);
 const original=clone(state),proposal=preview(state,{type:'edit_times',ids:[201],mode:'set',start:'19:00'});
 assert.equal(proposal.changes.length,0,'a conflict does not produce an applied change');
 assert.equal(proposal.conflicts.length,1,'the conflict is explained in the preview');
 const conflict=proposal.conflicts[0];
 assert.equal(conflict.taskId,201);
 assert.equal(conflict.requested.date,date);
 assert.equal(conflict.requested.start,'19:00');
 assert(conflict.sources.some(source=>source.kind==='class'&&source.id==='class-evening'),'the class is named as the conflicting occupancy');
 assert.match(conflict.reason,/晚课|课表/);
 assert(conflict.candidates.length>=1,'same-day candidates are offered after 20:00');
 const after=conflict.candidates.find(candidate=>candidate.tier==='same-day'&&candidate.date===date);
 assert(after&&after.start>='20:00','candidate starts after the class ends');
 assert.equal(after.end,'21:10',after.start,'the engine reserves its normal 10 minute break after the class');
 assertNoOverlap(after,[{date,start:'19:00',end:'20:00'}]);
 assert.equal(JSON.stringify(state),JSON.stringify(original),'editing preview never mutates data');
 assert.match(proposal.reply,/冲突|尚未|预览/);
 assert.throws(()=>applyAssistantActions(state,proposal,now),/冲突|候选|选择/,'unresolved conflicts cannot be confirmed');
 assert.equal(JSON.stringify(state),JSON.stringify(original));

 const chosen=selectScheduleConflictCandidate(state,proposal,0,after,now);
 assert.equal(chosen.conflicts.length,0);
 assert.equal(chosen.changes.length,1);
 assert.equal(chosen.changes[0].after.start,after.start);assert.equal(chosen.changes[0].after.end,after.end);
 assert.equal(chosen.changes[0].before.start,'','before remains the original flexible task');
 assert.deepEqual(revalidateAssistantProposal(state,chosen,now).changes,chosen.changes,'candidate preview revalidates');
 const applied=applyAssistantActions(state,chosen,now);
 assert.equal(applied.tasks.find(t=>t.id===201).start,after.start);
 assert.equal(applied.tasks.find(t=>t.id===201).due,date);
 assert.equal(undoAssistantActions({...state,...applied},chosen).restored,1);
 console.log('PASS phase2 explicit conflict: class source, same-day 20:00+ candidate, no write, select, confirm and undo');
}

{
 // Next-day candidates only when the caller marks the request as flexible; explicit dates never shift silently.
 const state=makeState([task()]);
 const fixed=preview(state,{type:'edit_times',ids:[201],mode:'set',start:'19:00'});
 assert(fixed.conflicts[0].candidates.every(candidate=>candidate.date===date),'without allowNextDay candidates stay on the requested date');
 const flexible=preview(state,{type:'edit_times',ids:[201],mode:'set',start:'19:00',allowNextDay:true});
 const next=flexible.conflicts[0].candidates.find(candidate=>candidate.tier==='next-day'&&candidate.date===nextDate);
 assert(next,'allowNextDay adds next-day candidates');
 assert.equal(next.start,'19:00','next-day preferred clock starts at the requested time');
 const chosen=selectScheduleConflictCandidate(state,flexible,0,next,now);
 assert.equal(chosen.changes[0].after.due,nextDate);
 const applied=applyAssistantActions(state,chosen,now);
 assert.equal(applied.tasks[0].due,nextDate);assert.equal(applied.tasks[0].start,'19:00');
 console.log('PASS phase2 next-day: flexible flag yields next-day candidate and explicit selection moves there; default stays same-day');
}

{
 // Existing fixed tasks and a locked task participate in occupancy; candidates must skip them.
 const state=makeState([task(),task({id:202,title:'数学练习',subject:'数学',due:date,minutes:60,start:'20:00',end:'21:00'}),task({id:203,title:'锁定的复盘',subject:'数学',due:date,minutes:60,start:'18:00',end:'19:00',locked:true})]);
 const proposal=preview(state,{type:'edit_times',ids:[201],mode:'set',start:'19:00'});
 const conflict=proposal.conflicts[0];
 assert(conflict.sources.some(source=>source.kind==='class'));
 const candidate=conflict.candidates[0];
 assert(candidate.start>='21:00','candidate avoids the 20:00–21:00 task');
 assertNoOverlap(candidate,[{date,start:'20:00',end:'21:00'},{date,start:'18:00',end:'19:00'}]);
 let prevented=false;try{preview(state,{type:'edit_times',ids:[203],mode:'set',start:'21:00'});}catch{prevented=true;}
 assert(prevented,'locked tasks cannot be targeted by edit_times');
 assert.equal(preview(state,{type:'edit_times',selector:{subjects:['数学']},mode:'set',start:'21:00'}).changes.some(c=>c.id===203),false,'locked task is excluded by selector');
 console.log('PASS phase2 occupancy: fixed and locked tasks block candidates and are excluded from selector targeting');
}

{
 // Calendar events are occupancy too, and a fully busy day explains the shortage instead of looping to the model.
 const events=[{id:'ev-1',title:'线上答疑',date,time:'20:30',minutesBefore:10,sound:false,done:false}];
 const state=makeState([task()],{events});
 const eventConflict=preview(state,{type:'edit_times',ids:[201],mode:'set',start:'20:20',end:'21:20'});
 assert.equal(eventConflict.conflicts.length,1);
 assert(eventConflict.conflicts[0].sources.some(source=>source.kind==='event'&&source.title==='线上答疑'),'event source is named');
 const candidate=eventConflict.conflicts[0].candidates[0];
 assert(!(candidate.start<='20:30'&&'20:30'<candidate.end),'candidate interval does not cover the event time');

 const full=makeState([task()],{timetable:[{id:'evening',label:'晚间学习',kind:'study',weekdays:[0,1,2,3,4,5,6],start:'19:00',end:'20:00'},{id:'class-evening',label:'晚课',kind:'busy',weekdays:[4],start:'19:00',end:'20:00'}]});
 const noGap=preview(full,{type:'edit_times',ids:[201],mode:'set',start:'19:00'});
 assert.equal(noGap.conflicts.length,1);
 assert.equal(noGap.conflicts[0].candidates.length,0,'no candidates when the day has no gap');
 assert(noGap.conflicts[0].shortage?.reason||noGap.conflicts[0].reason,'shortage explains the gap');
 assert.match(JSON.stringify(noGap.conflicts[0]),/空档|占用|时段|容量/);
 assert.throws(()=>applyAssistantActions(full,noGap,now),/冲突|候选|选择/);
 console.log('PASS phase2 events and shortage: event occupancy blocks candidates; full day reports a reasoned gap without retrying the model');
}

{
 // Two flexible tasks in one batch: a selected candidate becomes occupied for the remaining conflict.
 const state=makeState([task(),task({id:205,title:'英语单词',subject:'英语',due:date,minutes:30,start:'',end:''})]);
 const proposal=preview(state,{type:'edit_times',ids:[201,205],mode:'set',start:'19:00'});
 assert.equal(proposal.conflicts.length,2,'both tasks conflict with the class');
 assert.equal(proposal.changes.length,0);
 const first=selectScheduleConflictCandidate(state,proposal,0,proposal.conflicts[0].candidates[0],now);
 assert.equal(first.conflicts.length,1,'one conflict remains after selecting the first candidate');
 const remaining=first.conflicts[0];
 assert.equal(remaining.taskId,205);
 assert(remaining.candidates.length>=1);
 const selectedSlot={date,start:proposal.conflicts[0].candidates[0].start,end:proposal.conflicts[0].candidates[0].end};
 assertNoOverlap(remaining.candidates[0],[selectedSlot]);
 const second=selectScheduleConflictCandidate(state,first,0,remaining.candidates[0],now);
 assert.equal(second.conflicts.length,0);
 assert.equal(second.changes.length,2);
 assertNoOverlap(second.changes.find(c=>c.id===205).after,[selectedSlot]);
 const applied=applyAssistantActions(state,second,now);
 assert.equal(applied.tasks.find(t=>t.id===201).start,selectedSlot.start);
 assert.equal(applied.tasks.find(t=>t.id===205).start,remaining.candidates[0].start);
 assert(!(applied.tasks.find(t=>t.id===205).start<selectedSlot.end&&selectedSlot.start<applied.tasks.find(t=>t.id===205).end),'the second selected task cannot overlap the first selected slot');
 console.log('PASS phase2 batch alternatives: chosen slots participate in later occupancy checks');
}

{
 // Cross-day split task: shift conflicts are explained with block context and do not silently relocate.
 const split=task({id:204,title:'跨天英语阅读',subject:'英语',due:date,minutes:60,scheduleBlocks:[{id:'blk-a',date,start:'18:00',end:'18:30'},{id:'blk-b',date:nextDate,start:'18:30',end:'19:00'}]});
 const state=makeState([split],{timetable:[...windows,{id:'class-friday',label:'周五晚课',kind:'busy',weekdays:[5],start:'19:00',end:'20:00'}]});
 const shifted=preview(state,{type:'edit_times',ids:[204],mode:'shift',offsetMinutes:30});
 assert.equal(shifted.changes.length,0);
 assert(shifted.conflicts.length>=1,'the blocked block is reported instead of being moved elsewhere');
 assert(shifted.conflicts[0].sources.some(source=>source.kind==='class'));
 assert(Array.isArray(shifted.conflicts[0].candidates));
 assert.equal(state.tasks[0].scheduleBlocks[1].start,'18:30','the attempted shift never mutates the task');
 console.log('PASS phase2 split task: blocked cross-day block is explained; no silent relocation');
}

{
 // A conflict raised while revising a pending draft keeps the old draft change
 // until a candidate is selected; selection still compares against original data.
 const state=makeState([task()]);
 const first=preview(state,{type:'edit_times',ids:[201],mode:'set',start:'18:00'});
 assert.equal(first.changes.length,1);
 const pendingDraft={kind:'schedule',changes:first.changes,timetable:first.timetable};
 const revision=previewAgentSchedule(state,{reply:'英语改成19:00，请核对。',actions:[{type:'edit_times',ids:[201],mode:'set',start:'19:00'}],draft:{mode:'revise'}},learningFor(state),now,{pendingDraft});
 assert.equal(revision.conflicts.length,1);
 assert.equal(revision.changes.length,1,'the earlier 18:00 draft remains visible while 19:00 is unresolved');
 assert.equal(revision.changes[0].after.start,'18:00');
 assert.deepEqual(revalidateAssistantProposal(state,revision,now).conflicts,revision.conflicts);
 assert.throws(()=>applyAssistantActions(state,revision,now),/冲突|候选|选择/);
 const chosen=selectScheduleConflictCandidate(state,revision,0,revision.conflicts[0].candidates[0],now);
 assert.equal(chosen.conflicts.length,0);
 assert.equal(chosen.changes.length,1);
 assert.equal(chosen.changes[0].before.start,'','before is still the original committed task');
 assert.equal(chosen.changes[0].after.start,revision.conflicts[0].candidates[0].start);
 assert.deepEqual(revalidateAssistantProposal(state,chosen,now).changes,chosen.changes);
 const applied=applyAssistantActions(state,chosen,now);
 assert.equal(applied.tasks[0].start,revision.conflicts[0].candidates[0].start);
 assert.equal(undoAssistantActions({...state,...applied},chosen).restored,1);
 console.log('PASS phase2 draft conflict: unresolved retime keeps prior draft, candidate selection applies and undoes against original data');
}

console.log('PASS AGENT INTELLIGENCE PHASE 2: conflict sources, same-day candidates, optional next day, event/occupancy/shortage handling, batch slot participation and split-task conflicts');
