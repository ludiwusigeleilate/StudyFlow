import assert from 'node:assert/strict';
import {runReadTool,READ_TOOLS,TOOL_REGISTRY,agentToolForAction} from '../src/lib/agent-tools.mjs';
const context={tasks:[{id:1,subject:'数学',due:'2026-11-05'},{id:2,subject:'英语',due:'2026-11-06'}],capacity:[{date:'2026-11-05',remaining:30}],scope:{counts:{tasks:2},clarification:''},learningProfile:{target:'目标学校'}};
assert.equal(READ_TOOLS.length,8);
assert.equal(TOOL_REGISTRY.find(tool=>tool.name==='organize_notes')?.kind,'skill');
assert.equal(TOOL_REGISTRY.find(tool=>tool.name==='create_task_series')?.kind,'write');
assert.equal(TOOL_REGISTRY.find(tool=>tool.name==='create_task_series')?.status,'workflow');
for(const tool of TOOL_REGISTRY)assert(tool.modelRoute,`${tool.name} has a model action route`);
for(const [action,expected] of [
 [{type:'query',tool:'list_tasks'},'list_tasks'],
 [{type:'query',tool:'generate_schedule'},'generate_schedule'],
 [{type:'tool',tool:'create_task_series'},'create_task_series'],
 [{type:'tool',tool:'organize_notes'},'organize_notes'],
 [{type:'create_plan'},'decompose_goal'],
 [{type:'edit_times'},'apply_schedule_changes'],
 [{type:'move_tasks'},'apply_schedule_changes'],
 [{type:'update_timetable'},'apply_schedule_changes'],
 [{type:'save_user_preference'},'save_user_preference'],
 [{type:'tool',tool:'not_registered'},null],
])assert.equal(agentToolForAction(action),expected,`${JSON.stringify(action)} routes to ${expected}`);
assert.equal(runReadTool('list_tasks',{subject:'数学'},context).data.items.length,1);
assert.equal(runReadTool('get_user_profile',{},null).ok,false);
assert.equal(runReadTool('delete_task',{},context).ok,false);
assert.equal(runReadTool('list_tasks',{unexpected:1},context).ok,false);
assert.equal(runReadTool('get_user_profile',{},context).data.target,'目标学校');
assert.equal(context.tasks.length,2);
console.log('PASS agent registry: eight read tools, schema checks, consent scope and no mutations');

const {createRequire}=await import('node:module');
for(const create of [createRequire(import.meta.url)('../electron/ai-service.cjs').createAIService,(await import('../src/mobile/ai-service.mjs')).createAIService]){
 let body;const service=create({fetchImpl:async(_url,options)=>{body=JSON.parse(options.body);return {ok:true,json:async()=>({choices:[{message:{content:'{"reply":"已核验","actions":[]}'}}]})};}});
 service.configure({provider:'deepseek',apiKey:'fixture-registry-key'});
 const request={request:'检查今天安排',today:'2026-11-05',learning:context,history:[],toolResults:[{tool:'list_tasks',ok:true,data:{items:context.tasks}}]};
 assert((await service.ask({provider:'deepseek',purpose:'assistant',question:JSON.stringify(request)})).ok);
 assert(body.messages[0].content.includes('get_user_profile'),'real assistant system prompt exposes registry');
 assert(body.messages[0].content.includes('create_task_series'),'real assistant system prompt exposes the repeating-task tool');
 assert(body.messages[0].content.includes('category=learning、work 或 life'),'real assistant prompt teaches task category routing');
 assert(body.messages[0].content.includes('工作和生活事项允许 subject 为空'),'real assistant prompt allows work and life tasks without a subject');
}
console.log('PASS registry protocol: both provider adapters accept tool results and advertise read tools');

