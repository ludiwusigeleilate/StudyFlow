import assert from 'node:assert/strict';
import { createAgentCheckpointSaver } from '../src/lib/agent-checkpoint.mjs';
import { createStudyAgentGraph } from '../src/lib/agent-graph.mjs';

const data=new Map();
const storageFor=workspaceId=>({
  get:threadId=>data.get(`${workspaceId}:${threadId}`)||null,
  put:(threadId,value)=>{data.set(`${workspaceId}:${threadId}`,value);},
  list:()=>[...data.entries()].filter(([key])=>key.startsWith(`${workspaceId}:`)).map(([key,value])=>({threadId:key.slice(workspaceId.length+1),...value})),
  delete:threadId=>{data.delete(`${workspaceId}:${threadId}`);},
});
const saver=createAgentCheckpointSaver({storage:storageFor('a'),workspaceId:'a',now:()=>Date.parse('2026-11-12T00:00:00Z')});
const dependencies={
  localAction:async()=>null,loadContext:async()=>({learning:{secret:'private'}}),
  askModel:async()=>({ok:true,answer:JSON.stringify({reply:'确认改期',actions:[{type:'move_tasks',ids:[1],date:'2026-12-01'}]})}),
  parseAnswer:JSON.parse,runReadTool:async()=>({ok:true}),buildProposal:async parsed=>parsed,
  readCurrentVersion:async()=>'v1',commit:async proposal=>({saved:proposal.actions.length}),
};
const first=createStudyAgentGraph(dependencies,{checkpointer:saver});
const config={configurable:{thread_id:'resume-me'}};
const paused=await first.invoke({runId:'resume-me',request:'改期',baselineVersion:'v1',profileVersion:'profile-hash'},config);
assert.equal(paused.phase,'awaiting_confirmation');

const entries=await first.listPending();
assert.equal(entries.length,1);
assert.equal(entries[0].profileVersion,'profile-hash','profile fingerprint is retained for stale plan checks');
const stored=JSON.stringify(entries[0]);
for(const secret of ['learning','private','apiKey','refreshToken','imageBytes'])assert.equal(stored.includes(secret),false,`checkpoint must omit ${secret}`);

const second=createStudyAgentGraph(dependencies,{checkpointer:createAgentCheckpointSaver({storage:storageFor('a'),workspaceId:'a',now:()=>Date.parse('2026-11-12T00:00:00Z')})});
const restored=await second.getState(config);
assert.equal(restored.values.phase,'awaiting_confirmation');
await second.updateState(config,{approved:true});
const resumed=await second.invoke(null,config);
assert.deepEqual(resumed.result,{saved:1});

const other=createAgentCheckpointSaver({storage:storageFor('b'),workspaceId:'b'});
assert.equal((await other.listPending()).length,0,'workspace checkpoints are isolated');

const expired=createAgentCheckpointSaver({storage:{
  get:()=>null,put:()=>{},delete:()=>{},list:()=>[{threadId:'old',updatedAt:'2026-11-01T00:00:00.000Z',tuples:[]}],
},workspaceId:'expiry',now:()=>Date.parse('2026-11-12T00:00:00Z')});
assert.equal((await expired.listPending()).length,0);

const unsafe=createAgentCheckpointSaver({storage:{
  get:()=>null,put:()=>{throw Error('unsafe checkpoint reached storage');},delete:()=>{},list:()=>[],
},workspaceId:'unsafe'});
assert.throws(()=>unsafe.validatePayload({proposal:{apiKey:'secret'}}),/敏感数据/);

console.log('PASS AGENT CHECKPOINT: workspace isolation, restart resume, expiry and sensitive-data filtering');
