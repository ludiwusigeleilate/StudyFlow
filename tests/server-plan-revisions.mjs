import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {PGlite} from '@electric-sql/pglite';
import {createHandler} from '../server/app.mjs';
const db=new PGlite();let server;
try{
 const schema=await fs.readFile(new URL('../server/schema.sql',import.meta.url),'utf8');await db.exec(schema);await db.exec(schema);
 await db.exec('ALTER TABLE public.studyflow_agent_tool_runs DROP COLUMN source, DROP COLUMN reason_code');await db.exec(schema);await db.exec(schema);
 const pool={query:(...args)=>db.query(...args),connect:async()=>({query:(...args)=>db.query(...args),release(){}})};
 const config={publicURL:'http://127.0.0.1',tokenSecret:'a'.repeat(43)};
 let port=0;
 async function start(){server=http.createServer(createHandler({pool,config,logger:{error(){}}}));await new Promise(r=>server.listen(port,'127.0.0.1',r));port=server.address().port;config.publicURL=`http://127.0.0.1:${port}`;}
 await start();
 const call=async(path,method='GET',body,token)=>{const r=await fetch(config.publicURL+path,{method,headers:{Connection:'close','Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};};
 const signup=email=>call('/auth/v1/signup','POST',{email,password:'password123'});
 const a=(await signup('a@example.com')).data,b=(await signup('b@example.com')).data;
 const get=(path,token=a.access_token)=>call('/rest/v1/'+path,'GET',undefined,token);
 const run={requestId:'request1',idempotencyKey:'key1',workspaceId:'spoofed-owner',name:'create_task',status:'failed',source:'user_confirmed',reasonCode:'SAVE_FAILED',at:new Date().toISOString(),user_id:b.user.id,args:{secret:'SECRET'},content:'SECRET'};
 let payload={tasks:[{id:1,title:'task',due:'2026-11-05'}],notes:[],sessions:[],checkins:[],settings:{agentToolRuns:[run]}};
 let saved=await call('/rest/v1/studyflow_snapshots','POST',{user_id:a.user.id,payload},a.access_token);assert.equal(saved.status,200);let stamp=saved.data[0].updated_at;
 assert.equal((await get('studyflow_plan_revisions')).status,200);
 const revisions=()=>get('studyflow_plan_revisions');const audits=()=>get('studyflow_agent_tool_runs');
 assert.equal((await revisions()).data[0].version,'1');assert.equal((await audits()).data.length,1);assert(!JSON.stringify((await audits()).data).includes('SECRET'));assert.equal((await audits()).data[0].user_id,a.user.id);
 assert.equal((await audits()).data[0].source,'user_confirmed');assert.equal((await audits()).data[0].reason_code,'SAVE_FAILED');
 assert.equal((await get('studyflow_plan_revisions',b.access_token)).data.length,0);assert.equal((await get('studyflow_agent_tool_runs',b.access_token)).data.length,0);
 assert.equal((await get('studyflow_plan_revisions?user_id=eq.'+b.user.id)).status,403);assert.equal((await get('studyflow_agent_tool_runs?limit=101')).status,400);assert.equal((await get('studyflow_plan_revisions', 'bad')).status,401);
 async function patch(next,observed=stamp){const r=await call('/rest/v1/studyflow_snapshots?updated_at=eq.'+encodeURIComponent(observed),'PATCH',{payload:next},a.access_token);if(r.data[0])stamp=r.data[0].updated_at;return r;}
 payload={...payload,notes:[{id:1,body:'unrelated'}],settings:{agentToolRuns:[{...run,requestId:'retry'}]}};await patch(payload);assert.equal((await revisions()).data.length,1);assert.equal((await audits()).data.length,1);
 const stale=stamp;payload={...payload,tasks:[{...payload.tasks[0],due:'2026-11-06'}]};await patch(payload);assert.equal((await revisions()).data[0].version,'2');
 assert.deepEqual((await patch({...payload,tasks:[],settings:{agentToolRuns:[{...run,idempotencyKey:'stale'}]}},stale)).data,[]);assert.equal((await revisions()).data.length,2);assert.equal((await audits()).data.length,1);
 assert.equal((await get('studyflow_plan_revisions?limit=1&before_version=2')).data[0].version,'1');
 await db.exec("CREATE FUNCTION fail_revision() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'forced'; END $$; CREATE TRIGGER fail_revision BEFORE INSERT ON public.studyflow_plan_revisions FOR EACH ROW EXECUTE FUNCTION fail_revision();");
 assert.equal((await patch({...payload,tasks:[],settings:{agentToolRuns:[{...run,idempotencyKey:'rollback'}]}})).status,400);
 assert.equal((await revisions()).data.length,2);assert.equal((await audits()).data.length,1);assert.equal((await get('studyflow_snapshots')).data[0].payload.tasks.length,1);
 await db.exec('DROP TRIGGER fail_revision ON public.studyflow_plan_revisions');
 await new Promise(r=>server.close(r));await start();assert.equal((await revisions()).data.length,2);assert.equal((await audits()).data.length,1);
 await patch({...payload,settings:{agentToolRuns:[{...run,idempotencyKey:'unknown',source:'SECRET',reasonCode:'SECRET'},{...run,idempotencyKey:'success',status:'success',source:'assistant',reasonCode:'SAVE_FAILED'}]}});
 const recent=(await audits()).data;assert.equal(recent.length,3);assert.equal(recent.find(r=>r.idempotency_key==='unknown').source,'assistant');assert.equal(recent.find(r=>r.idempotency_key==='unknown').reason_code,null);assert.equal(recent.find(r=>r.idempotency_key==='success').reason_code,null);assert(!JSON.stringify(recent).includes('SECRET'));
 console.log('PASS server plan revisions: CAS, owner isolation, metadata allowlist, idempotency, rollback, pagination, restart');
}finally{if(server)await new Promise(r=>server.close(r));await db.close();}