const {buildAssistantQuestion}=await import('../src/lib/assistant-actions.mjs');
const now=new Date('2026-11-14T21:00:00');
const range={startDate:'2026-11-11',endDate:'2026-11-13'};
const state={subjects:['数学','专业课'],settings:{examToolsEnabled:true},examDate:'2026-12-19',tasks:[],sessions:[],events:[],notes:[]};
for(const [id,date] of ['2026-11-10','2026-11-11','2026-11-12','2026-11-13','2026-11-14'].entries()){
 const subject=id===2?'数学':'专业课';
 state.tasks.push({id:id+1,title:'第一轮',subject,minutes:60,due:date,priority:'高'});
 state.sessions.push({id:id+1,subject,minutes:10,date,taskId:id+1});
 state.events.push({id:id+1,title:'答疑',date,time:'09:00'});
}
const learning=JSON.parse(buildAssistantQuestion(state,'看看11月11号到13号的任务',{},now)).learning;
assert.equal(learning.scope.taskRange?.matched,3);
const {runAgentTool}=await import('../src/lib/agent-tools.mjs');
const query=(name,args=range)=>runAgentTool(name,args,learning,{now}).data;
assert.equal(query('get_study_history').items.length,3);
assert.equal(query('get_fixed_events').events.length,3);
assert.equal(query('get_availability').days.length,3);
assert.equal(query('calculate_free_slots').days.length,3);
assert.equal(query('estimate_task_duration').items.length,3);
assert.equal(query('get_learning_metrics',{...range,subject:'专业课'}).recentStudy.actual,20);
assert.equal(query('generate_review',{...range,subject:'专业课'}).planned,120);
assert.equal(query('generate_review',{...range,subject:'专业课'}).actual,20);
assert.equal(query('generate_review',{date:'2026-11-11'}).actual,10);
assert.equal(query('get_exam_goal',{}).examDate,'2026-12-19');
assert.equal(query('list_tasks',{timingState:'overdue'}).matchedCount,4);
assert.equal(query('list_tasks',{timingState:'today'}).matchedCount,1);
assert.equal(query('list_tasks',{timingState:'upcoming'}).matchedCount,0);

const wednesday={kind:'busy',weekdays:[3],start:'10:00',end:'11:00'};
const monday={...wednesday,weekdays:[1]};
const even={...wednesday,termStart:'2026-11-09',termEnd:'2026-12-31',weekPattern:'even'};
const windows=[wednesday,monday,even];
const lookup=args=>runAgentTool('get_fixed_events',args,{...learning,settings:{studyTimetable:{windows}}},{now}).data.windows;
assert.deepEqual(lookup(range),[wednesday]);
assert.deepEqual(lookup({startDate:'2026-11-18',endDate:'2026-11-18'}),[wednesday,even]);
const block=date=>({date,start:'08:00',end:'08:30'});
const split=[{id:1,minutes:60,scheduleBlocks:[block('2026-11-11'),block('2026-11-14')]},{id:2,minutes:30,scheduleBlocks:[block('2026-11-14')]}];
const splitContext=JSON.parse(buildAssistantQuestion({...state,sessions:[{taskId:31,date:"2026-11-14",minutes:10}],tasks:[
  {...state.tasks[0],id:31,due:'2026-11-14',minutes:60,actual:10,scheduleBlocks:[block('2026-11-14'),block('2026-11-15')]},
  {...state.tasks[1],id:32,due:'2026-11-15',actual:0},
]},'今天还要学多久',{},now)).learning;
const splitToday=runAgentTool('list_tasks',{timingState:'today'},splitContext,{now}).data;
assert.equal(splitToday.matchedCount,1);
assert.equal(splitToday.items[0].totalRemainingMinutes,50);
assert.equal(runAgentTool('estimate_task_duration',{taskId:31},splitContext,{now}).data.items[0].manual,false,'computed remaining does not disable calibration');
assert.equal(splitToday.items[0].remainingTodayMinutes,20);
assert.equal(splitContext.scope.counts.todayTasks,1);
assert.equal(splitContext.scope.counts.upcomingTasks,1);
const progressState={...state,settings:{...state.settings,learningProfile:{courses:[{subject:'数学',books:[{title:'高等数学',chapterTasks:[
 {taskId:1,chapter:'极限'},{taskId:2,chapter:'积分'},{taskId:99,chapter:'已移除'},
]}]}]}},tasks:[{...state.tasks[0],subject:'数学',done:true},state.tasks[1]],
 focusDraft:{taskId:2,status:'running',mode:'stopwatch',segments:[[+now-180000,+now-120000]],activeStart:+now-30000}};
const progress=JSON.parse(buildAssistantQuestion(progressState,'我的高数进度怎么样？',{},now)).learning;
const book=runAgentTool('get_user_profile',{},progress,{now}).data.courses[0].books[0];
assert.deepEqual(book.completedChapters,['极限']);
assert.deepEqual(book.pendingChapters,['积分']);
assert.equal(progress.focus.elapsedSeconds,90);
assert.equal(progressState.settings.learningProfile.courses[0].books[0].completedChapters,undefined);
const overlaps=args=>runAgentTool('detect_schedule_conflicts',args,{...learning,tasks:split},{now}).data.items.filter(item=>item.otherTaskId);
assert.equal(overlaps(range).length,0);
assert.equal(overlaps({date:'2026-11-14'}).length,2);
