import assert from 'node:assert/strict';
import {agentPlanInput} from '../src/lib/agent-core.mjs';
import {parseAssistantAnswer,applyAssistantActions,undoAssistantActions} from '../src/lib/assistant-actions.mjs';
import {initialState} from '../src/lib/initial-state.mjs';
import {buildAssistantContext} from '../src/lib/assistant-context.mjs';
import {planningPrompt,scheduleAIPlan} from '../src/lib/ai-planner.mjs';
import {localAgentAction,reviseLocalMove} from '../src/lib/agent-local-actions.mjs';
import {previewAssistantActions,previewAssistantActionsInNearestSlots,requestsNearestSlotSearch,completeExplicitTaskSelection} from '../src/lib/assistant-actions.mjs';
const now=new Date('2026-11-03T12:00:00'),state=initialState({},'2026-11-03');
const action={type:'create_plan',goal:'考研数学极限基础练习',startDate:'2026-11-04',endDate:'2026-11-10'};
assert.equal(parseAssistantAnswer(JSON.stringify({reply:'待确认',actions:[action]})).actions[0].type,'create_plan');
const input=agentPlanInput(action,state,now);assert.equal(input.startDate,action.startDate);assert.equal(input.endDate,action.endDate);
assert.equal(input.includeTitles,false);
assert.equal(JSON.parse(planningPrompt(input,state,now).question).existingTasks,undefined);
const creation=buildAssistantContext(state,'给我新增一个2026-11-04的英语单词任务，30分钟',{includeContext:true},now);
assert.equal(creation.scope.kind,'all');assert.equal(creation.scope.complete,true);assert(!creation.scope.clarification);assert.equal(creation.tasks.length,0);
assert.deepEqual(creation.capacity.map(day=>day.date),['2026-11-04']);
const genericState=initialState({examDate:'2026-12-20',tasks:[{id:81,title:'整理周报',category:'work',subject:'',due:'2026-11-04',minutes:30}],settings:{examToolsEnabled:false}},'2026-11-03');
const genericContext=buildAssistantContext(genericState,'安排工作待办',{includeContext:true},now);
assert.equal(genericContext.tasks[0].category,'work');
assert.equal(genericContext.preparation,null,'exam preparation is omitted until the optional tools are enabled');
assert.equal(genericContext.examDate,'','a disabled exam date is not an implicit task deadline');
const examContext=buildAssistantContext({...genericState,settings:{examToolsEnabled:true}},'考研准备',{includeContext:true},now);
assert(examContext.preparation);assert.equal(examContext.examDate,'2026-12-20');
assert.throws(()=>agentPlanInput({...action,startDate:'2026-11-01'},state,now));
assert.throws(()=>agentPlanInput({...action,endDate:'2026-12-20'},state,now));
assert.throws(()=>agentPlanInput({...action,goal:''},state,now));
assert.equal(initialState({page:'today'}).page,'today');
const rangeState=initialState({tasks:[
 {id:21,title:'原计划第一项',subject:'数学',due:'2026-11-11',minutes:60,priority:'中'},
 {id:22,title:'原计划第二项',subject:'数学',due:'2026-11-12',minutes:90,priority:'中'},
 {id:23,title:'原计划第三项',subject:'英语',due:'2026-11-14',minutes:30,priority:'中'},
 {id:24,title:'当天固定安排',subject:'英语',due:'2026-11-15',minutes:30,priority:'中',start:'08:00',end:'09:00'},
],settings:{studyTimetable:{windows:[
 {id:'study',label:'学习时段',kind:'study',weekdays:[0,1,2,3,4,5,6],start:'08:00',end:'12:00'},
 {id:'study-pm',label:'下午时段',kind:'study',weekdays:[0,1,2,3,4,5,6],start:'14:00',end:'18:00'},
 {id:'class',label:'周一课程',kind:'busy',weekdays:[1],start:'09:30',end:'11:00'},
]}}},'2026-11-03');
const autoMove=localAgentAction(rangeState,'把11.11号到11.14号的任务放到空闲的时候',{now});
assert.equal(autoMove.kind,'move','a natural-language free-time request is handled locally');
assert.deepEqual(autoMove.move.dateMap.map(item=>[item.id,item.date]),[[21,'2026-11-15'],[22,'2026-11-16'],[23,'2026-11-17']]);
const autoPreview=previewAssistantActions(rangeState,{reply:'最近空档预览',actions:[{type:'move_tasks',ids:autoMove.move.ids,dateMap:autoMove.move.dateMap}]},now);
assert.deepEqual(autoPreview.changes.map(change=>[change.id,change.after.due,change.after.start,change.after.end]),[[21,'2026-11-15','09:10','10:10'],[22,'2026-11-16','14:00','15:30'],[23,'2026-11-17','08:00','08:30']]);
const lateNow=new Date('2026-11-14T23:00:00');
assert.equal(requestsNearestSlotSearch('找最近有空的时间'),true);
assert.equal(requestsNearestSlotSearch('顺延到11月20日'),false,'a specified target date must remain exact even when the user says 顺延');
const flexiblePreview=previewAssistantActionsInNearestSlots(rangeState,{reply:'最近空档预览',actions:[{type:'move_tasks',ids:[21,22,23],dateMap:[{id:21,date:'2026-11-14'},{id:22,date:'2026-11-15'},{id:23,date:'2026-11-15'}]}]},lateNow,{allowSearch:true});
assert.deepEqual(flexiblePreview.changes.map(change=>[change.id,change.after.due]),[[21,'2026-11-15'],[22,'2026-11-16'],[23,'2026-11-17']]);
assert.equal(flexiblePreview.autoShifted,true);
assert.match(flexiblePreview.reply,/2026-11-15/,'the assistant summary must describe the date selected by local availability');
assert.doesNotMatch(flexiblePreview.reply,/2026-11-14/,'the assistant summary must not retain the model suggested date when local preview moved it');
const sameDayState={...rangeState,tasks:rangeState.tasks.map(task=>task.id===22?{...task,due:'2026-11-11'}:task)};
const splitGroupPreview=previewAssistantActionsInNearestSlots(sameDayState,{reply:'按最近空档安排',actions:[{type:'move_tasks',ids:[21,22,23],dateMap:[{id:21,date:'2026-11-15'},{id:22,date:'2026-11-16'},{id:23,date:'2026-11-16'}]}]},now,{allowSearch:true});
assert.deepEqual(splitGroupPreview.changes.map(change=>[change.id,change.after.due]),[[21,'2026-11-15'],[22,'2026-11-15'],[23,'2026-11-16']],'same-source-day tasks stay together and later source dates advance');
{
 const day='2026-11-15',base={id:1,title:'先复习',due:'2026-11-10',minutes:60,done:false};
 const batch={tasks:[base,{...base,id:2,title:'再练习',due:day,start:'08:00',end:'09:00',dependsOn:[1]}],sessions:[],settings:{}};
 const search=(s,ids=[1,2],opts={})=>previewAssistantActionsInNearestSlots(s,{reply:'最近空档',actions:[{type:'move_tasks',ids,date:day,...opts}]},lateNow,{allowSearch:true});
 const swap=search(batch,[2,1],{timeWindow:{start:'08:00',end:'09:00'}});
 assert.deepEqual(swap.changes.map(c=>c.after.due),[day,'2026-11-16'],'release later source slots before trying earlier days');
 const moved=applyAssistantActions(batch,swap,lateNow);
 assert.deepEqual(undoAssistantActions({...batch,...moved},swap).updates.tasks,batch.tasks);
 const events=[{date:day,time:'08:25'},{date:day,time:'09:10',done:true}];
 const planned={...batch,tasks:[base],events};
 const capacity=buildAssistantContext(planned,'看看明天空档',{},lateNow).capacity.find(d=>d.date===day);
 assert(!capacity.freeWindows.some(([a,b])=>a<='08:25'&&'08:25'<b),'read tool avoids events just like the preview');
 const placed=search(planned,[1]);
 assert.equal(placed.changes[0].after.start,'08:30','avoid unfinished events without losing the whole morning');
 const same={...batch,tasks:[{...base,id:2},{...base,id:1,dependsOn:[2]}]};
 const later={...batch,tasks:[{...base,id:2,due:day,start:'09:30',end:'10:30'},{...base,dependsOn:[2]}]};
 const dependent=search(later,[1]).changes[0].after;
 assert.deepEqual([dependent.due,dependent.start],[day,'10:40']);
 const ordered=search(same);
 assert.deepEqual(ordered.changes.map(c=>[c.id,c.after.start]),[[2,'08:00'],[1,'09:10']]);
 assert.throws(()=>search({...batch,tasks:[{...base,locked:true}]},[1]),/锁定|学习记录/);
 assert.throws(()=>search({...batch,tasks:[{...base,deadline:'2026-11-14'}]},[1]),/截止/);
 assert.equal(batch.tasks[1].due,day);
}
const selectedState=initialState({tasks:[
 {id:31,title:'数学基础',subject:'数学',due:'2026-11-11',minutes:60},
 {id:32,title:'英语阅读',subject:'英语',due:'2026-11-11',minutes:45},
 {id:33,title:'408复习',subject:'408',due:'2026-11-12',minutes:60},
 {id:34,title:'政治复习',subject:'政治',due:'2026-11-13',minutes:30},
 {id:35,title:'数学错题回顾',subject:'数学',due:'2026-11-14',minutes:45},
 {id:36,title:'英语已完成',subject:'英语',due:'2026-11-12',minutes:20,done:true},
 {id:37,title:'范围外数学',subject:'数学',due:'2026-11-15',minutes:30},
]},'2026-11-03');
const selectedLearning={scope:{taskRange:{start:'2026-11-11',end:'2026-11-14'}},tasks:selectedState.tasks.filter(task=>task.id!==37).map(task=>({...task,canMove:!task.done}))};
const selectedHistory=[{role:'user',content:'11月11号到14号的任务都没完成'},{role:'user',content:'数学和408先安排，英语和政治先留着不动'}];
const repairedSelection=completeExplicitTaskSelection(selectedState,{reply:'已安排',actions:[{type:'move_tasks',ids:[31,33],dateMap:[{id:31,date:'2026-11-15'},{id:33,date:'2026-11-16'}]}]},'就先这两个，最近的空档',selectedHistory,selectedLearning,now);
assert.deepEqual(repairedSelection.actions[0].ids,[31,33,35],'explicit subject selection restores a same-subject task omitted by the model');
assert(!repairedSelection.actions[0].ids.some(id=>[32,34,36,37].includes(id)),'excluded, completed and out-of-range tasks remain untouched');
assert.match(repairedSelection.reply,/数学2项、4081项/,'the corrected summary reports local counts instead of retaining contradictory model counts');
assert.throws(()=>previewAssistantActionsInNearestSlots(rangeState,{reply:'指定日期',actions:[{type:'move_tasks',ids:[21],date:'2026-11-14'}]},lateNow,{allowSearch:false}),/无法放入/,'explicit date requests are not silently shifted');
const exactDatePreview=previewAssistantActionsInNearestSlots(rangeState,{reply:'截止日为2026-11-11，本次调整到2026-11-15。',actions:[{type:'move_tasks',ids:[21],date:'2026-11-15'}]},now,{allowSearch:false});
assert.match(exactDatePreview.reply,/2026-11-15/,'exact-date move summary reflects the locally validated target');
assert.doesNotMatch(exactDatePreview.reply,/截止日为2026-11-11/,'exact-date move summary does not repeat a model claim that confuses due date and deadline');
const changedItem=reviseLocalMove('把第二项改到11月17日',autoMove.move,'2026-11-03');
assert.deepEqual(changedItem.dateMap.map(item=>[item.id,item.date]),[[21,'2026-11-15'],[22,'2026-11-17'],[23,'2026-11-17']]);
const afternoonEdit=reviseLocalMove('把第二项改到下午',{...autoMove.move,candidateIds:autoMove.move.ids},'2026-11-03');
assert.deepEqual(afternoonEdit.ids,[22],'ordinal follow-up selects the intended item from a multi-task preview');
assert.equal(afternoonEdit.period,'afternoon');
const afternoonPreview=previewAssistantActions(rangeState,{reply:'已更新预览',actions:[{type:'move_tasks',ids:afternoonEdit.ids,dateMap:afternoonEdit.dateMap.filter(item=>afternoonEdit.ids.includes(item.id)),timeWindow:{start:'12:00',end:'18:00'}}]},now);
assert.equal(afternoonPreview.changes[0].after.start,'14:00','a local follow-up can move only the selected item into the requested period');
const timetable={windows:[
 {id:'study',label:'可用时间',kind:'study',weekdays:[1,3,5],start:'08:00',end:'12:00'},
 {id:'class',label:'周一固定课',kind:'busy',weekdays:[1],start:'08:00',end:'10:00'},
]};
const existing={id:1,title:'已排任务',subject:'数学',due:'2026-11-09',minutes:30,priority:'中',start:'11:30',end:'12:00'};
const individual=initialState({tasks:[existing],subjects:['数学','英语'],settings:{studyTimetable:timetable}},'2026-11-03');
const constrained=agentPlanInput(action,individual,now,'下周复习数学和英语，周三休息，每天最多 90 分钟，周五最多半小时');
assert.deepEqual([constrained.startDate,constrained.endDate],['2026-11-09','2026-11-15']);
assert.equal(constrained.budget,1440,'no saved daily cap is applied');
assert.deepEqual(constrained.restDates,['2026-11-11']);
assert.deepEqual(constrained.dailyLimits,{'2026-11-09':90,'2026-11-10':90,'2026-11-11':90,'2026-11-12':90,'2026-11-13':30,'2026-11-14':90,'2026-11-15':90});
const capacity=planningPrompt(constrained,individual,now).capacity;
assert.equal(capacity[0].remainingMinutes,60);
assert.equal(capacity[2].remainingMinutes,0);
assert.equal(capacity[4].remainingMinutes,30);
const make=(title,minutes,dayOffset,subject='数学')=>({title,minutes,dayOffset,subject,description:'完成一组练习'});
const answer=JSON.stringify({summary:'试排',tasks:[make('数学练习',60,0),make('排不下的英语练习',45,2,'英语'),make('英语小练习',25,4,'英语')]});
const plan=scheduleAIPlan(answer,constrained,individual,now);
assert.deepEqual(plan.created.map(t=>[t.title,t.due,t.start]),[['数学练习','2026-11-09','10:10'],['英语小练习','2026-11-13','08:00']]);
assert.deepEqual(plan.unscheduled.map(t=>t.title),['排不下的英语练习']);
assert.equal(individual.tasks.length,1,'预览不写入');
assert.throws(()=>scheduleAIPlan(JSON.stringify({summary:'无法排入',tasks:[make('大任务',90,4)]}),constrained,individual,now),/无法容纳/);
console.log('PASS agent tool: explicit plan intent, preserved dates, local capacity validation and today workspace');

