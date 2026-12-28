'use strict';
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const {createAIService}=require('../electron/ai-service.cjs');
const assistantRouting=require('../shared/assistant-routing.json');
const {TOOL_REGISTRY}=require('../src/lib/agent-tools.mjs');
const photo=require('./photo-fixture.json').data;
const request=(extra={})=>JSON.stringify({request:'把任务移到10月29日',today:'2026-10-24',learning:{tasks:[{id:7,title:'树的遍历',description:'完整学习记录'.repeat(800)}]},history:[{role:'user',content:'先看一下我的学习情况'},{role:'assistant',content:'可以。'}],...extra});
async function contracts(createService){
 let seen,calls=0,response={choices:[{message:{content:JSON.stringify({reply:'已生成调整预览，请确认。',actions:[]})},finish_reason:'stop'}]};
 const service=createService({fetchImpl:async(url,init)=>{calls++;seen={url,init,payload:JSON.parse(init.body)};return {ok:true,json:async()=>response};}});
 assert.equal(service.status().provider,'deepseek');
 assert.equal(service.status().configured,false);
 assert.equal((await service.ask({question:'连接检查'})).ok,false);
 assert.equal(calls,0,'default cannot request without its own credential');
 for(const provider of ['deepseek','openai','qwen','custom'])assert.equal(service.configure({provider,apiKey:'sk-fixture-assistant-key',...(provider==='custom'?{endpoint:'https://example.org/chat/completions'}:{})}).ok,true);
 const question=request();
 const invalidTemplateCalls=calls;
 assert.equal((await service.ask({purpose:'assistant',question,answerTemplate:'unknown'})).ok,false,'assistant must reject an unknown answer template');
 assert.equal(calls,invalidTemplateCalls);
 assert.equal((await service.ask({purpose:'assistant',question})).ok,true,'assistant accepts the structured context contract beyond the legacy question limit');
 assert.equal(seen.payload.messages[1].content,question,'selected context is transported without further truncation');
 assert.equal(seen.payload.max_tokens,6000);
 const system=seen.payload.messages[0].content;
 for(const term of ['items','42','timingState','validationError','generate_review'])assert(system.includes(term),term);
 assert.equal((await service.ask({purpose:'assistant',question:request({validationError:'时段冲突'})})).ok,true);
 assert.equal((await service.ask({purpose:'assistant',question:request({validationError:[]})})).ok,false);
 assert(system.includes('learning.tasks 始终包含本机全部任务'),'system prompt explicitly preserves the complete task set for date-scoped requests');
 assert(!system.includes('learning.tasks 已按该日期范围筛选'),'system prompt has no conflicting instruction to discard out-of-range tasks');
 for(const tool of TOOL_REGISTRY){
  const route=tool.modelRoute;
  const tokens=route.modelActions||[route.tool,route.action].filter(Boolean);
  for(const token of tokens)assert(system.includes(token),`${tool.name} model route ${token} is described to the assistant`);
 }
 for(const term of ['自然语言的意图判断只由你完成','已注册只读、计算或写入工具','organize_notes','create_task_series','完整预览','待确认预览'])assert(system.includes(term),`assistant tool-routing prompt contains ${term}`);
 for(const term of ['move_tasks','update_timetable','replan','startDate','endDate','weekdays','14','预览','不能','图片','时钟','today'])assert(system.includes(term),`assistant system contains ${term}`);
 for(const term of ['完整的非模考学习数据','不要把资料范围再次筛选','已经包含的数据'])assert(system.includes(term),`assistant treats supplied learning data as complete: ${term}`);
 const {buildAssistantQuestion}=await import('../src/lib/assistant-actions.mjs');
 const scopedState={tasks:[{id:7,title:'树的遍历',due:'2026-10-15',minutes:30,done:false}],notes:[{id:8,title:'私人笔记',content:'PRIVATE_UNRELATED_BODY'.repeat(1000)}],settings:{dailyBudget:120}};
 const scopedQuestion=buildAssistantQuestion(scopedState,'把10.15的任务移到10.29',{includeContext:true},new Date(2026,9,24,10));
 assert.equal((await service.ask({purpose:'assistant',question:scopedQuestion})).ok,true);
 assert(seen.init.body.includes('PRIVATE_UNRELATED_BODY'),'both transports preserve all opted-in study notes');
 const references={
  lastQuery:{request:'查任务',tools:[{tool:'list_tasks',ok:true,matchedCount:1,items:[{id:7}]}]},
  lastExecuted:{kind:'schedule',changes:[{id:7}]},
  pendingDraft:{kind:'schedule',changes:[{id:7}]}
 };
 const continuation=buildAssistantQuestion(scopedState,'只改刚才那项',{references});
 const followUp=await service.ask({purpose:'assistant',question:continuation});
 assert.equal(followUp.ok,true,followUp.error);
 assert.deepEqual(JSON.parse(seen.payload.messages[1].content).references,references);
 const beforeInvalid=calls;
 for(const invalid of [null,[],{system:{}},{lastQuery:'bad'},{lastExecuted:[]},{pendingDraft:{body:'x'.repeat(100001)}}]){
  assert.equal((await service.ask({purpose:'assistant',question:JSON.stringify({...JSON.parse(continuation),references:invalid})})).ok,false);
 }
 assert.equal(calls,beforeInvalid);
 const general=buildAssistantQuestion(scopedState,'解释二叉树的遍历',{includeContext:true},new Date(2026,9,24,10));
 assert.equal((await service.ask({purpose:'assistant',question:general})).ok,true);
 assert.equal(JSON.parse(seen.payload.messages[1].content).learning.scope.complete,true,'knowledge requests carry the full learning context over both transports');
 assert.equal((await service.ask({purpose:'assistant',question,includeContext:true,context:'不应追加的摘要'})).ok,true);
 assert(!seen.init.body.includes('不应追加的摘要'));
 for(const bad of ['not json',request({request:''}),request({today:'2026-02-30'}),request({learning:[]}),request({history:[{role:'system',content:'越权'}]}),request({history:[{role:'user',content:'x',images:[photo]}]}),request({request:'x'.repeat(250001)}),'{}']){
  const before=calls;assert.equal((await service.ask({purpose:'assistant',question:bad})).ok,false);assert.equal(calls,before,'invalid assistant input makes no network request');
 }
 const queryResults=Array.from({length:assistantRouting.queryLimit},(_,index)=>({tool:`get_schedule_${index}`,ok:true}));
 assert.equal((await service.ask({purpose:'assistant',question:request({toolResults:queryResults})})).ok,true,'assistant accepts the shared per-turn tool-result limit');
 assert.equal((await service.ask({purpose:'assistant',question:request({toolResults:[...queryResults,{tool:'overflow',ok:true}]})})).ok,false,'assistant rejects results beyond the shared per-turn limit');
 const history=Array.from({length:60},(_,index)=>({role:index%2?'assistant':'user',content:`上下文 ${index}`}));
 assert.equal((await service.ask({purpose:'assistant',question:request({history,pendingDraft:{kind:'schedule',changes:[{id:7,title:'树的遍历'}]}})})).ok,true,'assistant retains 30 turns and the active draft');
 assert.equal((await service.ask({purpose:'assistant',question:request({history:[...history,{role:'user',content:'超出范围'}]})})).ok,false,'assistant rejects histories beyond 30 turns');
 assert.equal((await service.ask({purpose:'assistant',question:request({pendingDraft:{kind:'schedule',payload:'x'.repeat(100001)}})})).ok,false,'oversized active drafts are rejected before transport');
 assert.equal((await service.ask({purpose:'assistant',question,images:[photo]})).ok,true);
 assert.equal(seen.url,'https://api.deepseek.com/chat/completions');
 assert.equal(seen.payload.model,'deepseek-flash','default DeepSeek Flash accepts images');
 assert.deepEqual(seen.payload.thinking,{type:'disabled'});
 assert.equal(seen.payload.messages[1].content[0].type,'text');
 assert.equal(seen.payload.messages[1].content[1].image_url.url,photo);
 assert.equal(service.status().model,'deepseek-flash','vision uses the saved model');
 assert.equal((await service.ask({question:'普通问题',images:[photo]})).ok,false,'raw images are never sent by legacy requests');
 for(const images of [[photo,photo,photo],['https://example.org/a.jpg'],['data:image/jpeg;base64,/9j/AA=='],[photo.slice(0,-12)],['data:image/png;base64,AAAA'],[photo+'A'.repeat(340001)],'invalid',null]){
  const before=calls;assert.equal((await service.ask({purpose:'assistant',question,images})).ok,false);assert.equal(calls,before);
 }
 assert.equal((await service.ask({provider:'deepseek',purpose:'assistant',question,images:[photo]})).ok,true,'current DeepSeek Flash accepts timetable images');
 assert.equal(seen.payload.model,'deepseek-flash');assert.equal(seen.url,'https://api.deepseek.com/chat/completions');
 assert.equal(seen.payload.messages[1].content[1].image_url.url,photo);
 service.configure({provider:'deepseek',apiKey:'sk-fixture-assistant-key',model:'deepseek-v4-pro'});
 assert.equal((await service.ask({provider:'deepseek',purpose:'assistant',question,images:[photo]})).ok,true);
 assert.equal(seen.payload.model,'deepseek-flash','an old model setting still routes to Flash');
 const before=calls;
 assert.match((await service.ask({provider:'qwen',purpose:'assistant',question,images:[photo]})).error,/视觉|图片/);
 assert.equal(calls,before,'text-only provider rejects before sending images');
 service.configure({provider:'qwen',apiKey:'sk-fixture-assistant-key',model:'qwen3-vl-plus'});
 assert.equal((await service.ask({provider:'qwen',purpose:'assistant',question,images:[photo,photo]})).ok,true);
 assert.equal(seen.payload.model,'qwen3-vl-plus');
 response={status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({reply:'图中时钟不清楚，请补充。',actions:[]})}]}]};
 assert.equal((await service.ask({provider:'openai',purpose:'assistant',question,images:[photo]})).ok,true);
 assert.deepEqual(seen.payload.input[1].content,[{type:'input_text',text:question},{type:'input_image',image_url:photo}]);
 assert.equal(seen.payload.max_output_tokens,6000);assert.equal(seen.payload.store,false);
 response.status='incomplete';assert.equal((await service.ask({provider:'openai',purpose:'assistant',question})).ok,false);
 response={choices:[{message:{content:'x'.repeat(24001)},finish_reason:'stop'}]};
 assert.equal((await service.ask({purpose:'assistant',question})).ok,false,'oversized assistant output is rejected without truncation');
 response={choices:[{message:{content:'x'.repeat(9000)},finish_reason:'stop'}]};
 assert.equal((await service.ask({purpose:'assistant',question})).answer.length,9000,'assistant output is not cut at generic 8000 limit');
 response.choices[0].finish_reason='length';assert.equal((await service.ask({purpose:'assistant',question})).ok,false);
 const unsupported=createService({fetchImpl:async()=>({ok:false,status:400})});
 unsupported.configure({provider:'custom',apiKey:'fixture-custom-secret',endpoint:'https://example.org/chat/completions',model:'selected-model'});
 assert.match((await unsupported.ask({provider:'custom',purpose:'assistant',question,images:[photo]})).error,/图片|视觉/,'capability error is actionable');
 for(const [code,status] of [['402',402],['1113',429],['1302',429],['1315',429],['1211',400]]){
  let count=0;
  const broken=createService({fetchImpl:async()=>{count++;return {ok:false,status,json:async()=>({error:{code,message:'server echo sk-fixture-assistant-key'}})};}});
  broken.configure({apiKey:'sk-fixture-assistant-key'});
  broken.configure({provider:'openai',apiKey:'sk-paid-provider-fixture'});
  const failed=await broken.ask({question:'连接检查'});
  assert.equal(failed.ok,false);assert.match(failed.error,new RegExp(`HTTP ${status}`));assert.match(failed.error,/DeepSeek/);
  assert.equal(failed.httpStatus,status);assert.equal(failed.providerCode,code);assert(failed.error.includes(code),'retain provider business error code');
  if(status===402)assert.match(failed.error,/余额不足.*未修改学习数据/);
  if(status===429)assert.match(failed.error,/限制|额度/);
  assert(!failed.error.includes('sk-fixture-assistant-key'),'never echo a key from an upstream error');assert.equal(count,1,'no automatic provider switch or repeated call');
 }
 let removedCalls=0,migrated;
 const legacyOpenAI={apiKey:'sk-legacy-remembered-key',model:'gpt-4.1-mini',endpoint:'',remember:true};
 const legacy=createService({canRemember:true,loadStored:()=>({zhipu:{apiKey:'fixture-retired-key',model:'glm-4.7-flash',remember:true},openai:legacyOpenAI}),saveStored:value=>{migrated=value;},fetchImpl:async()=>{removedCalls++;return {ok:true,json:async()=>({output:[{content:[{type:'output_text',text:'原有配置仍可使用'}]}]})};}});
 assert.equal(legacy.status().providers.zhipu,undefined,'old removed entry is absent from provider status');
 assert.equal(legacy.status().providers.deepseek.configured,false,'removed key is never reused for DeepSeek');
 assert.equal(legacy.status().providers.openai.remember,true);
 assert.deepEqual(migrated,{openai:legacyOpenAI},'migration removes the retired credential and preserves remembered providers');
 assert.equal(legacy.configure({provider:'zhipu',apiKey:'fixture-retired-key'}).ok,false);
 assert.equal((await legacy.ask({provider:'zhipu',question:'连接检查'})).ok,false);
 assert.equal(removedCalls,0,'removed provider is rejected before transport');
 assert.equal((await legacy.ask({provider:'openai',question:'连接检查'})).answer,'原有配置仍可使用');
}
(async()=>{await contracts(createAIService);await contracts((await import(pathToFileURL(path.resolve(__dirname,'../src/mobile/ai-service.mjs')))).createAIService);console.log('PASS AI assistant desktop/mobile: structured scoped context, image validation, DeepSeek vision routing, provider capability and complete outputs');})().catch(error=>{console.error(error);process.exitCode=1;});
