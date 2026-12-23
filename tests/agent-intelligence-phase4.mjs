import assert from 'node:assert/strict';
import {initialState} from '../src/lib/initial-state.mjs';
import {buildAssistantContext} from '../src/lib/assistant-context.mjs';
import {previewAgentSchedule,applyAssistantActions,undoAssistantActions,revalidateAssistantProposal,describeScheduleStateChange} from '../src/lib/assistant-actions.mjs';
import {previewWriteTool,applyWriteTool,undoWriteTool} from '../src/lib/agent-write-tools.mjs';
import {createStudyAgentGraph} from '../src/lib/agent-graph.mjs';
import {parseAssistantAnswer} from '../src/lib/assistant-actions.mjs';
import {scheduleVersion} from '../src/lib/plan-history.mjs';
import {shiftDay} from '../src/lib/planner.mjs';

const clone=value=>JSON.parse(JSON.stringify(value));
const now=new Date('2026-11-03T10:00:00+08:00');
const tomorrow='2026-11-04',dayAfter='2026-11-05',week='2026-11-08';
const timetable={windows:[{id:'study',label:'学习时段',kind:'study',weekdays:[0,1,2,3,4,5,6],start:'07:00',end:'23:00'}]};
const makeState=(tasks,extra={})=>initialState({tasks,settings:{studyTimetable:timetable,...(extra.settings||{})},events:extra.events||[],goals:extra.goals||[]},'2026-11-03');
const learningFor=(state,text='调整安排')=>buildAssistantContext(state,text,{includeContext:true},now);
const preview=(state,actions,text='调整安排')=>previewAgentSchedule(state,{reply:'请核对预览。',actions},learningFor(state,text),now);

{
 // 14 days × three subjects = 42 tasks from the real write-tool preview and undo path.
 const state=makeState([]);const items=['数学','英语','408'].map((subject,index)=>({title:subject+'每日一练',subject,minutes:[60,30,60][index],priority:['高','中','高'][index],due:tomorrow}));
 const request={name:'create_task_series',args:{items,rule:'daily',count:14},requestId:'series-42',idempotencyKey:'series-42-key',workspaceId:'w'};
 const proposal=previewWriteTool(state,request,{workspaceId:'w',now});
 assert.equal(proposal.changes.length,42,'three groups × fourteen days expand to 42 items');
 assert.equal(proposal.updates.tasks.length,42);
 assert.equal(proposal.counts.matched,42);assert.equal(proposal.counts.changed,42);assert.equal(proposal.counts.unchanged,0);assert.equal(proposal.counts.conflicts,0);
 assert.equal(proposal.updates.tasks[0].due,tomorrow);assert.equal(proposal.updates.tasks.at(-1).due,shiftDay(tomorrow,13));
 assert.deepEqual([...new Set(proposal.updates.tasks.map(task=>task.due))].map(date=>proposal.updates.tasks.filter(task=>task.due===date).length),[3,3,3,3,3,3,3,3,3,3,3,3,3,3]);
 const applied=applyWriteTool(state,proposal,{workspaceId:'w',now,requestId:'series-42',confirmed:true});
 assert.equal(state.tasks.length,0,'preview and apply never mutate the committed input');
 assert.equal(applied.updates.tasks.length,42);
 assert.equal(undoWriteTool({...state,...applied.updates},proposal).restored,42);
 console.log('PASS phase4 42-item series: real expansion preview, actual counts, single apply and full undo');
}