const {applyAssistantActions:applyNearest}=await import('../src/lib/assistant-actions.mjs');
assert.equal(applyNearest(rangeState,flexiblePreview,lateNow).tasks.find(t=>t.id===21).due,'2026-11-15','nearest-slot previews can be confirmed after a real shift');

const {previewAgentSchedule}=await import('../src/lib/assistant-actions.mjs');
const selection={startDate:'2026-11-11',endDate:'2026-11-14',subjects:['数学','408']};
const moving=selector=>({reply:'',actions:[{type:'move_tasks',selector,nearestSlot:true,date:'2026-11-14'}]});
const scope={...selectedLearning,scope:{...selectedLearning.scope,recordsComplete:true}};
const bySubject=previewAgentSchedule(selectedState,moving(selection),scope,lateNow);
assert.deepEqual(bySubject.changes.map(c=>c.id),[31,33,35]);
assert.deepEqual(bySubject.changes.map(c=>c.after.due),['2026-11-15','2026-11-16','2026-11-17']);
assert.throws(()=>previewAgentSchedule(selectedState,moving({}),scope,lateNow),/范围/);
assert.throws(()=>previewAgentSchedule(selectedState,moving({...selection,subjects:[]}),scope,lateNow),/科目/);
assert.throws(()=>previewAgentSchedule(selectedState,moving({...selection,subject:'数学'}),scope,lateNow),/范围/);

const closestScope={...scope,scope:{...scope.scope,nearestMove:true}};
const collapsed=previewAgentSchedule(selectedState,{reply:'预览',actions:[{type:'move_tasks',ids:[31,33,35],dateMap:[31,33,35].map(id=>({id,date:'2026-11-15'}))}]},closestScope,lateNow);
assert.deepEqual(collapsed.changes.map(c=>c.after.due),['2026-11-15','2026-11-16','2026-11-17']);

assert.throws(()=>previewAgentSchedule(selectedState,moving({...selection,timingState:'overdue'}),scope,lateNow),/逾期/);
