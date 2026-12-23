import assert from 'node:assert/strict';
import {initialState} from '../src/lib/initial-state.mjs';
import {buildAssistantQuestion,parseAssistantAnswer,previewAgentSchedule,applyAssistantActions,revalidateAssistantProposal,undoAssistantActions} from '../src/lib/assistant-actions.mjs';
import {buildAssistantContext,describeAssistantContext} from '../src/lib/assistant-context.mjs';
import {scheduleVersion} from '../src/lib/plan-history.mjs';
import {runAgentTool} from '../src/lib/agent-tools.mjs';
import {createStudyAgentGraph} from '../src/lib/agent-graph.mjs';

const clone=value=>JSON.parse(JSON.stringify(value));
const now=new Date('2026-11-03T10:00:00+08:00');
const day=n=>{const d=new Date('2026-11-04T12:00:00+08:00');d.setDate(d.getDate()+n);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const dates=[0,1,2,3].map(day);
const tasks=dates.flatMap((due,index)=>{
  const math={id:101+index*2,title:`数学第${index+1}天`,subject:'数学',due,minutes:60,priority:'高',start:'08:00',end:'09:00',done:false,seriesId:'math-series',seriesIndex:index,seriesRule:'daily'};
  return [math,{id:102+index*2,title:`英语第${index+1}天`,subject:'英语',due,minutes:60,priority:'中',start:'19:00',end:'20:00',done:false,seriesId:'english-series',seriesIndex:index,seriesRule:'daily'}];
});
const base=initialState({tasks,settings:{dailyBudget:240,studyTimetable:{windows:[
  {id:'morning',label:'上午',kind:'study',weekdays:[0,1,2,3,4,5,6],start:'08:00',end:'12:00'},
  {id:'evening',label:'晚上',kind:'study',weekdays:[0,1,2,3,4,5,6],start:'18:00',end:'23:00'},
]}}},day(0));
const original=clone(base);
const range={startDate:dates[0],endDate:dates[3]};
const learningFor=()=>buildAssistantContext(base,`把${dates[0]}到${dates[3]}的数学和英语安排平移半小时`,{includeContext:true},now);

{
  const parsed=parseAssistantAnswer(JSON.stringify({reply:'先整体后移半小时，请核对。',actions:[{type:'edit_times',selector:{...range,subjects:['数学','英语']},mode:'shift',offsetMinutes:30}]}));
  const first=previewAgentSchedule(base,parsed,learningFor(),now);
  assert.equal(first.changes.length,8,'first draft should shift all eight tasks');
  assert.deepEqual(first.changes.map(c=>c.after.subject).sort(),[...Array(4).fill('数学'),...Array(4).fill('英语')].sort());
  assert.equal(first.changes.find(c=>c.id===101).after.start,'08:30');
  assert.equal(first.changes.find(c=>c.id===102).after.start,'19:30');
  assert.equal(JSON.stringify(base),JSON.stringify(original),'preview does not mutate committed tasks');

  const pendingDraft={kind:'schedule',actions:first.actions,changes:first.changes,timetable:first.timetable};
  const secondParsed=parseAssistantAnswer(JSON.stringify({reply:'英语再晚半小时，数学保持刚才的调整。',actions:[{type:'edit_times',ids:[102,104,106,108],mode:'shift',offsetMinutes:30}],draft:{mode:'revise'}}));
  const second=previewAgentSchedule(base,secondParsed,learningFor(),now,{pendingDraft});
  assert.equal(second.changes.length,8,'relative revision keeps unmentioned draft changes');
  assert.deepEqual(second.changes.filter(c=>c.after.subject==='数学').map(c=>[c.id,c.after.start]),[[101,'08:30'],[103,'08:30'],[105,'08:30'],[107,'08:30']]);
  assert.deepEqual(second.changes.filter(c=>c.after.subject==='英语').map(c=>[c.id,c.after.start]),[[102,'20:00'],[104,'20:00'],[106,'20:00'],[108,'20:00']]);
  assert.deepEqual(second.changes.find(c=>c.id===101).before,base.tasks.find(t=>t.id===101),'full diff keeps the original task as before');
  assert.equal(JSON.stringify(base),JSON.stringify(original));
  assert.deepEqual(revalidateAssistantProposal(base,second,now).changes,second.changes,'revision can be revalidated for confirmation');
  assert.throws(()=>applyAssistantActions({...base,tasks:base.tasks.map(t=>t.id===101?{...t,title:'外部修改'}:t)},second,now),/变化/,'changed task invalidates draft');

  const secondDraft={kind:'schedule',actions:second.actions,changes:second.changes,timetable:second.timetable};
  const thirdParsed=parseAssistantAnswer(JSON.stringify({reply:'只保留英语的调整，数学恢复原计划。',actions:[],draft:{mode:'revise',retain:{subjects:['英语']}}}));
  assert.deepEqual(thirdParsed.actions,[],'retain-only revision can use an empty action list');
  const third=previewAgentSchedule(base,thirdParsed,learningFor(),now,{pendingDraft:secondDraft});
  assert.equal(third.changes.length,4,'retain-only revision keeps only English changes');
  assert.deepEqual(third.changes.map(c=>c.id),[102,104,106,108]);
  assert(third.changes.every(c=>c.after.start==='20:00'&&c.before.start==='19:00'));
  assert.deepEqual(revalidateAssistantProposal(base,third,now).changes,third.changes);
  const applied=applyAssistantActions(base,third,now);
  assert.equal(JSON.stringify(base),JSON.stringify(original),'apply never mutates its input state');
  assert.equal(applied.tasks.find(t=>t.id===101).start,'08:00');
  assert.equal(applied.tasks.find(t=>t.id===102).start,'20:00');
  assert.equal(undoAssistantActions({...base,...applied},third).restored,4,'whole revised batch can be undone');
  console.log('PASS phase1 drafts: baseline -> relative revision -> retain-only -> confirm/undo');
}

{
  // A fresh "replace" action starts from committed data, not the previous draft.
  const first=previewAgentSchedule(base,{reply:'整体后移',actions:[{type:'edit_times',selector:{...range,subjects:['数学','英语']},mode:'shift',offsetMinutes:30}]},learningFor(),now);
  const pendingDraft={kind:'schedule',changes:first.changes,timetable:first.timetable};
  const replacement=previewAgentSchedule(base,{reply:'只改英语，数学恢复原样。',actions:[{type:'edit_times',ids:[102,104,106,108],mode:'shift',offsetMinutes:30}]},learningFor(),now,{pendingDraft});
  assert.equal(replacement.changes.length,4,'replace mode drops previous draft changes not restated');
  assert(replacement.changes.every(c=>c.before.start==='19:00'&&c.after.start==='19:30'));
  assert.equal(revalidateAssistantProposal(base,replacement,now).changes.length,4);
  console.log('PASS phase1 replace: new committed-data preview replaces old draft');
}

{
  // Selectors cover series, subjects, date ranges, weekday exclusions and exclusions.
  const varied=clone(base);
  for(const task of varied.tasks){
    if(task.subject==='数学'){task.start='07:30';task.end='08:30';}
    else{task.start='09:00';task.end='10:00';}
  }
  const learning=buildAssistantContext(varied,'调整这些任务',{includeContext:true},now);
  const shiftSeries=previewAgentSchedule(varied,{reply:'英语系列整体提前。',actions:[{type:'edit_times',selector:{seriesId:'english-series',...range},mode:'shift',offsetMinutes:-30}]},learning,now);
  assert.deepEqual(shiftSeries.changes.map(c=>c.id),[102,104,106,108]);
  assert(shiftSeries.changes.every(c=>c.after.start==='08:30'));

  const excluded=previewAgentSchedule(varied,{reply:'除周三英语外都设到晚上七点。',actions:[{type:'edit_times',selector:{...range,subjects:['英语'],excludeWeekdays:[3]},mode:'set',start:'19:00',end:'20:00'}]},learning,now);
  assert.equal(excluded.changes.length,3,'Wednesday English is excluded; other three English tasks are set');
  assert(!excluded.changes.some(c=>c.id===102),'the first day, 2026-11-04, is Wednesday');

  const excludedSubjects=previewAgentSchedule(varied,{reply:'数学任务前移，英语先不动。',actions:[{type:'edit_times',selector:{...range,excludeSubjects:['英语']},mode:'shift',offsetMinutes:30}]},learning,now);
  assert.deepEqual(excludedSubjects.changes.map(c=>c.id),[101,103,105,107]);
  assert.throws(()=>previewAgentSchedule(varied,{reply:'bad',actions:[{type:'edit_times',selector:{...range,excludeWeekdays:['周三']},mode:'shift',offsetMinutes:30}]},learning,now),/排除|星期/);
  console.log('PASS phase1 selectors: range, subjects, series, weekday and subject exclusions resolve to real IDs');
}

{
  // Selectors also filter series by negative selection and resolve to a subset.
  const learning=buildAssistantContext(base,'调整系列',{includeContext:true},now);
  const result=previewAgentSchedule(base,{reply:'保留数学系列，英语系列单独提前。',actions:[{type:'edit_times',selector:{...range,excludeSeriesIds:['math-series']},mode:'shift',offsetMinutes:-30}]},learning,now);
  assert.deepEqual(result.changes.map(c=>c.id),[102,104,106,108]);
  const byIds=previewAgentSchedule(base,{reply:'只调整两项。',actions:[{type:'edit_times',selector:{...range,subjects:['英语'],excludeIds:[104,106]},mode:'shift',offsetMinutes:-30}]},learning,now);
  assert.deepEqual(byIds.changes.map(c=>c.id),[102,108]);
  console.log('PASS phase1 exclusions: series and explicit task ID exclusions');
}

{
  // References are separate from the task snapshot and can name prior queries/executions.
  const refs={
    lastQuery:{tools:[{tool:'list_tasks',args:{startDate:dates[0],endDate:dates[1],subject:'数学'},ok:true,matchedCount:2,taskIds:[101,103]}]},
    lastExecuted:{kind:'schedule',ids:[102],changes:[{id:102,before:{due:dates[0],start:'19:00'},after:{due:dates[0],start:'19:30'}}]},
  };
  const question=JSON.parse(buildAssistantQuestion(base,'把刚才那两项改到后天',{includeContext:true,references:refs},now));
  assert.deepEqual(question.references,refs,'model receives prior query and executed-batch references separately from the live snapshot');
  assert.equal(question.pendingDraft,undefined,'no pending draft is invented');
  assert.match(describeAssistantContext(question.learning,question.history,true),/全部学习资料/);
  console.log('PASS phase1 references: previous query, pending draft and executed batch are distinct inputs');
}

{
  // Historical reporting failures: query counts must stay local and future unfinished work is not overdue.
  const state=initialState({tasks:[
    {id:1,title:'符合的数学一',subject:'数学',due:'2026-11-04',minutes:30},
    {id:2,title:'符合的数学二',subject:'数学',due:'2026-11-04',minutes:30},
    {id:3,title:'未来英语',subject:'英语',due:'2026-11-06',minutes:30},
    {id:4,title:'已逾期英语',subject:'英语',due:'2026-11-02',minutes:30},
    {id:5,title:'已完成数学',subject:'数学',due:'2026-11-05',minutes:30,done:true},
  ]},'2026-11-03');
  const learning=buildAssistantContext(state,'查看11月4日的数学任务',{includeContext:true},now);
  const result=runAgentTool('list_tasks',{date:'2026-11-04',subject:'数学'},learning,{now});
  assert.equal(result.ok,true);
  assert.equal(result.data.matchedCount,2,'only two tasks match the local query; global counts stay global');
  const overdue=runAgentTool('list_tasks',{timingState:'overdue'},learning,{now});
  assert.deepEqual(overdue.data.items.map(t=>t.id),[4]);
  assert.equal(learning.tasks.find(t=>t.id===3).timingState,'upcoming','a future unfinished task is upcoming, never overdue');
  console.log('PASS phase1 historical counts: local matchedCount and overdue boundaries');
}

{
  // Account/workspace style isolation for draft metadata is enforced by the preview APIs.
  const first=previewAgentSchedule(base,{reply:'整体后移',actions:[{type:'edit_times',selector:{...range,subjects:['数学']},mode:'shift',offsetMinutes:30}]},learningFor(),now);
  const foreign={...base,tasks:base.tasks.filter(t=>t.id<105)};
  assert.throws(()=>previewAgentSchedule(foreign,{reply:'只保留',actions:[],draft:{mode:'revise',retain:{subjects:['数学']}}},buildAssistantContext(foreign,'查看',{includeContext:true},now),now,{pendingDraft:{kind:'schedule',changes:first.changes,timetable:first.timetable}}),/变化|不存在|范围/,'a draft containing objects absent from the current workspace is rejected');
  console.log('PASS phase1 isolation: foreign draft objects never resolve against another workspace');
}

{
  // LangGraph treats a retain-only draft revision as a proposal, still pauses for confirmation, and never writes early.
  const committed=clone(base);
  const first=previewAgentSchedule(base,{reply:'整体后移',actions:[{type:'edit_times',selector:{...range,subjects:['数学','英语']},mode:'shift',offsetMinutes:30}]},learningFor(),now);
  const pendingDraft={kind:'schedule',changes:first.changes,timetable:first.timetable};
  let commits=0,modelCalls=0,proposals=0;
  const graph=createStudyAgentGraph({
    loadContext:async()=>learningFor(),
    askModel:async()=>{modelCalls++;return {ok:true,answer:JSON.stringify({reply:'只保留英语的调整，数学恢复原计划。',actions:[],draft:{mode:'revise',retain:{subjects:['英语']}}})};},
    parseAnswer:parseAssistantAnswer,
    runReadTool:async()=>({ok:true}),
    buildProposal:async parsed=>{proposals++;return previewAgentSchedule(base,parsed,learningFor(),now,{pendingDraft});},
    readCurrentVersion:async()=>scheduleVersion(base),
    commit:async proposal=>{commits++;const applied=applyAssistantActions(base,proposal,now);return {tasks:applied.tasks};},
  });
  const paused=await graph.invoke({runId:'draft-only',request:'只保留英语的调整',baselineVersion:scheduleVersion(base)},graph.configFor('draft-only'));
  assert.equal(paused.phase,'awaiting_confirmation');
  assert.equal(paused.proposal.changes.length,4);
  assert.deepEqual(paused.proposal.actions,[]);
  assert.equal(proposals,1,'a draft-only revision reaches buildProposal even with an empty actions array');
  assert.equal(commits,0);
  assert.equal(JSON.stringify(base),JSON.stringify(committed));
  const approved=await graph.approve('draft-only');
  assert.equal(commits,1,'confirmation commits exactly once');
  assert.equal(approved.result.tasks.find(t=>t.id===101).start,'08:00');
  assert.equal(approved.result.tasks.find(t=>t.id===102).start,'19:30');
  console.log('PASS phase1 graph: retain-only revision pauses for confirmation and commits once on approval');
}

console.log('PASS AGENT INTELLIGENCE PHASE 1: draft continuation, retain/replace semantics, enriched selectors, references and historical count boundaries');
