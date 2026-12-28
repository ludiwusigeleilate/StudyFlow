import assert from 'node:assert/strict';
import {previewAgentSchedule,buildAssistantQuestion,serializeAssistantQuestion,describeAssistantContext,buildAssistantContextSummary,parseAssistantAnswer,previewAssistantActions,applyAssistantActions,undoAssistantActions} from '../src/lib/assistant-actions.mjs';
import {initialState} from '../src/lib/initial-state.mjs';
import {validateGrowthSnapshot} from '../src/lib/growth-contract.mjs';
import {runReadTool} from '../src/lib/agent-tools.mjs';
const now=new Date(2026,9,24,10,0),clone=x=>JSON.parse(JSON.stringify(x));
const state=initialState({examDate:'2026-12-20',tasks:[{id:1,title:'10月15日数学',subject:'数学',due:'2026-10-15',minutes:30,done:false,start:'09:00',end:'09:30'},{id:2,title:'明天已有任务',subject:'英语',due:'2026-10-25',minutes:30,start:'08:00',end:'08:30',done:false}],notes:[{id:5,title:'早期笔记',content:'完整知识点',attachments:[{data:'private-image',name:'笔记图'}]}],settings:{dailyBudget:120,examToolsEnabled:true,studyTimetable:{windows:[{id:'course',label:'上课',kind:'busy',weekdays:[0],start:'09:00',end:'12:00'}]}},cloudConfig:{secretKey:'NEVER SEND'},profile:{nickname:'同学',avatar:'private-avatar'}},'2026-10-24');
const question=buildAssistantQuestion(state,'把10.15的任务移到10.25',{includeContext:true},now);
assert(question.includes('10月15日数学'),'date moves retain older unfinished source tasks');
assert(question.includes('完整知识点'),'task moves include all saved study data when the user allows full context');
assert(!question.includes('private-image'),'image file bytes are never sent with study context');
assert.equal(JSON.parse(buildAssistantQuestion(state,'解释一下二叉树的遍历',{includeContext:true},now)).learning.scope.complete,true,'knowledge questions still receive the complete learning snapshot');
const scoped=JSON.parse(question);
{
 const full={...state,notes:Array.from({length:6},(_,id)=>({id:id+1,title:'错题'+id,content:'正文'.repeat(22000),reason:'错因示例'}))};
 const references={pendingDraft:{kind:'schedule',changes:[{id:1}]},lastExecuted:{kind:'schedule',changes:[{id:2}]}};
 assert.throws(()=>buildAssistantQuestion(full,'继续调整',{references},now),{code:'NOTE_INDEX_AVAILABLE'});
 const small=JSON.parse(buildAssistantQuestion(full,'继续调整',{references,noteIndex:true},now));
 assert.deepEqual(small.references,references);
 assert.deepEqual(small.pendingDraft,references.pendingDraft);
 assert.deepEqual(small.learning.tasks,scoped.learning.tasks);
 assert.equal(small.learning.notes.length,6);
 assert.equal(small.learning.notes[5].title,'错题5');
 assert(!JSON.stringify(small).includes('正文')&&!JSON.stringify(small).includes('错因示例'));
 assert.equal(small.learning.scope.complete,false);
 assert.match(describeAssistantContext(small.learning,[]),/笔记仅含目录/);
 assert.equal(full.notes[0].content.length,44000);
 const privateTurn=JSON.parse(buildAssistantQuestion(full,'继续',{references,includeContext:false},now));
 assert(!privateTurn.references&&!privateTurn.pendingDraft);
 const sessions=Array.from({length:1800},(_,i)=>({id:i+1,taskId:1,subject:'数学',date:'2026-10-23',minutes:5}));
 const longDraft={kind:'schedule',changes:Array.from({length:500},(_,i)=>({id:i+1,title:'复习数学',after:{due:'2026-10-24'}}))};
 const daily=JSON.parse(buildAssistantQuestion({...state,sessions},'上次的方案继续',{references:{pendingDraft:longDraft}},now));
 assert.deepEqual(daily.learning.studyHistory,sessions);
 assert.deepEqual(daily.pendingDraft,longDraft);
 assert.equal(daily.learning.notes[0].content,'完整知识点');
 assert.equal(daily.learning.scope.complete,true);
 const tasks=Array.from({length:350},(_,i)=>({...scoped.learning.tasks[0],id:i+1,description:'题'.repeat(160)}));
 const data={...scoped,learning:{...scoped.learning,tasks},toolResults:[{tool:'list_tasks',ok:true,data:{matchedCount:350,items:tasks}}]};
 assert(JSON.stringify(data).length>250000);
 const packed=JSON.parse(serializeAssistantQuestion(data));
 assert.deepEqual(packed.toolResults[0].data.taskIds,tasks.map(t=>t.id));
 assert.equal(data.toolResults[0].data.items.length,350);
 assert.throws(()=>serializeAssistantQuestion({...data,learning:{...data.learning,tasks:tasks.concat(tasks)}}),/超过/);
}
{
 const sample={...state,tasks:[2,3,4,5].map(id=>({...state.tasks[1],id,priority:'中',remainingMinutes:30,due:'2026-10-'+(23+id),subject:id===4?'数学':'英语',locked:id===5}))};
 sample.tasks[1].scheduleBlocks=[{id:'first',date:'2026-10-26',start:'08:00',end:'08:30'}];
 const data=JSON.parse(buildAssistantQuestion(sample,'清空英语的固定时间',{},now)).learning;
 const preview=args=>previewAgentSchedule(sample,{reply:'预览',actions:[{type:'edit_times',...args}]},data,now);
 const selector={subjects:['英语']};
 const clear=preview({selector,mode:'clear'});
 assert.deepEqual(clear.actions[0].ids,[2,3]);
 assert.equal(sample.tasks[0].start,'08:00');
 const changed=applyAssistantActions(sample,clear,now);
 assert.equal(changed.tasks[1].scheduleBlocks.length,0);
 assert.equal(changed.tasks[0].start,'');
 assert.equal(changed.tasks[0].minutes,30);
 assert.equal(changed.tasks[0].due,sample.tasks[0].due);
 assert.equal(changed.tasks[2].start,'08:00');
 assert.equal(undoAssistantActions({...sample,...changed},clear).restored,2);
 const set=preview({selector,mode:'set',start:'19:00',end:'20:00'});
 assert.equal(set.changes[1].after.remainingMinutes,60);
 assert.equal(set.changes[1].after.scheduleBlocks[0].end,'20:00');
 assert.equal(preview({ids:[2],mode:'set',start:'06:30'}).changes[0].after.end,'07:00');
 assert.equal(preview({ids:[2],mode:'set',end:'21:30'}).changes[0].after.start,'21:00');
 assert.deepEqual(preview({selector:{all:true},mode:'clear'}).actions[0].ids,[2,3,4]);
 assert.deepEqual(preview({selector:{subjects:['英语'],startDate:'2026-10-25',endDate:'2026-10-25'},mode:'clear'}).actions[0].ids,[2]);
 sample.events=[{date:'2026-10-25',time:'19:05',title:'会议'}];
 const eventConflict=preview({ids:[2],mode:'set',start:'19:00'});
 assert.equal(eventConflict.changes.length,0);
 assert(eventConflict.conflicts[0].sources.some(source=>source.kind==='event'&&source.title==='会议'),'event conflicts are explained as selectable alternatives');
 sample.events=[];
 assert.equal(preview({selector,mode:'shift',offsetMinutes:15}).changes[1].after.start,'08:15');
 assert.throws(()=>preview({selector:{},mode:'clear'}));
 assert.throws(()=>preview({ids:[5],mode:'clear'}));
 const classConflict=preview({ids:[2],mode:'set',start:'10:00'});
 assert.equal(classConflict.changes.length,0);
 assert(classConflict.conflicts[0].sources.some(source=>source.kind==='class'),'class conflicts become a preview instead of a silent reschedule');
 assert.throws(()=>preview({ids:[2],mode:'shift',offsetMinutes:-540}));
 assert.throws(()=>preview({ids:[2],mode:'clear',date:'2026-10-26'}));
 assert.throws(()=>applyAssistantActions({...sample,tasks:[...sample.tasks,{...sample.tasks[0],id:99,start:'19:00',end:'19:30'}]},set,now));
}

