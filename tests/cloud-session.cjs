'use strict';
const assert=require('node:assert/strict');
const {createCloudBaseService}=require('../electron/cloudbase-service.cjs');
const envId='studyflow-test-123';
const config={provider:'cloudbase',envId,anonKey:`a.${Buffer.from(JSON.stringify({role:'anon',sub:'anon',aud:envId})).toString('base64url')}.signature`};
const saved={...config,userId:'user123',email:'test@example.org',refreshToken:'refresh-old'};
const snapshot={tasks:[],notes:[],sessions:[],checkins:[]};
const response=(json,status=200)=>({ok:status<400,status,text:async()=>JSON.stringify(json)});
const credentials=(user='user123',suffix='new')=>({sub:user,access_token:`access-${suffix}`,refresh_token:`refresh-${suffix}`,expires_in:3600});
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
const tests=[];
function test(name,run){tests.push({name,run});}
function service(factory,fetchImpl,records=[]){const cloud=factory({fetchImpl,onSessionChanged:r=>records.push(r)});cloud.configure(config);assert(cloud.restoreOffline(saved));return cloud;}

test('offline resume, square and sync share one rotating refresh token',async factory=>{
  const gate=deferred(),started=deferred();let refreshes=0;
  const cloud=service(factory,async(url,options)=>{
    if(url.endsWith('/auth/v1/token')){refreshes++;started.resolve();return gate.promise;}
    assert.equal(options.headers.Authorization,'Bearer access-new');
    if(url.includes('/rpc/'))return response({ok:true,items:[]});
    return response([{payload:snapshot,updated_at:'2026-10-24T00:00:00Z'}]);
  });
  const pending=[cloud.resume(saved.refreshToken,saved.email),cloud.square({action:'feed',expectedUserId:saved.userId}),cloud.sync({snapshot})];
  await started.promise;
  gate.resolve(response(credentials()));
  const results=await Promise.all(pending);
  assert.equal(refreshes,1,'startup and remote calls must not rotate the same refresh token twice');
  for(const result of results)assert.equal(result.ok,true,JSON.stringify(result));
});

test('late concurrent 401 reuses the access token already refreshed by another request',async factory=>{
  const gates=[deferred(),deferred()],started=deferred();let requests=0,refreshes=0;
  const cloud=service(factory,async(url,options)=>{
    if(url.endsWith('/auth/v1/token'))return response(credentials('user123',String(++refreshes)));
    if(options.headers.Authorization==='Bearer access-1'){
      const gate=gates[requests++];if(requests===2)started.resolve();return gate.promise;
    }
    return response([]);
  });
  assert((await cloud.resume(saved.refreshToken)).ok);
  const first=cloud.pull(),second=cloud.pull();await started.promise;
  gates[0].resolve(response({message:'expired'},401));assert((await first).ok);
  gates[1].resolve(response({message:'expired'},401));assert((await second).ok);
  assert.equal(refreshes,2,'a delayed 401 must not rotate the replacement token again');
});

for(const action of ['signOut','signIn','sameUserSignIn','configure'])test(`pending refresh cannot restore an old session after ${action}`,async factory=>{
  const gate=deferred(),started=deferred(),records=[];
  const cloud=service(factory,async url=>{
    if(url.endsWith('/auth/v1/token')){started.resolve();return gate.promise;}
    if(url.endsWith('/auth/v1/signin'))return response(credentials(action==='sameUserSignIn'?'user123':'user456','signed-in'));
    return response([]);
  },records);
  const pending=cloud.resume(saved.refreshToken);await started.promise;
  if(action==='signOut')await cloud.signOut();
  if(action==='signIn')assert((await cloud.signIn({email:'other@example.org',password:'password123'})).ok);
  if(action==='sameUserSignIn')assert((await cloud.signIn({email:saved.email,password:'password123'})).ok);
  if(action==='configure')assert(cloud.configure({...config,envId:'studyflow-other-123',anonKey:`a.${Buffer.from(JSON.stringify({role:'anon',sub:'anon',aud:'studyflow-other-123'})).toString('base64url')}.signature`}).ok);
  const count=records.length;gate.resolve(response(credentials()));
  assert.equal((await pending).ok,false,'superseded refresh must be discarded');
  assert.equal(cloud.status().user?.id,action==='signIn'?'user456':action==='sameUserSignIn'?'user123':undefined);
  assert.equal(records.length,count,'stale credentials must never be saved');
});

