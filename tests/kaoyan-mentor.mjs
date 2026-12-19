import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {planningPrompt} from '../src/lib/ai-planner.mjs';
import {buildAssistantQuestion} from '../src/lib/assistant-actions.mjs';
const require=createRequire(import.meta.url);
const {buildExamPreparation}=await import('../src/lib/kaoyan-guide.mjs');
const now=new Date(2026,9,27,10),date='2026-10-27';
const state={tasks:[],notes:[{title:'PRIVATE_NOTE',content:'NEVER_UPLOAD'}],sessions:[],subjects:['英语二','数学二','自命题专业课'],examDate:'2026-12-20',profile:{nickname:'PRIVATE_NAME',examYear:2028},settings:{dailyBudget:120,examToolsEnabled:true}};
assert.equal(buildExamPreparation(state,now).stage,'真题与综合训练');
assert.equal(buildExamPreparation({...state,examDate:'2027-12-20'},now).stage,'基础与知识框架');
assert.equal(buildExamPreparation({...state,examDate:'2026-11-20'},now).stage,'考前巩固');
assert.equal(buildExamPreparation({...state,examDate:'2026-10-26'},now).stage,'考试日期待更新');
assert.equal(buildExamPreparation({...state,examDate:'2026-02-30'},now).stage,'阶段待确认');
assert.equal(buildExamPreparation({...state,examDate:''},now).examDate,null,'never derive the initial exam date from admission year');
const input={goal:'按考研阶段规划英语和数学复习',progress:'英语长难句薄弱，数学已学完函数',startDate:date,endDate:'2026-11-02',budget:120,weekdays:[0,1,2,3,4,5,6],windows:[{start:'19:00',end:'22:00'}]};
const plan=JSON.parse(planningPrompt(input,state,now).question);
assert.equal(plan.preparation.examDate,state.examDate);assert.deepEqual(plan.preparation.subjects,state.subjects);
assert.equal(plan.preparation.stage,'真题与综合训练');assert(!JSON.stringify(plan).includes('PRIVATE_'));assert(!JSON.stringify(plan).includes('NEVER_UPLOAD'));
const prep=JSON.parse(buildAssistantQuestion(state,'根据我的考研阶段，给我复习规划',{},now));
assert.equal(prep.learning.scope.kind,'all');assert.equal(prep.learning.scope.complete,true);assert.equal(prep.learning.preparation.stage,'真题与综合训练');
assert.equal(JSON.parse(buildAssistantQuestion(state,'根据我的考研阶段，给我复习规划',{includeContext:false},now)).learning,null);
assert.equal(JSON.parse(buildAssistantQuestion(state,'考研数学中导数的定义是什么',{},now)).learning.scope.complete,true,'knowledge questions receive the complete learning snapshot');
assert.equal(JSON.parse(buildAssistantQuestion(state,'我的考研任务从10.27移到10.29',{},now)).learning.scope.kind,'all','task moves keep full personalized context');
assert.equal(JSON.parse(buildAssistantQuestion(state,'按照课表安排考研计划',{},now)).learning.scope.kind,'all');
for(const request of ['考研考试时间是什么时候','考研报名怎么准备材料'])assert.equal(JSON.parse(buildAssistantQuestion(state,request,{},now)).learning.scope.complete,true,'public questions still receive the opted-in learning context');
for(const [label,create] of [['desktop',require('../electron/ai-service.cjs').createAIService],['mobile',(await import('../src/mobile/ai-service.mjs')).createAIService]]){
 let payload,calls=0;
 const ai=create({fetchImpl:async(url,init)=>{
  calls++;payload=JSON.parse(init.body);
  const content=calls===1?{summary:'先确认进度，再规划。',tasks:[]}:{reply:'先确认进度，再规划。',actions:[]};
  return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(content)},finish_reason:'stop'}]})};
 }});
 ai.configure({apiKey:'fixture-mentor-key-1234'});
 assert((await ai.ask({purpose:'plan',question:JSON.stringify(plan)})).ok);
 let system=payload.messages[0].content;
 for(const term of ['考研备考教练','阶段','当前进度','R1','R2','参考资料','不是实时联网','复盘','不强制','招生','验收'])assert(system.includes(term),label+': '+term);
 assert(!system.includes('保证上岸'));assert.equal(payload.max_tokens,6000);assert.equal(calls,1);
 await ai.ask({purpose:'assistant',question:JSON.stringify(prep)});assert(payload.messages[0].content.includes('R1'));assert(payload.messages[0].content.includes('预览'));
 await ai.ask({purpose:'assistant',question:buildAssistantQuestion(state,'考研数学中导数的定义是什么',{},now)});assert(!payload.messages[0].content.includes('R1'),'do not append the full planning guide to a knowledge question');
 await ai.ask({purpose:'assistant',question:buildAssistantQuestion(state,'把10.27的任务改到10.29',{},now)});assert(!payload.messages[0].content.includes('R1'),'simple date change does not upload a whole study guide');
 console.log('PASS '+label+': sourced kaoyan planning, stage/progress constraints and scoped guide context');
}
console.log('PASS preparation dates, custom subjects, expired dates, consent and private-data exclusion');

const weakNotes=[{type:'mistake',subject:'数学二',knowledgePoint:'泰勒公式',content:'PRIVATE_BODY',nextReview:date},{type:'mistake',subject:'英语二',knowledgePoint:'未到期',nextReview:'2026-11-30'}];
const withReview=planningPrompt(input,{...state,notes:weakNotes},now);
assert.deepEqual(JSON.parse(withReview.question).reviewTopics,[{subject:'数学二',topic:'泰勒公式',due:1}]);
assert(!withReview.question.includes('PRIVATE_BODY'));
