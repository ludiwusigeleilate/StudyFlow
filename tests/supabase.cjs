'use strict';
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const ref='abcdefghijklmnopqrst',url=`https://${ref}.supabase.co`;
const config={provider:'supabase',url,anonKey:'sb_publishable_example_public_key_123456789'};
const userId='12345678-1234-1234-1234-123456789012';
const email='learner@example.com',password='test-password-123';
const token={access_token:'user.jwt.token',refresh_token:'refresh-secret',expires_in:3600,user:{id:userId,email}};
const stamp='2026-10-20T01:00:00Z';
const snapshot={tasks:[],notes:[],sessions:[],checkins:[]};
const jwt=claims=>`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`;
const response=(data,status=200)=>({ok:status>=200&&status<300,status,text:async()=>JSON.stringify(data)});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
async function contract(api,label){
 const {createSupabaseService:create,validateSupabaseConfiguration:validate}=api;
 assert.equal(typeof create,'function',`${label}: Supabase factory missing`);
 assert.equal(validate(config).envId,`supabase-${ref}`);
 assert.equal(validate({...config,url:url+'/'}).url,url);
 for(const bad of ['http://'+ref+'.supabase.co',url+'/evil',url+'?x=1',url+':443','https://evil.test','https://x.supabase.co',url.replace(ref,ref.toUpperCase()),'https://user@'+ref+'.supabase.co'])assert(validate({...config,url:bad}).error,bad);
 for(const key of ['sb_secret_example',jwt({role:'service_role',ref}),jwt({role:'admin',ref}),jwt({role:'anon',ref:'wrong'}),jwt({role:'anon',ref:''}),jwt({role:'anon',ref:null}),'random-key'])assert(validate({...config,anonKey:key}).error,key);
 assert(!validate({...config,anonKey:jwt({role:'anon',ref})}).error);
 assert(!validate({...config,anonKey:jwt({role:'anon'})}).error);
 let calls=[],remote=[],signupConfirmed=false,casLose=false;
 const saved=[];
 const fetchImpl=async(endpoint,opts)=>{
  calls.push({endpoint,opts});assert.equal(opts.headers.apikey,config.anonKey);
  assert(!String(opts.headers.Authorization||'').includes(config.anonKey),'public key must never be bearer');
  if(endpoint.includes('/auth/v1/token?grant_type=password')){assert.deepEqual(JSON.parse(opts.body),{email,password});assert(!opts.headers.Authorization);return response(token);}
  if(endpoint.endsWith('/auth/v1/signup'))return response(signupConfirmed?token:{id:userId,email});
  if(endpoint.endsWith('/auth/v1/resend')){assert.deepEqual(JSON.parse(opts.body),{type:'signup',email});return response({});}
  if(endpoint.includes('/auth/v1/token?grant_type=refresh_token')){assert.deepEqual(JSON.parse(opts.body),{refresh_token:'refresh-secret'});return response(token);}
  if(endpoint.endsWith('/auth/v1/logout'))return response({});
  if(endpoint.endsWith('/auth/v1/settings'))return response({external:{email:true}});
  if(endpoint.includes('limit=0'))return response([]);
  assert.equal(opts.headers.Authorization,'Bearer '+token.access_token);
  if(endpoint.includes('/rpc/studyflow_square')){assert.deepEqual(JSON.parse(opts.body),{p_action:'feed',p_input:{filter:'all'}});return response({ok:true,items:[]});}
  if(endpoint.includes('studyflow_snapshot_history'))return response(endpoint.includes('select=id')?[{id:1,created_at:stamp}]:[{payload:snapshot,created_at:stamp}]);
  if(opts.method==='POST'){assert.equal(JSON.parse(opts.body).user_id,userId);remote=[JSON.parse(opts.body)];return response(remote,201);}
  if(opts.method==='PATCH'){assert(endpoint.includes('&updated_at=eq.'),'CAS revision is required');if(casLose)return response([]);remote=[{...remote[0],...JSON.parse(opts.body)}];return response(remote);}
  return response(remote);
 };
 const service=create({fetchImpl,onSessionChanged:record=>saved.push(record)});
 assert(service.configure(config).ok);assert.deepEqual(service.status().capabilities,{emailConfirmation:'none',passwordRecovery:'email-link',passwordManagement:false,accountDeletion:false});
 assert.equal((await service.signUp({email,password})).confirmationRequired,true);assert.equal(service.status().user,null);assert.equal(saved.length,0);
 assert((await service.sendVerification({email})).ok);
 assert((await service.signIn({email,password})).ok);assert.equal(saved[0].provider,'supabase');assert.equal(saved[0].refreshToken,token.refresh_token);
 assert.equal(service.restoreOffline({...saved[0],anonKey:'changed'}),false);assert.equal(service.restoreOffline({...saved[0],url:'https://different.supabase.co'}),false);
 assert(service.restoreOffline(saved[0]));assert(service.status().offlineSession);assert((await service.resume(token.refresh_token,email)).ok);
 assert((await service.push(snapshot)).ok);let pulled=await service.pull();assert(pulled.ok&&pulled.found);assert(service.acknowledgePull(pulled.updatedAt).ok);
 casLose=true;assert.equal((await service.push(snapshot)).conflict,true);casLose=false;
 assert((await service.sync({snapshot,base:{snapshot,updatedAt:pulled.updatedAt}})).ok);
 // The adapter must preserve independent edits and stop on simultaneous edits.
 const base={...snapshot,tasks:[{id:'task-1',title:'base',done:false}]};
 const local={...base,tasks:[{id:'task-1',title:'local',done:false}]};
 remote=[{payload:{...base,tasks:[{id:'task-1',title:'base',done:true}]},updated_at:stamp}];
 const merged=await service.sync({snapshot:local,base:{snapshot:base,updatedAt:stamp}});
 assert(merged.ok);assert.deepEqual(merged.snapshot.tasks,[{id:'task-1',title:'local',done:true}]);
 remote=[{payload:{...base,tasks:[{id:'task-1',title:'remote',done:false}]},updated_at:stamp}];
 const conflict=await service.sync({snapshot:local,base:{snapshot:base,updatedAt:stamp}});
 assert(conflict.conflict&&conflict.conflicts.length===1);
 assert.deepEqual((await service.listHistory()).items,[{id:1,created_at:stamp}]);assert.deepEqual((await service.readHistory(1)).snapshot,snapshot);
 assert((await service.square({action:'feed',input:{secret:snapshot},expectedUserId:userId})).ok);
 const count=calls.length;for(const method of ['requestPasswordChangeCode','changePassword','requestDeletionCode','deleteAccount']){const result=await service[method]({email});assert(!result.ok&&/Supabase/.test(result.error));}assert.equal(calls.length,count);
 assert((await service.probeConnection()).ok);assert(calls.at(-1).opts.headers.Authorization);
 await service.signOut();assert.equal(service.status().user,null);assert.equal(saved.at(-1),null);
 assert((await service.probeConnection()).ok);assert.equal(calls.at(-1).opts.headers.Authorization,undefined);assert(calls.at(-1).endpoint.endsWith('?select=updated_at&limit=0'));
 signupConfirmed=true;assert((await service.signUp({email,password})).ok);assert.equal(service.status().user.id,userId);
 // A late login must not restore the account after local signout.
 const waiting=deferred();const stale=create({fetchImpl:()=>waiting.promise});stale.configure(config);const pending=stale.signIn({email,password});await stale.signOut();waiting.resolve(response(token));assert.equal((await pending).ok,false);assert.equal(stale.status().user,null);
 // Offline restore must cause only one token rotation for concurrent requests.
 const rotation=deferred();let refreshCount=0;
 const concurrent=create({fetchImpl:async(endpoint)=>{if(endpoint.includes('grant_type=refresh_token')){refreshCount++;return rotation.promise;}return response([]);}});concurrent.configure(config);concurrent.restoreOffline(saved[0]);const a=concurrent.pull(),b=concurrent.listHistory();await Promise.resolve();assert.equal(refreshCount,1);rotation.resolve(response(token));assert((await a).ok);assert((await b).ok);
 // User tokens rejected once are refreshed and retried; revoked refresh tokens retain offline identity.
 let rejected=false,rotated=0;
 const retrying=create({fetchImpl:async endpoint=>{if(endpoint.includes('grant_type=password'))return response(token);if(endpoint.includes('grant_type=refresh_token')){rotated++;return response({...token,access_token:'user.new.token'});}if(!rejected){rejected=true;return response({},401);}return response([]);}});retrying.configure(config);await retrying.signIn({email,password});assert((await retrying.pull()).ok);assert.equal(rotated,1);
 const revoked=create({fetchImpl:async()=>response({error_code:'refresh_token_not_found'},400)});revoked.configure(config);revoked.restoreOffline(saved[0]);assert((await revoked.resume()).requiresLogin);assert.equal(revoked.status().user.id,userId);assert(revoked.status().offlineSession);
 // Late refresh and data responses may not restore identity or old revisions after signout.
 for(const operation of ['resume','pull','sync','square']){
  const gate=deferred();let late=false;
  const isolated=create({fetchImpl:async endpoint=>{if(endpoint.includes('grant_type=password'))return response(token);if(endpoint.endsWith('/logout'))return response({});late=true;return gate.promise;}});isolated.configure(config);
  if(operation==='resume')isolated.restoreOffline(saved[0]);else await isolated.signIn({email,password});
  const attempt=operation==='sync'?isolated.sync({snapshot}):operation==='square'?isolated.square({action:'feed',expectedUserId:userId}):isolated[operation]();
  await Promise.resolve();await Promise.resolve();assert(late);await isolated.signOut();gate.resolve(response(operation==='resume'?token:operation==='square'?{ok:true,items:[]}:[{payload:snapshot,updated_at:stamp}]));
  assert.equal((await attempt).ok,false,`${operation} must discard late result`);assert.equal(isolated.status().user,null);assert.equal(isolated.status().lastRemoteUpdate,null);
 }
 const invalid=create({fetchImpl:async endpoint=>endpoint.endsWith('/settings')?response({external:{email:true}}):response({message:'bad jwt'},401)});invalid.configure(config);const probe=await invalid.probeConnection();assert.equal(probe.ok,false);assert.notEqual(probe.database?.ok,true);assert(/登录|401/.test(probe.error));
 const missing=create({fetchImpl:async endpoint=>endpoint.endsWith('/settings')?response({external:{email:true}}):response({code:'42P01'},404)});missing.configure(config);const absent=await missing.probeConnection();assert(!absent.ok&&absent.setupRequired);
 const malformed=create({fetchImpl:async endpoint=>response(endpoint.endsWith('/settings')?{}:[])});malformed.configure(config);assert.equal((await malformed.probeConnection()).ok,false,'unexpected Auth response structure must fail probe');
 const timeout=create({fetchImpl:async()=>{throw Object.assign(new Error('secret body'),{name:'TimeoutError'});}});timeout.configure(config);const timed=await timeout.signIn({email,password});assert(/Supabase.*超时.*登录/.test(timed.error));assert(!timed.error.includes('secret body'));
 console.log(`${label}: Supabase contracts passed`);
}
(async()=>{
 let desktop;try{desktop=require('../electron/supabase-service.cjs');}catch(error){if(error.code!=='MODULE_NOT_FOUND')throw error;desktop={};}
 await contract(desktop,'desktop');
 await contract(await import(pathToFileURL(path.resolve(__dirname,'../src/mobile/supabase-service.mjs'))),'mobile');
})().catch(error=>{console.error(error);process.exitCode=1;});
