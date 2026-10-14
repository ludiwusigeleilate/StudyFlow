'use strict';
const assert=require('node:assert/strict');
const {createCloudBaseService}=require('../electron/cloudbase-service.cjs');
const envId='studyflow-test-123';
const config={provider:'cloudbase',envId,anonKey:`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({role:'anon',sub:'anon',aud:envId})).toString('base64url')}.signature`};
const saved={...config,userId:'user123',email:'test@example.org',refreshToken:'refresh-secret-123'};
const response=(json,status=200)=>({ok:status<400,status,text:async()=>JSON.stringify(json)});
(async()=>{
 let refreshes=0,rejectFirst=false,wrongUser=false;
 const calls=[];
 const cloud=createCloudBaseService({fetchImpl:async(url,options)=>{
   calls.push({url,options});
   if(url.endsWith('/auth/v1/token')){
     refreshes++;assert.equal(options.headers.Authorization,undefined,'token refresh never sends stale JWT or publishable key');
     return response({access_token:'access-restored',refresh_token:'refresh-new-123',sub:wrongUser?'other456':'user123',expires_in:3600});
   }
   if(url.includes('/v1/rdb/rest/studyflow_snapshots')){
     assert(url.includes('user_id=eq.user123'));
     if(rejectFirst){rejectFirst=false;return response({message:'expired token'},401);}
     assert.equal(options.headers.Authorization,'Bearer access-restored');return response([]);
   }
   throw Error('unexpected request');
 }});
 cloud.configure(config);assert(cloud.restoreOffline(saved));assert.equal(cloud.status().offlineSession,true);assert.equal(calls.length,0,'offline cache identity requires no network call');
 assert((await cloud.pull()).ok);assert.equal(refreshes,1);assert.equal(cloud.status().offlineSession,false);
 rejectFirst=true;assert((await cloud.pull()).ok);assert.equal(refreshes,2,'server 401 refreshes and retries once');
 await cloud.signOut();assert.equal(cloud.status().user,null);assert(!cloud.restoreOffline({...saved,envId:'wrong-env'}));
 assert(cloud.restoreOffline(saved));wrongUser=true;const denied=await cloud.pull();assert.equal(denied.ok,false);assert.match(denied.error,/身份不一致/,'unexpected refresh identity cannot cross account');
 console.log('PASS SESSION RESUME: encrypted cached identity, offline startup, user-token-only access, one 401 retry and identity mismatch rejection');
})().catch(error=>{console.error(error);process.exitCode=1;});