assert.deepEqual(Object.keys(scoped),['request','today','learning','history']);
assert(scoped.learning.tasks.some(t=>t.id===2),'target occupancy stays available');
assert.deepEqual(scoped.learning.notes.map(note=>note.id),[5],'all saved notes are included');
assert.equal(scoped.learning.scope.omitted.attachmentImages,true);
assert.equal(scoped.learning.scope.omitted.accountCredentials,true);
assert.equal(scoped.learning.scope.omitted.modelKeys,true);
assert.equal(scoped.learning.capacity.find(d=>d.date==='2026-10-25').load,30);
assert.equal(scoped.learning.settings.dailyBudget,undefined,'the removed daily cap is not sent to the model');
assert.equal(scoped.learning.examDate,'2026-12-20');
assert(question.includes('同学'),'the assistant receives the allowlisted learning profile');
assert(!question.includes('NEVER SEND')&&!question.includes('private-avatar'),'account credentials and unapproved profile fields stay local');
const large={...state,notes:[{id:8,title:'二叉树遍历',subject:'408',content:'前序、中序、后序。'.repeat(1200)},{id:9,title:'英语作文',subject:'英语',content:'UNRELATED_PRIVATE_NOTE'}],tasks:[...state.tasks,{id:10,title:'远期无关任务',due:'2027-01-01',minutes:30}]};
const noteQuestion=JSON.parse(buildAssistantQuestion(large,'结合我的二叉树笔记解释遍历',{includeContext:true},now));
assert.deepEqual(noteQuestion.learning.notes.map(n=>n.id),[8,9]);
assert(noteQuestion.learning.notes[0].content.length>900,'authorized note content is not silently truncated');
assert(JSON.stringify(noteQuestion).includes('UNRELATED_PRIVATE_NOTE'),'all saved notes are available to the assistant');
const ambiguous=JSON.parse(buildAssistantQuestion(large,'讲一下我的笔记',{includeContext:true},now));
assert.equal(ambiguous.learning.notes.length,2,'ambiguous note requests still receive the complete note set');
const timetableQuestion=JSON.parse(buildAssistantQuestion(large,'识别截图并调整课表',{includeContext:true,hasImages:true},now));
assert(timetableQuestion.learning.settings.studyTimetable);
assert(JSON.stringify(timetableQuestion).includes('UNRELATED_PRIVATE_NOTE'));
assert(timetableQuestion.learning.tasks.some(t=>t.id===10),'timetable requests receive all current tasks');
const history=[{role:'user',content:'把10.15的任务移到10.25'},{role:'assistant',content:'LONG_ANSWER'.repeat(1000)},{role:'user',content:'那就明天吧'}];
const follow=JSON.parse(buildAssistantQuestion(large,'那后天呢',{includeContext:true,history},now));
assert(follow.learning.tasks.some(t=>t.id===1),'follow-up retains the original source-date intent');
assert(follow.learning.capacity.some(d=>d.date==='2026-10-26'),'follow-up uses the new destination date');
assert(follow.history.some(m=>m.content.includes('10.15')));
assert(follow.history.reduce((sum,m)=>sum+m.content.length,0)<=3200,'follow-up history has a fixed small bound');
assert(follow.history.some(m=>m.role==='assistant'&&m.content.length<=1500),'large assistant answers are clipped before reuse');
assert.equal(JSON.parse(buildAssistantQuestion(large,'解释什么是线性代数',{includeContext:true,history},now)).learning.scope.complete,true,'new topics still receive the full learning snapshot');
assert.equal(JSON.parse(buildAssistantQuestion(large,'那什么是线性代数',{includeContext:true,history},now)).learning.scope.complete,true,'a new topic does not truncate the learning snapshot');
assert.equal(JSON.parse(buildAssistantQuestion(large,'解释操作系统的任务调度算法是什么',{includeContext:true},now)).learning.scope.complete,true,'knowledge questions can use the complete personal study context');
const repeatedDate=JSON.parse(buildAssistantQuestion(state,'那改到今天',{history:[{role:'user',content:'把今天的任务改到明天'}]},now));
assert.equal(repeatedDate.learning.capacity.at(-1).date,'2026-10-24','the last stated destination wins even if that date was mentioned earlier');
assert.match(buildAssistantContextSummary(state,'解释二叉树',{},now),/全部学习资料/);
assert.match(buildAssistantContextSummary(state,'把10.15的任务移到10.25',{},now),/2 项任务.*1 份笔记/);
const busyState={...state,tasks:[...Array.from({length:120},(_,i)=>({id:i+20,title:`任务${i}`,due:'2026-10-15',minutes:5,done:false})),{id:999,title:'目标日已完成任务',due:'2026-10-25',minutes:60,done:true}],sessions:[{taskId:20,date:'2026-10-15',minutes:5}]};
const bounded=JSON.parse(buildAssistantQuestion(busyState,'把10.15未完成任务移到10.25',{},now));
assert.equal(bounded.learning.tasks.length,121,'all tasks are included without an arbitrary task-count cap');
assert.equal(bounded.learning.tasks.find(t=>t.id===20).canMove,false,'prior learning progress remains explicit');
assert.equal(bounded.learning.scope.clarification,'');
assert.equal(bounded.learning.capacity.find(day=>day.date==='2026-10-25').load,60,'target capacity includes all scheduled records');
const dated=JSON.parse(buildAssistantQuestion({...state,tasks:[...state.tasks,{id:66,title:'其他旧任务',due:'2026-09-01',minutes:15,done:false}]},'把10.15未完成任务移到10.25',{},now));
assert(dated.learning.tasks.some(t=>t.id===66),'an explicit task date range still sends the complete task set');
assert.deepEqual(dated.learning.scope.taskRange,{start:'2026-10-15',end:'2026-10-15',matched:1,total:3},'a destination is not part of the source interval');
assert.equal(dated.learning.scope.counts.tasks,3,'the task count reports all sent tasks');
assert.equal(dated.learning.scope.counts.totalTasks,3,'the complete task count remains explicit');
const todayOnly=JSON.parse(buildAssistantQuestion(state,'安排今天尚未完成任务',{},now));
assert(todayOnly.learning.tasks.some(t=>t.due>'2026-10-24'),'today-only questions still include future tasks for accurate context');
assert.equal(todayOnly.learning.tasks.find(t=>t.id===1).timingState,'overdue','past unfinished tasks carry a local overdue classification');
assert.equal(todayOnly.learning.tasks.find(t=>t.id===2).timingState,'upcoming','future unfinished tasks are explicitly marked upcoming');
assert.equal(todayOnly.learning.scope.counts.overdueTasks,1,'agent receives a deterministic count of overdue tasks');
assert.equal(todayOnly.learning.scope.counts.upcomingTasks,1,'agent receives a deterministic count of future tasks');
const historyRangeState=initialState({tasks:[
 {id:31,title:'范围数学一',subject:'数学',due:'2026-10-20',minutes:30},
 {id:32,title:'范围英语',subject:'英语',due:'2026-10-20',minutes:30},
 {id:33,title:'范围408',subject:'408',due:'2026-10-21',minutes:30},
 {id:34,title:'范围数学二',subject:'数学',due:'2026-10-24',minutes:30},
 {id:35,title:'范围外任务',subject:'数学',due:'2026-10-25',minutes:30},
]},'2026-10-24');
const inheritedRange=JSON.parse(buildAssistantQuestion(historyRangeState,'就先数学和408，英语先不动，找最近空档',{history:[{role:'user',content:'10月20号到24号的任务都没做完'}]},now));
assert.deepEqual(inheritedRange.learning.scope.taskRange,{start:'2026-10-20',end:'2026-10-24',matched:4,total:5},'a short follow-up inherits the complete prior task-date range');
assert(inheritedRange.learning.capacity.some(day=>day.date==='2026-10-25'),'nearest-slot follow-ups receive future capacity, not only the past source range');
const priorTasks=[{role:'user',content:'只看没做完的数学和英语，周末有空。'},{role:'assistant',content:'找到了两项未完成任务。'}];
for(const request of ['刚才那两项怎么安排','那两个如何安排','你上面提到的任务怎么安排','再解释一下刚才的方案']){
 const next=JSON.parse(buildAssistantQuestion(state,request,{history:priorTasks},now));
 assert.deepEqual(next.history,priorTasks,request);
 const later=JSON.parse(buildAssistantQuestion(state,'就按这个来',{history:[...priorTasks,{role:'user',content:request}]},now));
 assert.deepEqual(later.history.slice(0,2),priorTasks,'a follow-up cannot become a new topic boundary');
}
const privateHistory=[{role:'user',content:'结合我的笔记解释考研错题'},{role:'assistant',content:'你的私人笔记写着 PRIVATE_NOTE_EXCERPT'}];
const independent=JSON.parse(buildAssistantQuestion(state,'解释二叉树的遍历',{history:privateHistory},now));
assert.deepEqual(independent.history,[],'independent questions drop unrelated private conversation history');
assert(!JSON.stringify(independent).includes('PRIVATE_NOTE_EXCERPT'));
assert.match(buildAssistantContextSummary(state,'继续详细说明',{history:privateHistory},now),/当前对话最近 2 条消息/,'scope discloses retained conversation history');
const longHistory=Array.from({length:35},(_,index)=>[{role:'user',content:`查看任务，第${index+1}轮`},{role:'assistant',content:`任务答复，第${index+1}轮`}]).flat();
assert.equal(JSON.parse(buildAssistantQuestion(state,'继续',{history:longHistory},now)).history.length,60,'same-topic context retains up to thirty conversation turns');
const rangedLearning=JSON.parse(buildAssistantQuestion({...state,tasks:[...state.tasks,{id:77,title:'区间外',due:'2026-11-02',minutes:30,done:false}]},'查看10月15日至10月25日的任务',{},now)).learning;
const ranged=runReadTool('list_tasks',{startDate:'2026-10-15',endDate:'2026-10-25'},rangedLearning);
assert.deepEqual(ranged.data.items.map(task=>task.id),[1,2],'task tools can query an exact inclusive date interval');
assert.equal(ranged.data.matchedCount,2,'task query reports the exact result count');
const jointState={...state,tasks:[...state.tasks,{id:70,title:'目标已有任务',due:'2026-10-29',minutes:45,done:true},{id:71,title:'不相关旧任务',due:'2026-09-01',minutes:60,done:false}]};
for(const hasImages of [false,true]){
 const joint=JSON.parse(buildAssistantQuestion(jointState,'把10.15的任务按课表移到10.29',{hasImages},now));
 assert(joint.learning.tasks.some(t=>t.id===1),'timetable requests preserve explicitly dated older source tasks, with or without screenshots');
 assert(joint.learning.tasks.some(t=>t.id===70),'joint requests retain target occupancy records');
 assert(joint.learning.tasks.some(t=>t.id===71),'the assistant receives the complete task set outside the requested date range too');
 assert.equal(joint.learning.capacity.find(d=>d.date==='2026-10-29').load,45);
}
const clarificationHistory=[{role:'user',content:'识别课表截图并导入'},{role:'assistant',content:'请补充第一节的具体时间'}];
const clarify=JSON.parse(buildAssistantQuestion(state,'周一第一节从8点到9点',{history:clarificationHistory},now));
assert.equal(clarify.learning?.scope.kind,'all','a timetable clarification retains the complete learning context');
assert(clarify.history.some(m=>m.content.includes('识别课表')));
assert.equal(JSON.parse(buildAssistantQuestion(state,'怎样制定课表？',{},now)).learning.scope.complete,true,'general timetable advice can use the full learning context');
const longRange=JSON.parse(buildAssistantQuestion(state,'重排10.24到12.01的任务',{},now));
assert.match(longRange.learning.scope.clarification,/14天|14 天/,'oversized date ranges explicitly request a narrower range');
assert.equal(longRange.learning.capacity.length,0,'oversized ranges never send a misleading discontinuous date selection');
const distantMove=JSON.parse(buildAssistantQuestion(state,'把今天的任务移到12.01',{},now));
assert.equal(distantMove.learning.capacity.at(-1)?.date,'2026-12-01','a single-date move can target a later date without becoming a long replan');
assert.equal(distantMove.learning.capacity.length,1);
const privateThenGeneral=[...privateHistory,{role:'user',content:'解释二叉树的遍历'},{role:'assistant',content:'二叉树有前序、中序和后序遍历。'}];
const generalFollow=JSON.parse(buildAssistantQuestion(state,'继续详细说明',{history:privateThenGeneral},now));
assert(!JSON.stringify(generalFollow).includes('PRIVATE_NOTE_EXCERPT'),'a follow-up to a new topic does not revive an older personal topic');
assert(!question.includes('NEVER SEND')&&!question.includes('private-image')&&!question.includes('private-avatar'),'only allowlisted learning data leaves the app');
assert.equal(JSON.parse(buildAssistantQuestion(state,'普通问题',{includeContext:false},now)).learning,null);
assert.deepEqual(parseAssistantAnswer('普通学习建议'),{reply:'普通学习建议',actions:[]});
assert.throws(()=>parseAssistantAnswer('{"reply":"完成","actions":[{"type":"delete_all"}]}'),/不支持/);
const move={reply:'移动预览',actions:[{type:'move_tasks',ids:[1],date:'2026-10-25'}]};
const proposal=previewAssistantActions(state,move,now);
assert.equal(state.tasks[0].due,'2026-10-15','preview never mutates data');
assert.equal(proposal.changes[0].after.due,'2026-10-25');
assert.equal(proposal.changes[0].after.start,'14:00','avoid existing task and class with study break');
const updates=applyAssistantActions(state,proposal,now);
assert.equal(updates.tasks.find(t=>t.id===1).due,'2026-10-25');assert.equal(updates.tasks.find(t=>t.id===1).title,state.tasks[0].title);
const edited=clone(state);edited.tasks[0].title='其他窗口已编辑';
assert.throws(()=>applyAssistantActions(edited,proposal,now),/变化/);
assert.throws(()=>previewAssistantActions({...state,tasks:state.tasks.map(t=>({...t,done:t.id===1}))},move,now),/完成|学习记录/);
assert.doesNotThrow(()=>previewAssistantActions({...state,settings:{...state.settings,dailyBudget:30}},move,now),'legacy dailyBudget does not block a valid move');
assert.throws(()=>previewAssistantActions(state,{...move,actions:[{...move.actions[0],date:'2026-10-23'}]},now),/日期/);
assert.throws(()=>previewAssistantActions(state,{...move,actions:[{...move.actions[0],ids:[1,1]}]},now),/重复/);
assert.throws(()=>previewAssistantActions({...state,goals:[{id:9,deadline:'2026-10-24'}],tasks:state.tasks.map(t=>t.id===1?{...t,goalId:9}:t)},move,now),/截止/);
const timetable={type:'update_timetable',mode:'merge',windows:[{label:'晚课',kind:'busy',weekdays:[0],start:'19:00',end:'20:00'}]};
const combined=previewAssistantActions(state,{reply:'课表与任务调整',actions:[timetable,{type:'replan',ids:[1],startDate:'2026-10-25',endDate:'2026-10-26'}]},now);
assert.equal(combined.timetable.after.windows.length,2);assert(combined.changes.length===1);
assert.equal(previewAssistantActions({...state,settings:{...state.settings,studyTimetable:combined.timetable.after}},{reply:'重复导入',actions:[timetable]},now).timetable,null,'duplicate timetable imports need no write');
const applied={...state,...updates},undo=undoAssistantActions(applied,proposal);
assert.equal(undo.updates.tasks.find(t=>t.id===1).due,'2026-10-15');
const withProgress={...applied,tasks:applied.tasks.map(t=>t.id===1?{...t,actual:10}:t)};
assert.equal(undoAssistantActions(withProgress,proposal).restored,0,'undo must preserve subsequent learning');
const changedBusy=clone(state);changedBusy.settings.studyTimetable.windows.push({id:'extra',label:'占用',kind:'busy',weekdays:[0],start:'14:00',end:'15:00'});
assert.throws(()=>applyAssistantActions(changedBusy,proposal,now),/变化/);
assert.throws(()=>previewAssistantActions(state,{reply:'不可跨太久',actions:[{type:'replan',ids:[1],startDate:'2026-10-25',endDate:'2026-11-30'}]},now),/14/);
const noTimetable=initialState({tasks:[],settings:{dailyBudget:120}},'2026-10-24');
const firstCourse=previewAssistantActions(noTimetable,{reply:'首次导入',actions:[timetable]},now);
const firstApplied={...noTimetable,...applyAssistantActions(noTimetable,firstCourse,now)};
assert.doesNotThrow(()=>validateGrowthSnapshot({...firstApplied,...undoAssistantActions(firstApplied,firstCourse).updates}),'undo first timetable import must remain a valid snapshot');
const occupied={...applied,tasks:[...applied.tasks,{id:8,title:'后来添加',due:state.tasks[0].due,minutes:30,start:'09:00',end:'09:30'}]};
assert.equal(undoAssistantActions(occupied,proposal).restored,0,'undo never restores into a later task slot');
const swapped=initialState({tasks:[{id:11,title:'任务甲',due:'2026-10-25',minutes:30,start:'08:00',end:'08:30'},{id:12,title:'任务乙',due:'2026-10-26',minutes:30,start:'08:00',end:'08:30'}]});
const swapProposal={changes:[{id:11,before:swapped.tasks[0],after:{...swapped.tasks[0],due:'2026-10-26'}},{id:12,before:swapped.tasks[1],after:{...swapped.tasks[1],due:'2026-10-25'}}],timetable:null};
assert.equal(undoAssistantActions({...swapped,tasks:swapProposal.changes.map(c=>c.after)},swapProposal).restored,2,'undo can restore a batch of swapped task slots atomically');
console.log('PASS assistant actions: scoped learning context and bounded follow-ups, credential exclusion, exact-date task moves, timetable merge, capacity/deadline guards, immutable previews, stale rejection and safe undo');

