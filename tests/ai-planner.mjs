import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {planningPrompt,planningRules,parseAIPlan,scheduleAIPlan,undoAIPlan} from '../src/lib/ai-planner.mjs';
import {createAIService as mobileService} from '../src/mobile/ai-service.mjs';
const {createAIService:desktopService}=createRequire(import.meta.url)('../electron/ai-service.cjs');
const now=new Date('2026-10-19T10:00:00'),date='2026-10-19';
const input={goal:'两周内复习树和图',progress:'已学二叉树',startDate:date,endDate:'2026-10-25',budget:120,weekdays:[1,2,3,4,5],windows:[{start:'08:00',end:'12:00'},{start:'19:00',end:'22:00'}]};
const old={id:1,title:'私人任务',description:'不上传的笔记',subject:'408',minutes:60,actual:0,done:false,priority:'高',due:date,start:'19:00',end:'20:00'};
const state={tasks:[old],subjects:['408','数学'],sessions:[],focusDraft:null};
const task=(title,extra={})=>({title,subject:'408',description:'完成练习并记录易错点',minutes:25,dayOffset:0,...extra});
const answer=JSON.stringify({summary:'本阶段复习树，图论留待下一阶段',tasks:[task('树的遍历'),task('树的练习')]});
const result=scheduleAIPlan(answer,input,state,now);
assert.equal(result.created.length,2);assert.equal(state.tasks.length,1,'planning is immutable');
assert.equal(result.created[0].start,'10:05','never place tasks in the past');
assert.equal(result.created[1].start,'10:40','ten minute breaks');
assert(result.created.every(t=>t.id>1&&!t.done&&!t.actual));
const prompt=planningPrompt(input,state,now);
assert(!prompt.question.includes('私人任务'));assert(!prompt.question.includes('不上传的笔记'));
assert(planningPrompt({...input,includeTitles:true},state,now).question.includes('私人任务'));
assert(!planningPrompt({...input,includeTitles:true},state,now).question.includes('不上传的笔记'));
assert.throws(()=>scheduleAIPlan(answer,input,{...state,tasks:[...state.tasks,...result.created]},now),/相同/,'repeat batches do not duplicate');
const fixed=scheduleAIPlan(answer,{...input,windows:[{start:'19:00',end:'22:00'}]},state,now);
assert.equal(fixed.created[0].start,'20:10','existing events retain a break');
const unconstrained=scheduleAIPlan(answer,{...input,budget:60},state,now);
assert(unconstrained.created.every(t=>t.due===date),'legacy daily budget does not defer work when timetable has space');
const weekend=JSON.stringify({summary:'休息日之后继续学习',tasks:[task('周末复习',{dayOffset:5})]});
assert.throws(()=>scheduleAIPlan(weekend,input,state,now),/空档/,'cannot overflow deadline across excluded days');
assert.throws(()=>scheduleAIPlan(answer,{...input,startDate:'2026-10-18'},state,now),/早于今天/);
assert.throws(()=>planningRules({...input,endDate:'2026-11-03'},now),/1–14/);
assert.throws(()=>planningRules({...input,startDate:'2026-02-30'},now),/有效/);
assert.throws(()=>planningRules({...input,windows:[{start:'19:00',end:'20:00'},{start:'19:30',end:'21:00'}]},now),/重叠/);
assert.throws(()=>planningRules({...input,weekdays:[]},now),/学习日/);
assert.throws(()=>scheduleAIPlan(answer,{...input,endDate:date,windows:[{start:'10:00',end:'10:30'}],budget:60},state,now),/未添加任何/,'no partial insert on real timetable capacity failure');
const conflicting={...old,id:2,start:'10:00',end:'12:00',minutes:120};
assert.throws(()=>scheduleAIPlan(answer,{...input,endDate:date,windows:[{start:'10:00',end:'12:00'}],budget:600},{...state,tasks:[conflicting]},now),/空档/,'concurrent event checked with latest state');
for(const tasks of [[task('错误科目',{subject:'物理'})],[task('坏时长',{minutes:NaN})],[task('截止外',{dayOffset:7})],[task('提前',{dayOffset:1}),task('倒序')],[task('重复'),task('重复')],Array.from({length:31},(_,i)=>task(String(i)))]){
  if(tasks.length<=30)assert.throws(()=>parseAIPlan(JSON.stringify({summary:'说明',tasks}),state.subjects,7));
}
assert.equal(parseAIPlan(JSON.stringify({summary:'14天安排',tasks:Array.from({length:42},(_,i)=>task(`任务${i}`,{dayOffset:Math.floor(i/3)}))}),state.subjects,14).tasks.length,42,'plans can include three tasks a day over two weeks');
for(const malformed of ['普通文字','{"summary":"未完成"','null','[]',JSON.stringify({summary:'说明',tasks:[]})])assert.throws(()=>parseAIPlan(malformed,state.subjects,7));
assert.equal(parseAIPlan('```json\n'+answer+'\n```',state.subjects,7).tasks.length,2);
const extra=task('越权',{id:999,done:true,actual:999,start:'00:00',end:'23:59',priority:'高',due:'2099-01-01'});
const cleaned=scheduleAIPlan(JSON.stringify({summary:'说明',tasks:[extra]}),input,state,now).created[0];
assert.notEqual(cleaned.id,999);assert.equal(cleaned.done,false);assert.equal(cleaned.actual,0);assert.equal(cleaned.priority,'中');assert.equal(cleaned.due,date);
const full={...state,tasks:[old,...result.created]};
assert.deepEqual(undoAIPlan(full,result.created).tasks,[old]);
const {openStudyDatabase}=createRequire(import.meta.url)('../electron/database.cjs');
const database=openStudyDatabase(':memory:');
try{
 database.saveState({...full,notes:[],checkins:[]});
 const loaded=database.loadState();
 assert.equal(loaded.tasks.filter(t=>t.title.startsWith('树的')).length,2,'real SQLite retains generated dates/times/details');
 assert.equal(undoAIPlan(loaded,result.created).removed,2,'SQLite key ordering must not prevent batch undo');
}finally{database.close();}
for(const changed of [{done:true},{actual:1},{title:'用户修改'}]){
 const s={...full,tasks:full.tasks.map(t=>t.id===result.created[0].id?{...t,...changed}:t)};
 assert.equal(undoAIPlan(s,result.created).kept,1);
}
assert.equal(undoAIPlan({...full,sessions:[{taskId:result.created[0].id}]},result.created).kept,1);
assert.equal(undoAIPlan({...full,focusDraft:{taskId:result.created[0].id,status:'running'}},result.created).kept,1);
// Both native adapters must send the same structured planning request and handle truncation.
for(const createService of [desktopService,mobileService]){
 let seen,calls=0,truncated=false;
 const service=createService({fetchImpl:async(url,init)=>{
  calls++;seen=JSON.parse(init.body);
  return {ok:true,json:async()=>url.includes('/responses')?{output:[{content:[{type:'output_text',text:answer}]}],status:truncated?'incomplete':'completed'}:{choices:[{message:{content:answer},finish_reason:truncated?'length':'stop'}]}};
 }});
 for(const provider of ['deepseek','openai','qwen','custom']){
  service.configure({provider,apiKey:'sk-fixture-planning-key',...(provider==='custom'?{endpoint:'https://example.org/chat/completions'}:{})});
  assert.equal((await service.ask({provider,purpose:'plan',question:prompt.question,includeContext:true,context:'不应追加的聊天上下文'})).answer,answer);
  const messages=seen.input||seen.messages;
  assert(messages[0].content.includes('dayOffset'));assert.equal(messages[1].content,prompt.question);
  assert.equal(seen.max_tokens||seen.max_output_tokens,6000);
  if(provider==='openai')assert.equal(seen.store,false);
  truncated=true;assert.equal((await service.ask({provider,purpose:'plan',question:prompt.question})).ok,false);truncated=false;
 }
 const before=calls;
 assert.equal((await service.ask({purpose:'plan',question:'invalid json'})).ok,false);
 assert.equal(calls,before);
}
console.log('PASS AI planning: schema, provider parity, consent, date/capacity/conflict checks, atomic batches and safe undo');