for(const status of [200,401])test(`old authenticated HTTP${status} cannot refresh or return data after an account switch`,async factory=>{
  const gate=deferred(),started=deferred();let refreshes=0;
  const cloud=service(factory,async url=>{
    if(url.endsWith('/auth/v1/token')){refreshes++;return response(credentials());}
    if(url.endsWith('/auth/v1/signin'))return response(credentials('user456','other'));
    started.resolve();return gate.promise;
  });
  await cloud.resume(saved.refreshToken);
  const pending=cloud.pull();await started.promise;
  await cloud.signIn({email:'other@example.org',password:'password123'});
  gate.resolve(response(status===200?[]:{message:'expired'},status));
  assert.equal((await pending).ok,false);assert.equal(refreshes,1);
  assert.equal(cloud.status().user.id,'user456');
});

test('signout clears local identity before a slow remote signout and rejects pending refresh',async factory=>{
  const refresh=deferred(),logout=deferred(),refreshStarted=deferred(),logoutStarted=deferred();let refreshes=0;
  const cloud=service(factory,async(url,options)=>{
    if(url.endsWith('/auth/v1/token')){if(++refreshes===1)return response(credentials());refreshStarted.resolve();return refresh.promise;}
    if(url.endsWith('/auth/v1/user/signout')){assert.equal(options.headers.Authorization,'Bearer access-new');logoutStarted.resolve();return logout.promise;}
    return response({message:'expired'},401);
  });
  await cloud.resume(saved.refreshToken);
  const pull=cloud.pull();await refreshStarted.promise;
  const signout=cloud.signOut();await logoutStarted.promise;
  assert.equal(cloud.status().user,null,'local signout must not wait for the server');
  assert.equal(await Promise.race([signout.then(()=>true),new Promise(resolve=>setImmediate(()=>resolve(false)))]),true,
    'signout must resolve while the remote signout is still pending');
  refresh.resolve(response(credentials()));assert.equal((await pull).ok,false);
  logout.resolve(response({}));assert((await signout).ok);assert.equal(cloud.status().user,null);
});

test('a late retried 401 does not invalidate a newer access token',async factory=>{
  const lateRetry=deferred(),retryStarted=deferred();let refreshes=0,rejectNext=false;
  const cloud=service(factory,async(url,options)=>{
    if(url.endsWith('/auth/v1/token'))return response(credentials('user123',String(++refreshes)));
    if(options.headers.Authorization==='Bearer access-1')return response({message:'expired'},401);
    if(options.headers.Authorization==='Bearer access-2'&&!rejectNext){retryStarted.resolve();return lateRetry.promise;}
    if(rejectNext){rejectNext=false;return response({message:'expired'},401);}
    return response([]);
  });
  await cloud.resume(saved.refreshToken);
  const pending=cloud.pull();await retryStarted.promise;
  rejectNext=true;assert.equal((await cloud.pull()).ok,true);assert.equal(refreshes,3);
  lateRetry.resolve(response({message:'expired'},401));assert.equal((await pending).ok,false);
  assert.equal(cloud.status().requiresLogin,false,'an obsolete response cannot invalidate newer credentials');
  assert.equal((await cloud.pull()).ok,true);assert.equal(refreshes,3);
});

test('repeated 401 requests login after one refresh attempt',async factory=>{
  let refreshes=0;
  const cloud=service(factory,async url=>url.endsWith('/auth/v1/token')?response(credentials('user123',String(++refreshes))):response({message:'expired'},401));
  const result=await cloud.pull();assert.equal(result.requiresLogin,true);assert.equal(refreshes,2);
  assert.equal(cloud.status().offlineSession,true);
  assert.equal((await cloud.pull()).requiresLogin,true);assert.equal(refreshes,2);
});

test('invalid refresh token preserves offline identity and requests login without retrying it',async factory=>{
  let refreshes=0;const records=[];
  const cloud=service(factory,async()=>{refreshes++;return response({error:'invalid_grant',error_description:'Invalid refresh token, may has been refreshed by other process'},400);},records);
  const result=await cloud.square({action:'feed',expectedUserId:saved.userId});
  assert.equal(result.ok,false);assert.equal(result.requiresLogin,true);assert.match(result.error,/重新登录/);
  assert.doesNotMatch(result.error,/HTTP 400|other process/);
  assert.equal(result.setupRequired,undefined);
  assert.equal(cloud.status().user.id,saved.userId);assert.equal(cloud.status().offlineSession,true);
  assert.equal(cloud.status().requiresLogin,true);assert.equal(records.length,0,'keep encrypted offline session record');
  assert.equal((await cloud.pull()).requiresLogin,true);assert.equal(refreshes,1,'terminal token failures need login, not repeated refresh');
});