const verbose=longHistory.map(m=>({...m,content:m.content+'甲'.repeat(1490)}));
const recent=JSON.parse(buildAssistantQuestion(state,'继续',{history:verbose},now)).history;
assert.match(recent.at(-1).content,/第35轮/,'large earlier replies cannot crowd out the latest corrections');

const chained=JSON.parse(buildAssistantQuestion(historyRangeState,'就按这个处理，先给我看看。',{history:[
 {role:'user',content:'10月20号到24号的任务都没做完'},
 {role:'assistant',content:'怎么调整？'},
 {role:'user',content:'按原日期顺序找最近有空的时间，别挤在一天'}
]},now));
assert.equal(chained.learning.scope.taskRange.matched,4);
assert.equal(chained.learning.capacity[0].date,'2026-10-24');
assert.equal(chained.learning.capacity.at(-1).date,'2026-11-06');

const picked=JSON.parse(buildAssistantQuestion(state,'就先这两个，最近的空档，给我看看。',{history:[
 {role:'user',content:'10月20到24号的任务都没做完'},
 {role:'assistant',content:'哪些科目？'},
 {role:'user',content:'数学和408先安排，英语和政治先留着不动。'}
]},now));
assert.match(picked.history.at(-1)?.content||'',/数学和408/);

assert.equal(chained.learning.scope.nearestMove,true);
assert(!JSON.parse(buildAssistantQuestion(state,'把昨天没做完的任务改到明天有空的时候',{},now)).learning.scope.nearestMove);