{
 // Counts distinguish matched, changed and unchanged; query counts remain in the read scope.
 const state=makeState([
  {id:1,title:'英语一',subject:'英语',due:tomorrow,minutes:60,priority:'中',start:'19:00',end:'20:00',done:false,actual:0},
  {id:2,title:'英语二',subject:'英语',due:dayAfter,minutes:60,priority:'中',start:'18:00',end:'19:00',done:false,actual:0},
  {id:3,title:'数学',subject:'数学',due:tomorrow,minutes:60,priority:'高',start:'08:00',end:'09:00',done:false,actual:0},
 ]);
 const learning=learningFor(state,'看看英语任务');
 assert.equal(learning.scope.counts.tasks,3,'read scope count is independent of the write scope');
 const result=previewAgentSchedule(state,{reply:'把英语都设到七点。',actions:[{type:'edit_times',ids:[1,2],mode:'set',start:'19:00',end:'20:00'}]},learning,now);
 assert.equal(result.changes.length,1,'only the task whose time actually changes is in changed');
 assert.equal(result.changes[0].id,2);
 assert.equal(result.counts.matched,2);assert.equal(result.counts.changed,1);assert.equal(result.counts.unchanged,1);assert.equal(result.counts.conflicts,0);assert.equal(result.counts.skipped,0);
 assert.equal(result.actions[0].ids.length,2,'write scope still records both matched targets');
 assert.equal(state.tasks.find(task=>task.id===2).start,'18:00','preview never writes');
 console.log('PASS phase4 counts: matched 2, changed 1, unchanged 1; read scope and write scope stay separate');
}

{
 // A no-gap conflict is a reported conflict, not a bogus change count.
 const state=makeState([{id:11,title:'英语',subject:'英语',due:tomorrow,minutes:60,priority:'中',start:'',end:'',done:false,actual:0}],{settings:{studyTimetable:{windows:[{id:'only',label:'仅晚课',kind:'study',weekdays:[0,1,2,3,4,5,6],start:'19:00',end:'20:00'},{id:'busy',label:'晚课',kind:'busy',weekdays:[0,1,2,3,4,5,6],start:'19:00',end:'20:00'}]}}});
 const result=previewAgentSchedule(state,{reply:'19:00 开始',actions:[{type:'edit_times',ids:[11],mode:'set',start:'19:00'}]},learningFor(state),now);
 assert.equal(result.changes.length,0);
 assert.equal(result.conflicts.length,1);
 assert.equal(result.counts.matched,1);assert.equal(result.counts.changed,0);assert.equal(result.counts.conflicts,1);assert.equal(result.counts.skipped,0);
 assert(result.conflicts[0].shortage?.reason);
 assert.throws(()=>applyAssistantActions(state,result,now),/冲突|候选|选择/);
 console.log('PASS phase4 conflict counts: matched 1, changed 0, conflicts 1 with a shortage reason and no write');
}

{
 // Revising a draft cannot silently expand the write scope to other tasks.
 const state=makeState([
  {id:31,title:'草稿内数学',subject:'数学',due:tomorrow,minutes:60,priority:'高',start:'08:00',end:'09:00',done:false,actual:0},
  {id:32,title:'草稿内英语',subject:'英语',due:tomorrow,minutes:60,priority:'中',start:'19:00',end:'20:00',done:false,actual:0},
  {id:33,title:'范围外数学',subject:'数学',due:week,minutes:60,priority:'中',start:'08:00',end:'09:00',done:false,actual:0},
 ]);
 const first=preview(state,[{type:'edit_times',selector:{startDate:tomorrow,endDate:tomorrow,subjects:['数学','英语']},mode:'shift',offsetMinutes:30}],'把明天数学英语后移半小时');
 assert.equal(first.changes.length,2);
 const pendingDraft={kind:'schedule',changes:first.changes,timetable:first.timetable};
 assert.throws(()=>previewAgentSchedule(state,{reply:'都后移',actions:[{type:'edit_times',ids:[31,32,33],mode:'shift',offsetMinutes:30}],draft:{mode:'revise'}},learningFor(state),now,{pendingDraft}),/草稿|扩大|范围/,'revise cannot add task 33 that was not in the draft');
 assert.deepEqual(state.tasks.filter(task=>task.id!==33).map(task=>task.start),['08:00','19:00'],'rejected scope expansion does not preview or write');
 console.log('PASS phase4 scope guard: revise rejects IDs outside the pending draft and points to replace mode');
}

