'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createWorkspaceStore}=require('../electron/workspaces.cjs');
const {createCloudBaseService}=require('../electron/cloudbase-service.cjs');
const {createSyncEngine}=require('../electron/sync-engine.cjs');
const clone=x=>JSON.parse(JSON.stringify(x));
const response=(body,status=200)=>({ok:status<400,status,text:async()=>JSON.stringify(body)});
const envId='studyflow-test-123';
const config={envId,anonKey:`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({role:'anon',aud:envId,sub:'anon'})).toString('base64url')}.signature`};
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'studyflow-dual-'));
const rows=new Map();let network=true,requestCount=0,block=null;
async function fetchImpl(url,options){
  requestCount++;if(!network)throw new Error('offline');
  if(url.endsWith('/auth/v1/signin'))return response({access_token:'token-user123',refresh_token:'refresh-user123',sub:'user123',expires_in:3600});
  if(url.endsWith('/auth/v1/user/signout'))return response({});
  if(block){const hold=block;block=null;await hold;}
  const query=new URL(url).searchParams;
  const user=(query.get('user_id')||'eq.user123').slice(3);
  if(options.method==='GET')return response(rows.has(user)?[clone(rows.get(user))]:[]);
  const body=JSON.parse(options.body);
  if(options.method==='POST'){
    if(rows.has(body.user_id))return response({message:'duplicate key'},409);
    rows.set(body.user_id,{payload:body.payload,updated_at:body.updated_at});return response([clone(rows.get(body.user_id))],201);
  }
  if(options.method==='PATCH'){
    const row=rows.get(user);if(!row||query.get('updated_at')!==`eq.${row.updated_at}`)return response([]);
    rows.set(user,{payload:body.payload,updated_at:body.updated_at});return response([clone(rows.get(user))]);
  }
  throw Error('unexpected request');
}
const fixture={tasks:[],notes:[],sessions:[],checkins:[],theme:'light',settings:{dailyBudget:120},profile:{nickname:'测试',examYear:2028}};
const task=id=>({id,title:`学习 ${id}`,subject:'408',minutes:30,actual:0,done:false,priority:'中',due:'2026-10-13',start:'',end:''});
async function client(name){
  const root=path.join(directory,name);fs.mkdirSync(root);
  const store=createWorkspaceStore({baseDir:root});
  const cloud=createCloudBaseService({fetchImpl});cloud.configure(config);
  assert.equal((await cloud.signIn({email:'student@example.org',password:'password123'})).ok,true);
  store.switchTo({envId,userId:'user123'});store.saveState(fixture);
  let online=true;const events=[];let timers=[];
  const engine=createSyncEngine({store,cloud,online:()=>online,onChange:e=>events.push(e),setTimer:(fn,delay)=>{timers.push({fn,delay});return timers.length;},clearTimer:()=>{},now:()=>Date.now()});
  return {store,cloud,engine,root,events,timers,setOnline:v=>{online=v;}};
}
(async()=>{
  let a,b;
  try{
    a=await client('a');b=await client('b');
    a.store.saveState({...fixture,tasks:[task(1)]});assert(a.store.readSyncState().dirty);
    assert((await a.engine.run()).ok);assert.equal(a.store.readSyncState().dirty,false);
    a.engine.localChanged();assert.equal(a.engine.status().state,'synced','UI-only saves do not falsely show pending sync');
    assert((await b.engine.run()).ok);assert.equal(b.store.loadState().tasks[0].id,1,'second computer discovers first computer task');
    b.setOnline(false);const local=b.store.loadState();b.store.saveState({...local,tasks:[...local.tasks,task(2)]});
    assert.equal((await b.engine.run()).ok,false);assert.equal(b.engine.status().state,'offline');
    b.engine.stop();b.store.close();
    b.store=createWorkspaceStore({baseDir:b.root});b.store.switchTo({envId,userId:'user123'});
    assert.equal(b.store.readSyncState().dirty,true,'offline queue survives restart');
    b.engine=createSyncEngine({store:b.store,cloud:b.cloud,setTimer:()=>0,clearTimer:()=>{}});
    assert((await b.engine.run()).ok);assert((await a.engine.run()).ok);
    assert.equal(a.store.loadState().tasks.length,2,'offline addition reaches first computer without manual upload');
    const {applyTaskFocusMinutes}=await import('../src/lib/task-progress.mjs');
    function focus(client,id,minutes){
      const state=client.store.loadState();
      state.tasks[0]=applyTaskFocusMinutes(state.tasks[0],minutes);
      state.sessions.push({id,taskId:1,date:state.tasks[0].due,subject:'408',minutes,taskProgressMinutes:minutes});
      client.store.saveState(state);
    }
    focus(a,70,10);assert((await a.engine.run()).ok);assert((await b.engine.run()).ok);
    focus(a,71,8);focus(b,72,12);
    assert((await a.engine.run()).ok);assert((await b.engine.run()).ok);assert((await a.engine.run()).ok);
    for(const client of [a,b]){
      const saved=client.store.loadState();
      assert.equal(saved.sessions.length,3);
      const t=saved.tasks[0];
      assert.deepEqual([t.actual,t.remainingMinutes,t.done,t.status,t.autoCompletedByFocus],[30,0,true,'done',true]);
      assert.equal(client.store.readSyncState().dirty,false);
    }
    const original=a.store.loadState();a.store.saveState({...original,tasks:original.tasks.map(t=>t.id===1?{...t,title:'甲的标题'}:t)});
    const other=b.store.loadState();b.store.saveState({...other,tasks:other.tasks.map(t=>t.id===1?{...t,title:'乙的标题'}:t)});
    assert((await a.engine.run()).ok);const conflict=await b.engine.run();assert(conflict.conflict);
    assert.equal(b.engine.status().state,'conflict');assert.equal(b.store.loadState().tasks[0].title,'乙的标题','conflict never silently overwrites local');
    const key=b.engine.status().conflicts.find(c=>c.key.includes('title')).key;
    const revised=a.store.loadState();
    a.store.saveState({...revised,tasks:revised.tasks.map(t=>t.id===1?{...t,title:'甲的新标题'}:t)});
    assert((await a.engine.run()).ok);
    assert((await b.engine.run({[key]:'local'})).conflict,'an old choice must not overwrite an unseen edit');
    assert.equal(b.engine.status().conflicts.find(c=>c.key===key).remote,'甲的新标题');
    assert.equal(rows.get('user123').payload.tasks[0].title,'甲的新标题');
    assert((await b.engine.run({[key]:'local'})).ok);assert((await a.engine.run()).ok);
    assert.equal(a.store.loadState().tasks[0].title,'乙的标题');
    const before=a.store.loadState();a.store.saveState({...before,tasks:before.tasks.filter(t=>t.id!==2)});
    assert((await a.engine.run()).ok);assert((await b.engine.run()).ok);
    assert.equal(b.store.loadState().tasks.length,1,'deletion propagates via acknowledged baseline');
    network=false;a.store.saveState({...a.store.loadState(),tasks:[...a.store.loadState().tasks,task(3)]});
    const failed=await a.engine.run();assert.equal(failed.ok,false);assert(a.store.readSyncState().dirty);assert(a.store.readSyncState().attempts>0);assert(a.store.readSyncState().nextRetry>Date.now());
    network=true;a.engine.reconnect();assert((await a.engine.run()).ok);
    // An edit during a delayed network request remains in SQLite and is sent again.
    let release;block=new Promise(r=>{release=r;});const running=a.engine.run();
    a.store.saveState({...a.store.loadState(),tasks:[...a.store.loadState().tasks,task(4)]});release();await running;
    assert(a.store.loadState().tasks.some(t=>t.id===4));assert(a.store.readSyncState().dirty);assert((await a.engine.run()).ok);
    await a.engine.run();assert.equal(rows.get('user123').payload.tasks.length,3,'repeated sync is idempotent');assert.equal(rows.get('user123').payload.theme,undefined,'device UI never sent to cloud');assert.equal(rows.get('user123').payload.focusDraft,undefined);
    // Renderer writes made before a pull cannot erase untouched remote additions.
    const rendererBase=a.store.loadState();const remoteAddition={...rendererBase,tasks:[...rendererBase.tasks,task(8)]};
    a.store.saveSyncResult(remoteAddition,{snapshot:remoteAddition,updatedAt:'2026-10-13T00:00:00Z'},false,Date.now());
    a.store.saveState({...rendererBase,tasks:rendererBase.tasks.map(t=>t.id===1?{...t,done:true}:t)},rendererBase);
    assert(a.store.loadState().tasks.some(t=>t.id===8));assert(a.store.loadState().tasks[0].done);
    // A late result from an old workspace never applies to the selected account.
    let finish;block=new Promise(r=>{finish=r;});const inFlight=a.engine.run();
    a.store.switchTo({envId,userId:'other456'});a.store.saveState(fixture);finish();await inFlight;
    assert.equal(a.store.loadState().tasks.length,0);assert.equal(a.store.readSyncState().lastSuccess,null);const isolated=await a.engine.run();assert(!isolated.ok,'workspace must match authenticated user before any network request');
    a.store.switchTo({envId,userId:'user123'});assert(a.store.loadState().tasks.length>0,'original account retained');
    a.store.patchSyncState({nextRetry:0});
    assert(requestCount>0);console.log('PASS SYNC ENGINE: two real SQLite clients, offline restart, retry, conflicts, deletion, edit during sync, stale renderer and account isolation');
  }finally{a?.engine.stop();b?.engine.stop();a?.store.close();b?.store.close();fs.rmSync(directory,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