const backlog=JSON.parse(buildAssistantQuestion(state,'把没完成的逾期任务顺延到最近空档，给我预览。',{},now));
assert.equal(backlog.learning.scope.nearestMove,true);

const readScope=(text,history=[])=>JSON.parse(buildAssistantQuestion(historyRangeState,text,{history},now)).learning;
const original={start:'2026-10-20',end:'2026-10-24',matched:4,total:5};
for(const content of ['10.20到24号的任务','2026-10-20 至 2026-10-24 没做完','10月20日到24日的任务']){
 const history=[{role:'user',content}];
 assert.deepEqual(readScope('就先这两个，找最近空档',history).scope.taskRange,original);
 assert.match(buildAssistantContextSummary(historyRangeState,'就先这两个，找最近空档',{history},now),/命中 4 项任务/);
 assert.deepEqual(readScope('改到明天下午',history).scope.taskRange,original);
 assert.equal(readScope('改到明天下午',history).capacity[0].date,'2026-10-25');
 assert.equal(readScope('把今天的任务挪到明天',history).scope.taskRange.matched,1);
}
assert.equal(readScope('把今天的任务放到明天').scope.taskRange.end,'2026-10-24');
assert.equal(readScope('把今天的任务放到明天').capacity.length,1);
assert.equal(readScope('把昨天的任务放到今天').scope.taskRange.matched,0);
assert.equal(readScope('12月30号到1月2号的任务').scope.taskRange.end,'2027-01-02');
assert.equal(readScope('把10.20到24号的任务改到10.25').scope.taskRange.matched,4);
assert.equal(readScope('把10.20到24号的任务改到10.20').scope.taskRange.matched,4);
assert.equal(readScope('当前有一份待确认草稿。原需求：10月20号到24号的任务\n本轮消息：今天有几项任务').scope.taskRange.matched,1);
assert.equal(readScope('昨天到明天的任务').scope.taskRange.end,'2026-10-25');
assert.equal(readScope('把今天的任务移到下周一').capacity[0].date,'2026-10-26');
