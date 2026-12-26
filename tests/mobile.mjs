import assert from 'node:assert/strict';
import {createMobileBridge} from '../src/mobile/bridge.mjs';
import {initialState} from '../src/lib/initial-state.mjs';
import {createBackup} from '../src/lib/backup.mjs';
import {contentOf,mergeStudySnapshots} from '../src/mobile/sync-merge.mjs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);const desktopMerge=require('../electron/sync-merge.cjs').mergeStudySnapshots;
const clone=x=>x==null?x:JSON.parse(JSON.stringify(x));
const configuration={envId:'studyflow-mobile-test',provider:'cloudbase',anonKey:`${btoa('{}')}.${btoa(JSON.stringify({role:'anon',sub:'anon',aud:'studyflow-mobile-test'}))}.${'a'.repeat(32)}`};
const records=new Map(),vault=new Map();let failWrite=false;
const storage={canRemember:true,get:async key=>clone(records.get(key)||null),set:async(key,value)=>{if(failWrite)throw Error('disk full');records.set(key,clone(value));},remove:async key=>records.delete(key),secureGet:async key=>clone(vault.get(key)||null),secureSet:async(key,value)=>{if(value==null)vault.delete(key);else vault.set(key,clone(value));}};
const remotes=new Map();let deferred=null,logoutDeferred=null;const requests=[];let time=Date.now();
const fetchImpl=async(url,options={})=>{
 requests.push({url,options});const path=new URL(url).pathname;const body=options.body?JSON.parse(options.body):null;const method=options.method||'GET';const user=(options.headers?.Authorization||'').replace('Bearer access-','');
 let status=200,data=null;
 if(path==='/auth/v1/signin')data={sub:body.username.startsWith('a@')?'useraaa':'userbbb',access_token:`access-${body.username.startsWith('a@')?'useraaa':'userbbb'}`,refresh_token:`refresh-${body.username.startsWith('a@')?'useraaa':'userbbb'}`,expires_in:7200};
 else if(path==='/auth/v1/token'){const id=body.refresh_token.replace('refresh-','');data={sub:id,access_token:`access-${id}`,refresh_token:body.refresh_token,expires_in:7200};}
 else if(path==='/auth/v1/user/signout'){if(logoutDeferred)await logoutDeferred;data={};}
 else if(path==='/v1/rdb/rest/studyflow_snapshots'){
  if(method==='GET'){if(deferred){const wait=deferred;deferred=null;await wait.promise;}data=remotes.has(user)?[clone(remotes.get(user))]:[];}
  else if(method==='POST'){if(remotes.has(user)){status=409;data={};}else{remotes.set(user,clone(body));data=[clone(body)];}}
  else if(method==='PATCH'){const current=remotes.get(user),expected=new URL(url).searchParams.get('updated_at')?.replace(/^eq\./,'');if(current?.updated_at!==expected)data=[];else{remotes.set(user,{...current,...clone(body)});data=[clone(remotes.get(user))];}}
 }else{data={choices:[{message:{content:'学习建议测试'}}]};}
 return {ok:status<300,status,text:async()=>JSON.stringify(data),json:async()=>data};
};
const timers=new Map();let timerId=0;const effects={widget:async(state,id)=>{effects.lastWidget={state:clone(state),id};}};
let online=true;
const create=()=>createMobileBridge({storage,online:()=>online,configuration,fetchImpl,effects,setTimer:fn=>{timers.set(++timerId,fn);return timerId;},clearTimer:id=>timers.delete(id),now:()=>++time});
const retainedAI={apiKey:'sk-retained-mobile-key',model:'gpt-4.1-mini',endpoint:'',remember:true};
vault.set('ai',{zhipu:{apiKey:'fixture-retired-mobile-key',model:'glm-4.7-flash',remember:true},openai:retainedAI});
let a=await create();let loaded=await a.loadData();assert.equal(loaded.workspaceId,'guest');
const agentCheckpoint={updatedAt:new Date(time).toISOString(),tuples:[{checkpoint:{id:'pending-approval'}}]};
assert.equal((await a.agentCheckpointPut('agent-thread','guest',agentCheckpoint)).ok,true);
assert.equal((await a.agentCheckpointGet('agent-thread','guest')).record.tuples[0].checkpoint.id,'pending-approval');
assert.equal((await a.agentCheckpointList('guest')).items.length,1);
assert.equal((await a.agentCheckpointPut('other-thread','wrong-workspace',agentCheckpoint)).ok,false,'stale workspace cannot write checkpoints');
assert.equal(JSON.stringify(contentOf(loaded.data)).includes('pending-approval'),false,'local graph checkpoints are not cloud content');
assert.deepEqual(vault.get('ai'),{openai:retainedAI},'retired credential cleanup reaches native storage and preserves existing keys');
assert.equal((await a.aiStatus()).providers.deepseek.configured,false,'retired credential is never reused');
assert.equal(requests.length,0,'loading and migrating credentials makes no API request');
const date=new Date().toLocaleDateString('sv-SE');const task=(id,title)=>({id,title,subject:'专业课',due:date,minutes:30,actual:0,done:false,priority:'中',start:'',end:'',checklist:[]});
let next={...loaded.data,subjects:['专业课'],tasks:[task(1,'离线任务')],examDate:'2028-12-23'};
assert((await a.saveData(next,loaded.data,loaded.workspaceId)).ok);await a.workspaceCheckpoint('test');a.close();
a=await create();assert.equal((await a.loadData()).data.tasks[0].title,'离线任务');assert.equal((await a.workspaceListBackups()).items.length,1);assert.equal((await a.agentCheckpointGet('agent-thread','guest')).record.tuples[0].checkpoint.id,'pending-approval','agent checkpoint survives mobile restart');
assert((await a.cloudSignIn({email:'a@example.org',password:'password-fixture'})).ok);loaded=await a.loadData();assert.equal(loaded.data.tasks.length,0,'guest never silently uploads');assert(loaded.workspaceId.includes('useraaa'));
assert.equal((await a.saveData(next,null,'guest')).ok,false,'stale account write rejected');
next={...loaded.data,subjects:['专业课'],tasks:[task(2,'账号任务')]};await a.saveData(next,loaded.data,loaded.workspaceId);
assert((await a.cloudSync()).ok);assert.equal((await a.cloudSyncStatus()).state,'synced');assert.equal(remotes.get('useraaa').payload.tasks[0].title,'账号任务');assert(!('focusDraft' in remotes.get('useraaa').payload));
assert(!JSON.stringify(remotes).includes('refresh-useraaa'));
// Independently changed remote and local fields merge without losing either.
let remote=remotes.get('useraaa');remote.payload.tasks[0].done=true;remote.updated_at=new Date(++time).toISOString();
loaded=await a.loadData();next=clone(loaded.data);next.tasks[0].title='本机改标题';await a.saveData(next,loaded.data,loaded.workspaceId);
assert.equal((await a.cloudSyncStatus()).state,'pending','unsent mobile edits must never show synced');
online=false;a.close();a=await create();
assert.equal((await a.cloudSyncStatus()).state,'offline');
assert.equal((await a.loadData()).data.tasks[0].title,'本机改标题');
online=true;
assert((await a.cloudSync()).ok);assert.equal((await a.loadData()).data.tasks[0].done,true);
// An edit while a request is in flight remains pending and reaches the server.
let release;deferred={promise:new Promise(r=>{release=r;})};const inflight=a.cloudSync();await new Promise(r=>setTimeout(r,0));
loaded=await a.loadData();next=clone(loaded.data);next.tasks.push(task(3,'网络期间新增'));await a.saveData(next,loaded.data,loaded.workspaceId);assert.equal((await a.cloudSyncStatus()).state,'syncing');release();assert((await inflight).ok);assert.equal((await a.loadData()).data.tasks.length,2);assert((await a.cloudSync()).ok);assert.equal(remotes.get('useraaa').payload.tasks.length,2);
// Concurrent same-field edits stop until the user resolves the conflict.
loaded=await a.loadData();next=clone(loaded.data);next.tasks[0].title='本地冲突';await a.saveData(next,loaded.data,loaded.workspaceId);remote=remotes.get('useraaa');remote.payload.tasks[0].title='远端冲突';remote.updated_at=new Date(++time).toISOString();
const conflict=await a.cloudSync();assert(conflict.conflict);assert.equal((await a.cloudSyncStatus()).state,'conflict');
a.close();a=await create();
assert.equal((await a.cloudSyncStatus()).state,'conflict');
assert((await a.cloudSync()).conflict);
remote.payload.tasks[0].title='更新的远端标题';remote.updated_at=new Date(++time).toISOString();
assert((await a.cloudSync({resolutions:{'tasks:2:title':'local'}})).conflict);
assert.equal((await a.cloudSyncStatus()).conflicts[0].remote,'更新的远端标题');
assert.equal(remotes.get('useraaa').payload.tasks[0].title,'更新的远端标题');
assert((await a.cloudSync({resolutions:{'tasks:2:title':'remote'}})).ok);assert.equal((await a.loadData()).data.tasks[0].title,'更新的远端标题');
// Failed SQLite writes leave the persisted record intact.
loaded=await a.loadData();failWrite=true;await assert.rejects(a.saveData({...loaded.data,examDate:'2029-12-22'},loaded.data,loaded.workspaceId));failWrite=false;assert.equal((await a.loadData()).data.examDate,loaded.data.examDate);
assert((await a.configureAI({provider:'deepseek',apiKey:'fixture-key-only-123456',remember:true})).ok);assert((await a.askAI({question:'测试问题'})).ok);assert(vault.get('ai').deepseek.apiKey);assert(!createBackup((await a.loadData()).data).includes('fixture-key-only'));
await a.cloudSignOut();assert.equal((await a.loadData()).data.tasks[0].title,'离线任务');assert.equal(vault.has('session'),false);assert((await a.cloudSignIn({email:'b@example.org',password:'password-fixture'})).ok);assert.equal((await a.loadData()).data.tasks.length,0,'account B is isolated');await a.cloudSignOut();await a.cloudSignIn({email:'a@example.org',password:'password-fixture'});assert.equal((await a.loadData()).data.tasks.length,2);
a.close();a=await create();assert.equal((await a.cloudStatus()).user.id,'useraaa','offline credentials restore account identity');assert.equal((await a.loadData()).data.tasks.length,2);
const fixture=initialState();const local={...fixture,tasks:[task(99,'共享合并')]},cloud={...fixture,notes:[]};assert.deepEqual(mergeStudySnapshots(fixture,local,cloud),desktopMerge(fixture,local,cloud));
// A stalled cloud operation must not hold local signout or erase either cache.
let releaseSync,releaseLogout;
deferred={promise:new Promise(resolve=>{releaseSync=resolve;})};
const stalledSync=a.cloudSync();await new Promise(resolve=>setImmediate(resolve));
logoutDeferred=new Promise(resolve=>{releaseLogout=resolve;});
const leaving=a.cloudSignOut();
assert.equal(await Promise.race([leaving.then(()=>true),new Promise(resolve=>setImmediate(()=>resolve(false)))]),true,'mobile signout must not wait for cloud sync or remote signout');
assert.equal((await a.cloudStatus()).user,null);assert.equal((await a.loadData()).workspaceId,'guest');
assert.equal((await a.loadData()).data.tasks[0].title,'离线任务');assert.equal(vault.has('session'),false);
releaseSync();assert.equal((await stalledSync).ok,false,'late account response is discarded after local signout');
releaseLogout();logoutDeferred=null;
await a.cloudSignIn({email:'a@example.org',password:'password-fixture'});assert.equal((await a.loadData()).data.tasks.length,2,'offline signout preserves the account cache');
await a.lifecycle(false);assert.equal(timers.size,0,'background stops sync polling');await a.lifecycle(true);assert(timers.size>0);a.close();
console.log('PASS mobile: SQLite contract/restart, guest/account isolation, offline login restore, guarded saves, cloud atomic writes, merge/conflict resolution, in-flight editing, persistence failure, secure keys, export omission, lifecycle polling, desktop merge compatibility');
