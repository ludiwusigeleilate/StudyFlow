'use strict';
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const config=require('../cloud/studyflow-cloud.json');
const email='confirmation@example.org',userId='12345678-1234-1234-1234-123456789012';
const session={access_token:'fixture.access.token',refresh_token:'fixture-refresh',user:{id:userId,email}};
const response=(data,status=200)=>({ok:status===200,status,text:async()=>JSON.stringify(data)});
async function check(create,label){
 const calls=[],records=[];
 let mode='ok',finish;
 const service=create({onSessionChanged:r=>records.push(r),fetchImpl:async(url,options)=>{
  calls.push({url,options});
  if(mode==='late')return new Promise(r=>{finish=r;});
  return mode==='expired'?response({error_code:'otp_expired'},403):response(session);
 }});
 service.configure({provider:'supabase',url:'https://abcdefghijklmnopqrst.supabase.co',anonKey:'sb_publishable_confirmation_fixture_key_123456789'});
 for(const verificationCode of ['', '123', 'abc12345', '12345678901']){
  assert.equal((await service.signIn({email,verificationCode})).ok,false);
 }
 assert.equal(calls.length,0,'invalid code must not reach network');
 for(const verificationCode of ['123456','12345678']){
  const result=await service.signIn({email,verificationCode});
  assert.equal(result.ok,true,`${label}: email confirmation creates the authenticated session`);
  assert(calls.at(-1).url.endsWith('/auth/v1/verify'));
  assert.deepEqual(JSON.parse(calls.at(-1).options.body),{type:'signup',email,token:verificationCode});
  assert.equal(calls.at(-1).options.headers.Authorization,undefined);
  assert.equal(service.status().user.id,userId);
 }
 mode='expired';const failed=await service.signIn({email,verificationCode:'12345678'});
 assert.equal(failed.ok,false);assert.match(failed.error,/验证码.*(过期|失效)/);
 await service.signOut();mode='late';
 const pending=service.signIn({email,verificationCode:'12345678'});
 await service.signOut();finish(response(session));
 assert.equal((await pending).ok,false);assert.equal(service.status().user,null);
 console.log(`PASS ${label}: signup OTP, invalid/expired codes and late confirmation isolation`);
}
(async()=>{
 assert.equal(config.provider,'postgres','published default uses the requested private server');
 assert.equal(config.url,'http://192.0.2.1');
 assert.equal(config.anonKey,undefined,'no database credentials in bundled config');
 const published=require('../electron/public-cloud-config.cjs').readPublicCloudConfig(path.resolve(__dirname,'../cloud/studyflow-cloud.json'));
 assert.equal(published.configured,true);assert(published.configuration.envId.startsWith('postgres-'));
 const {createMobileBridge}=await import(pathToFileURL(path.resolve(__dirname,'../src/mobile/bridge.mjs')));
 const records=new Map();let networkCalls=0;
 const bridge=await createMobileBridge({configuration:config,storage:{canRemember:false,secureGet:async()=>null,secureSet:async()=>{},get:async key=>records.get(key)||null,set:async(key,value)=>{records.set(key,value);},remove:async key=>{records.delete(key);}},fetchImpl:async()=>{networkCalls++;throw Error('No network during boot');},setTimer:()=>1,clearTimer:()=>{}});
 assert.equal((await bridge.cloudStatus()).provider,'postgres');
 assert.equal((await bridge.cloudStatus()).configured,true);
 assert.equal((await bridge.cloudStatus()).managed,true);
 assert.equal((await bridge.loadData()).ok,true);
 assert.equal(networkCalls,0,'default project opens locally without VPN or user configuration');
 await check(require('../electron/supabase-service.cjs').createSupabaseService,'desktop');
 await check((await import(pathToFileURL(path.resolve(__dirname,'../src/mobile/supabase-service.mjs')))).createSupabaseService,'mobile');
})().catch(error=>{console.error(error);process.exitCode=1;});