{
 // Missing fields, nonexistent IDs and invalid dates return feedback and get one corrected model turn.
 const state=makeState([
  {id:41,title:'数学一',subject:'数学',due:tomorrow,minutes:60,priority:'高',start:'08:00',end:'09:00',done:false,actual:0},
  {id:42,title:'数学二',subject:'数学',due:dayAfter,minutes:60,priority:'中',start:'08:00',end:'09:00',done:false,actual:0},
 ]);
 const cases=[
  {first:{type:'edit_times',ids:[41]},feedback:/修改时段|mode/i},
  {first:{type:'edit_times',ids:[999],mode:'set',start:'10:00'},feedback:/不存在|任务/},
  {first:{type:'edit_times',ids:[41],mode:'set',start:'25:00'},feedback:/时间|开始/},
 ];
 for(const [index,item] of cases.entries()){
  let calls=0,commits=0,lastFeedback='';
  const graph=createStudyAgentGraph({
   loadContext:async()=>learningFor(state),
   askModel:async({feedback})=>{calls++;lastFeedback=feedback||'';return {ok:true,answer:JSON.stringify(calls===1?{reply:'先试试',actions:[item.first]}:{reply:'已修正，请核对预览。',actions:[{type:'edit_times',ids:[41],mode:'set',start:'10:00',end:'11:00'}]})};},
   parseAnswer:parseAssistantAnswer,
   runReadTool:async()=>({ok:true}),
   buildProposal:async parsed=>previewAgentSchedule(state,parsed,learningFor(state),now),
   readCurrentVersion:async()=>scheduleVersion(state),
   commit:async()=>{commits++;return {ok:true};},
  });
  const result=await graph.invoke({runId:`bad-${index}`,request:'把数学一改到十点',baselineVersion:scheduleVersion(state)},graph.configFor(`bad-${index}`));
  assert.equal(calls,2,`case ${index}: invalid output triggers exactly one feedback retry`);
  assert.match(lastFeedback,item.feedback);
  assert.equal(result.phase,'awaiting_confirmation',`case ${index}: corrected output becomes a preview`);
  assert.equal(result.proposal.changes.length,1);
  assert.equal(commits,0);
 }

 // Two invalid attempts stop without writing and explain the concrete reason.
 let calls=0,commits=0;
 const failing=createStudyAgentGraph({
  loadContext:async()=>learningFor(state),
  askModel:async()=>{calls++;return {ok:true,answer:JSON.stringify({reply:'仍然缺少字段',actions:[{type:'edit_times',ids:[41]}]})};},
  parseAnswer:parseAssistantAnswer,runReadTool:async()=>({ok:true}),
  buildProposal:async parsed=>previewAgentSchedule(state,parsed,learningFor(state),now),
  readCurrentVersion:async()=>scheduleVersion(state),commit:async()=>{commits++;return {};},
 });
 const failed=await failing.invoke({runId:'two-failures',request:'把数学一改到十点',baselineVersion:scheduleVersion(state)},failing.configFor('two-failures'));
 assert.equal(calls,2,'the graph retries at most once after validation feedback');
 assert.equal(failed.phase,'failed');assert.match(failed.error,/修改时段|mode/i);
 assert.equal(commits,0,'a still-invalid action never writes');
 console.log('PASS phase4 model correction: missing fields, nonexistent ID and invalid date recover once; two failures stop with a concrete reason and zero writes');
}

