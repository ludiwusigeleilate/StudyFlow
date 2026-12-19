import assert from 'node:assert/strict';
import {planSearchQuery,searchPlanSources} from '../shared/plan-search.mjs';
import {createRequire} from 'node:module';
const question=JSON.stringify({goal:'PRIVATE_GOAL_张三',subjects:['数学','英语','PRIVATE_SUBJECT'],capacity:[],preparation:{examDate:'2027-12-25',stage:'基础与知识框架'}});
assert(!planSearchQuery(question).includes('PRIVATE'));assert(planSearchQuery(question).includes('2028'));
const hits={results:[{url:'javascript:alert(1)',summary:'bad'},{url:'https://yz.chsi.com.cn/kyzx/a',title:'官方公告',summary:'核对政策'},{url:'https://example.com/review',title:'经验参考',summary:'按基础安排复习'},{url:'https://127.0.0.1/private',summary:'bad'}]};
const response=value=>({ok:true,json:async()=>value});let calls=[];
const result=await searchPlanSources({question,apiKey:'fixture-key',fetchImpl:async(url,options)=>{calls.push({url,options});return response(hits);}});
assert.equal(result.sources.length,2);assert.equal(result.sources[0].kind,'官方信息');assert.equal(JSON.parse(calls[0].options.body).need_content,false);assert.equal(calls[0].options.headers.Authorization,'Bearer fixture-key');
await assert.rejects(searchPlanSources({question,apiKey:'x',fetchImpl:async()=>({ok:false,status:402})}),/余额不足/);
for(const create of [createRequire(import.meta.url)('../electron/ai-service.cjs').createAIService,(await import('../src/mobile/ai-service.mjs')).createAIService]){
 calls=[];const service=create({fetchImpl:async(url,options)=>{calls.push({url,options});return url.endsWith('/tools/search')?response(hits):response({choices:[{message:{content:'{"summary":"计划","tasks":[]}'}}]});}});
 assert(service.configure({provider:'deepseek',apiKey:'fixture-search-key'}).ok);
 const answer=await service.ask({provider:'deepseek',purpose:'plan',question,webSearch:true});
 assert(answer.ok);assert.equal(calls.length,2);assert.equal(answer.webSources.length,2);assert(JSON.parse(calls[1].options.body).messages.some(message=>message.content.includes('官方公告')));
 const offline=await service.ask({provider:'deepseek',purpose:'plan',question});assert(offline.ok);assert.equal(calls.length,3);
 let failedCalls=0;
 const failed=create({fetchImpl:async()=>{failedCalls++;return {ok:false,status:402};}});
 assert(failed.configure({provider:'deepseek',apiKey:'fixture-search-key'}).ok);
 assert.equal((await failed.ask({provider:'deepseek',purpose:'plan',question,webSearch:true})).ok,false);
 assert.equal(failedCalls,1,'search failure must not continue to a paid model request');
}
console.log('PASS planning search: minimal public query, same-provider key, bounded sources, unsafe-link filtering, clear failures, desktop/mobile integration and no idle search');