test('transient refresh network failures remain retryable',async factory=>{
  let refreshes=0;
  const cloud=service(factory,async url=>{
    if(url.endsWith('/auth/v1/token')){if(++refreshes===1)throw Error('offline');return response(credentials());}
    return response([]);
  });
  assert.equal((await cloud.resume(saved.refreshToken)).ok,false);
  assert.equal(cloud.status().requiresLogin,false);
  assert.equal((await cloud.pull()).ok,true);assert.equal(refreshes,2);
});

for(const transport of ['fetch','native','body'])test(`${transport} timeout reports login stage without leaking transport details`,async factory=>{
  const timeout=transport==='native'?Object.assign(Error('private native transport details'),{code:'SocketTimeoutException'}):Object.assign(Error('private transport details'),{name:'TimeoutError'});
  const cloud=service(factory,async()=>{
    if(transport==='body')return {ok:true,status:200,text:async()=>{throw timeout;}};
    throw timeout;
  });
  const result=await cloud.signIn({email:saved.email,password:'password123'});
  assert.equal(result.ok,false);assert.match(result.error,/连接超时/);assert.match(result.error,/登录/);
  assert.doesNotMatch(result.error,/private|SocketTimeoutException/);
});

for(const stage of ['恢复登录','学习广场','云端同步'])test(`network failure identifies ${stage} without credentials`,async factory=>{
  const cloud=service(factory,async url=>{
    if(stage!=='恢复登录'&&url.endsWith('/auth/v1/token'))return response(credentials());
    throw Error('private details with refresh-old');
  });
  const result=stage==='学习广场'?await cloud.square({action:'feed',expectedUserId:saved.userId}):await cloud.pull();
  assert.equal(result.ok,false);assert(result.error.includes(stage));assert.doesNotMatch(result.error,/private|refresh-old/);
});

test('resource exhausted 429 identifies publisher quota or throttling instead of bad credentials',async factory=>{
  const cloud=service(factory,async()=>response({code:'RESOURCE_EXHAUSTED',error:'resource_exhausted'},429));
  const result=await cloud.signIn({email:saved.email,password:'password123'});
  assert.equal(result.ok,false);assert.match(result.error,/环境资源|环境配额/);assert.match(result.error,/限流/);
  assert.match(result.error,/登录/);assert.doesNotMatch(result.error,/密码|不正确/);
  assert.equal(cloud.status().user.id,saved.userId);assert.equal(cloud.status().requiresLogin,false);
});

test('missing square RPC and table are setup failures, distinct from login failures',async factory=>{
  let rpcFailure={code:'PGRST202',message:'Could not find the function public.studyflow_square in the schema cache'};
  const cloud=service(factory,async url=>url.endsWith('/auth/v1/token')?response(credentials()):response(rpcFailure,400));
  const missingRPC=await cloud.square({action:'feed',expectedUserId:saved.userId});
  assert.equal(missingRPC.setupRequired,true);assert.equal(missingRPC.requiresLogin,undefined);assert.match(missingRPC.error,/尚未开通/);
  rpcFailure={code:'42P01',message:'relation "studyflow_square_posts" does not exist'};
  const missingTable=await cloud.square({action:'feed',expectedUserId:saved.userId});
  assert.equal(missingTable.setupRequired,true);assert.match(missingTable.error,/尚未开通/);
});

(async()=>{
  const mobile=await import('../src/mobile/cloudbase-service.mjs');let failures=0;
  for(const [platform,factory] of [['desktop',createCloudBaseService],['mobile',mobile.createCloudBaseService]]){
    for(const {name,run} of tests){try{await run(factory);console.log(`PASS ${platform}: ${name}`);}catch(error){failures++;console.error(`FAIL ${platform}: ${name}\n${error.stack}`);}}
  }
  assert.equal(failures,0,`${failures} cloud session regressions failed`);
})().catch(error=>{console.error(error);process.exitCode=1;});