{
 // Confirmation rejects task status, event, timetable and task-set changes; undo never overwrites later work or new events.
 const base=makeState([
  {id:51,title:'数学',subject:'数学',due:tomorrow,minutes:60,priority:'高',start:'08:00',end:'09:00',done:false,actual:0},
  {id:52,title:'英语',subject:'英语',due:dayAfter,minutes:60,priority:'中',start:'19:00',end:'20:00',done:false,actual:0},
 ]);
 const set=preview(base,[{type:'edit_times',ids:[51],mode:'set',start:'10:00',end:'11:00'}],'数学改到十点');
 assert.equal(set.changes.length,1);
 assert.throws(()=>applyAssistantActions({...base,events:[{id:'ev',title:'临时会议',date:tomorrow,time:'10:30',done:false}]},set,now),/变化|冲突/,'an event added before confirmation invalidates/rechecks the preview');
 assert.throws(()=>applyAssistantActions({...base,tasks:base.tasks.map(task=>task.id===51?{...task,start:'10:00',end:'11:00'}:task)},set,now),/变化/,'task status/content changed before confirmation');
 assert.throws(()=>applyAssistantActions({...base,tasks:base.tasks.map(task=>task.id===51?{...task,done:true}:task)},set,now),/变化/,'completed task before confirmation');
 assert.throws(()=>applyAssistantActions({...base,tasks:base.tasks.map(task=>task.id===51?{...task,actual:10}:task)},set,now),/变化/,'learning progress added before confirmation');
 assert.throws(()=>applyAssistantActions({...base,settings:{...base.settings,studyTimetable:{windows:[...timetable.windows,{id:'new-busy',label:'新课程',kind:'busy',weekdays:[new Date(tomorrow+'T12:00:00Z').getUTCDay()],start:'10:00',end:'11:00'}]}}},set,now),/变化|冲突/,'a timetable change before confirmation is rechecked');
 assert.throws(()=>applyAssistantActions({...base,tasks:base.tasks.filter(task=>task.id!==51)},set,now),/变化|不存在/,'a removed task before confirmation invalidates the preview');
 const applied=applyAssistantActions(base,set,now);
 assert.equal(applied.tasks.find(task=>task.id===51).start,'10:00');
 const laterManual={...base,...applied,tasks:applied.tasks.map(task=>task.id===51?{...task,actual:20}:task)};
 assert.equal(undoAssistantActions(laterManual,set).restored,0,'undo keeps later focus/actual progress');
 const laterEvent={...base,...applied,events:[{id:'later',title:'后来安排',date:tomorrow,time:'08:30',done:false}]};
 assert.equal(undoAssistantActions(laterEvent,set).restored,0,'undo does not restore a task into a slot occupied by a later event');
 const laterEdit={...base,...applied,tasks:applied.tasks.map(task=>task.id===51?{...task,title:'手动改名'}:task)};
 assert.equal(undoAssistantActions(laterEdit,set).restored,0,'undo keeps a later manual edit instead of overwriting it');
 console.log('PASS phase4 confirmation checks: task status, events, timetable, progress and removed tasks are rechecked; undo preserves later work and events');
}

{
 // State diff summary explains what changed while waiting.
 const before=makeState([{id:61,title:'数学',subject:'数学',due:tomorrow,minutes:60,priority:'高',start:'08:00',end:'09:00',done:false,actual:0}]);
 const after={...before,tasks:[...before.tasks,{id:62,title:'外部数学模考',subject:'数学',due:week,minutes:60,priority:'中',start:'08:00',end:'09:00',done:false,actual:0}],events:[{id:'e1',title:'答疑',date:week,time:'09:30',done:false}]};
 const diff=describeScheduleStateChange(before,after);
 assert(diff.items.some(item=>item.includes('外部数学模考')),'added task is named');
 assert(diff.items.includes('日历事件已更新'));
 assert.match(diff.summary,/外部数学模考|日历事件/);
 const moved={...before,tasks:before.tasks.map(task=>task.id===61?{...task,start:'09:00',end:'10:00'}:task)};
 const movedDiff=describeScheduleStateChange(before,moved);
 assert(movedDiff.items.some(item=>item.includes('数学')&&item.includes('开始')&&item.includes('结束')));
 console.log('PASS phase4 state diff: added tasks, edited fields, timetable/events are named for the waiting preview');
}

console.log('PASS AGENT INTELLIGENCE PHASE 4: real counts, 42-item expansion, feedback correction, stale confirmation guards and safe undo');
